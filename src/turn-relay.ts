import * as http from "node:http";
import * as https from "node:https";
import { randomBytes } from "node:crypto";
import * as net from "node:net";
import type { AddressInfo } from "node:net";
import type { AnthropicStreamEvent, NativeContentBlock, NativeMessage } from "./native-types.ts";

function copy<T>(value: T): T {
  return structuredClone(value);
}

export class AnthropicCapture {
  message?: NativeMessage;
  complete = false;
  incompleteToolCall = false;
  /** Error reported inside an otherwise successful (HTTP 200) event stream. */
  error?: string;
  /** Anthropic error type reported inside an HTTP 200 event stream (e.g. `api_error`, `overloaded_error`). */
  errorType?: string;
  private pending = "";
  private readonly decoder = new TextDecoder();
  private readonly argumentsByIndex = new Map<number, string>();
  private readonly openToolIndices = new Set<number>();

  constructor(private readonly onEvent?: (event: AnthropicStreamEvent) => void) {}

  feed(chunk: Uint8Array): void {
    this.pending += this.decoder.decode(chunk, { stream: true });
    this.consumeFrames();
  }

  finish(): void {
    this.pending += this.decoder.decode();
    this.consumeFrames();
  }

  private consumeFrames(): void {
    for (;;) {
      const match = /\r?\n\r?\n/u.exec(this.pending);
      if (!match) return;
      const frame = this.pending.slice(0, match.index);
      this.pending = this.pending.slice(match.index + match[0].length);
      const data = frame
        .split(/\r?\n/u)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (!data || data === "[DONE]") continue;
      const event = JSON.parse(data) as AnthropicStreamEvent;
      this.apply(event);
      this.onEvent?.(event);
    }
  }

  private apply(event: AnthropicStreamEvent): void {
    switch (event.type) {
      case "message_start":
        this.message = copy(event.message);
        break;
      case "content_block_start":
        if (this.message) this.message.content[event.index] = copy(event.content_block);
        if (event.content_block.type === "tool_use") this.openToolIndices.add(event.index);
        break;
      case "content_block_delta": {
        const block = this.message?.content[event.index];
        if (!block) break;
        const delta = event.delta;
        if (delta.type === "text_delta" && block.type === "text") block.text += delta.text;
        else if (delta.type === "thinking_delta" && block.type === "thinking") block.thinking += delta.thinking;
        else if (delta.type === "signature_delta" && block.type === "thinking") {
          block.signature = (block.signature ?? "") + delta.signature;
        } else if (delta.type === "input_json_delta" && block.type === "tool_use") {
          this.argumentsByIndex.set(event.index, (this.argumentsByIndex.get(event.index) ?? "") + delta.partial_json);
        }
        break;
      }
      case "content_block_stop": {
        this.openToolIndices.delete(event.index);
        const block = this.message?.content[event.index];
        if (block?.type === "tool_use" && this.argumentsByIndex.has(event.index)) {
          const raw = this.argumentsByIndex.get(event.index) ?? "";
          block.input = raw.trim() ? (JSON.parse(raw) as Record<string, unknown>) : {};
          this.argumentsByIndex.delete(event.index);
        }
        break;
      }
      case "message_delta":
        if (this.message) {
          Object.assign(this.message, event.delta);
          if (event.usage) this.message.usage = { ...this.message.usage, ...event.usage } as NativeMessage["usage"];
        }
        break;
      case "message_stop":
        this.incompleteToolCall ||= this.openToolIndices.size > 0 || this.argumentsByIndex.size > 0;
        this.complete = !!this.message?.stop_reason && !this.incompleteToolCall;
        break;
      case "error": {
        const { type, message } = event.error ?? {};
        this.errorType = typeof type === "string" && type ? type : undefined;
        this.error = [type, message].filter(Boolean).join(": ") || "unknown stream error";
        break;
      }
    }
  }
}

interface Destroyable {
  destroy(error?: Error): void;
}

const STRIPPED_REQUEST_HEADERS = new Set([
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "proxy-authorization",
  "proxy-connection",
  "accept-encoding",
]);

const STRIPPED_RESPONSE_HEADERS = new Set(["connection", "transfer-encoding", "server", "date"]);
/** Anthropic's own limit for the Messages API; a conversation with many images passes 16 MB easily. */
export const MAX_REQUEST_BODY_BYTES = 128 * 1024 * 1024;

/**
 * Per-address connect budget for Node's Happy Eyeballs. The 250 ms default
 * abandons IPv4 handshakes that need a retransmitted SYN; api.anthropic.com has
 * a single IPv4 address, so on hosts without an IPv6 route the request then
 * fails with AggregateError [ETIMEDOUT, ENETUNREACH]. 5 s covers two SYN
 * retransmissions (~1 s and ~3 s). A larger process default is kept.
 */
const MIN_CONNECT_ATTEMPT_TIMEOUT_MS = 5_000;

// Reuse upstream TCP/TLS connections across turns and across freshly spawned
// Claude Code workers (e.g. after tool-use boundaries). Node unrefs idle
// keep-alive sockets automatically so the pool never keeps the process alive.
const UPSTREAM_HTTPS_AGENT = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 15_000,
  maxSockets: 16,
  maxFreeSockets: 4,
});
const UPSTREAM_HTTP_AGENT = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 15_000,
  maxSockets: 16,
  maxFreeSockets: 4,
});

class RequestBodyTooLargeError extends Error {
  constructor() {
    // Anthropic's error code for this: Pi knows it and compacts the conversation instead of giving up.
    super(`request_too_large: Claude Code request body exceeds ${MAX_REQUEST_BODY_BYTES} bytes`);
  }
}

/**
 * Describe a relay failure without losing what Node puts outside `message`:
 * connection errors carry their reason in `code`, and a connection attempt to
 * every address of a host fails with an `AggregateError` that has no message.
 */
export function describeFailure(error: unknown): string {
  if (!(error instanceof Error)) return "UnknownError";
  let text = error.message ? `${error.name}: ${error.message}` : error.name;
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string" && !text.includes(code)) text += ` (${code})`;
  if (error instanceof AggregateError && error.errors.length > 0) {
    text += ` [${error.errors.map(describeFailure).join("; ")}]`;
  }
  return text;
}

export interface TurnRelayResponseInfo {
  status: number;
  headers: Record<string, string>;
}

function flattenResponseHeaders(headers: http.IncomingHttpHeaders): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    flat[name] = Array.isArray(value) ? value.join(", ") : value;
  }
  return flat;
}

export class TurnRelay {
  capture: AnthropicCapture;
  used = false;
  denied = 0;
  status?: number;
  requestId?: string;
  failure?: string;
  /** The upstream request failed before Anthropic sent a response status. */
  upstreamFailed = false;
  errorBody = Buffer.alloc(0);
  originalRequestBody?: Buffer;
  requestBody?: Buffer;

  private readonly upstream: URL;
  private readonly prefix = `/turn/${randomBytes(32).toString("base64url")}`;
  private readonly server: http.Server;
  private readonly sockets = new Set<Destroyable>();
  private readonly cancelWaiters = new Set<(error: Error) => void>();
  private readonly active = new Set<Promise<void>>();
  private cancelled = false;
  private closed = false;
  private baseUrl?: string;
  private transformRequest?: (body: Buffer) => Buffer;
  private requestBetas: string[] = [];
  private onResponse?: (response: TurnRelayResponseInfo) => void | Promise<void>;

  constructor(
    upstream = "https://api.anthropic.com",
    private readonly timeoutMs = 180_000,
    onEvent?: (event: AnthropicStreamEvent) => void,
    transformRequest?: (body: Buffer) => Buffer,
    requestBetas: string[] = [],
    onResponse?: (response: TurnRelayResponseInfo) => void | Promise<void>,
  ) {
    this.upstream = new URL(upstream);
    const loopback = ["127.0.0.1", "::1", "localhost"].includes(this.upstream.hostname);
    if (
      (this.upstream.protocol !== "https:" && !(this.upstream.protocol === "http:" && loopback)) ||
      this.upstream.username ||
      this.upstream.password ||
      this.upstream.search ||
      this.upstream.hash
    ) {
      throw new Error("Claude Code upstream must be HTTPS or a loopback HTTP fixture");
    }
    this.capture = new AnthropicCapture(onEvent);
    this.transformRequest = transformRequest;
    this.requestBetas = requestBetas;
    this.onResponse = onResponse;
    this.server = http.createServer((request, response) => {
      const operation = this.handle(request, response).finally(() => this.active.delete(operation));
      this.active.add(operation);
    });
  }

  /** Arm the persistent relay for one new Claude turn. */
  beginTurn(
    onEvent?: (event: AnthropicStreamEvent) => void,
    transformRequest?: (body: Buffer) => Buffer,
    requestBetas: string[] = [],
    onResponse?: (response: TurnRelayResponseInfo) => void | Promise<void>,
  ): void {
    if (this.closed) throw new Error("Claude Code turn relay is closed");
    if (this.active.size > 0) throw new Error("Claude Code turn relay still has an active request");
    this.capture = new AnthropicCapture(onEvent);
    this.used = false;
    this.denied = 0;
    this.status = undefined;
    this.requestId = undefined;
    this.failure = undefined;
    this.upstreamFailed = false;
    this.errorBody = Buffer.alloc(0);
    this.originalRequestBody = undefined;
    this.requestBody = undefined;
    this.transformRequest = transformRequest;
    this.requestBetas = requestBetas;
    this.onResponse = onResponse;
    this.cancelled = false;
  }

  /** Disarm the current turn without closing the worker-scoped HTTP server. */
  finishTurn(): void {
    this.originalRequestBody = undefined;
    this.requestBody = undefined;
    this.onResponse = undefined;
    if (this.cancelled) return;
    this.cancelled = true;
    const cancelError = new Error("Claude Code request aborted");
    for (const waiter of this.cancelWaiters) waiter(cancelError);
    this.cancelWaiters.clear();
    for (const socket of this.sockets) socket.destroy(cancelError);
    this.sockets.clear();
    this.server.closeAllConnections?.();
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => reject(error);
      this.server.once("error", onError);
      this.server.listen(0, "127.0.0.1", () => {
        this.server.off("error", onError);
        this.server.unref();
        resolve();
      });
    });
    const address = this.server.address() as AddressInfo;
    this.baseUrl = `http://127.0.0.1:${address.port}${this.prefix}`;
    return this.baseUrl;
  }

  errorText(): string {
    if (this.capture.error) return this.capture.error;
    const text = this.errorBody.toString("utf8");
    try {
      const payload = JSON.parse(text) as { error?: { message?: unknown } };
      return typeof payload.error?.message === "string" ? payload.error.message : text;
    } catch {
      return text;
    }
  }

  abort(): void {
    this.finishTurn();
  }

  async settled(): Promise<void> {
    await Promise.allSettled([...this.active]);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.abort();
    await new Promise<void>((resolve) => {
      if (!this.server.listening) return resolve();
      this.server.close(() => resolve());
    });
    await this.settled();
  }

  private async handle(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.method !== "POST" || requestUrl.pathname !== `${this.prefix}/v1/messages` || request.headers.origin) {
      response.writeHead(404).end();
      return;
    }

    if (this.cancelled || this.used) {
      this.denied += 1;
      const body = Buffer.from(
        JSON.stringify({
          type: "error",
          error: { type: "invalid_request_error", message: "PI_CLAUDE_CODE_TURN_RELAY_CONSUMED" },
        }),
      );
      response.writeHead(400, { "content-type": "application/json", "content-length": body.length }).end(body);
      return;
    }
    this.used = true;
    this.sockets.add(request);
    this.sockets.add(response);

    let upstreamRequest: http.ClientRequest | undefined;
    let upstreamResponseRef: http.IncomingMessage | undefined;
    let upstreamEnded = false;
    try {
      const originalBody = await this.readBody(request);
      this.originalRequestBody = originalBody;
      const body = this.transformRequest?.(originalBody) ?? originalBody;
      this.requestBody = body;
      if (this.cancelled) return;

      const headers: http.OutgoingHttpHeaders = {};
      for (const [name, value] of Object.entries(request.headers)) {
        if (!STRIPPED_REQUEST_HEADERS.has(name.toLowerCase()) && value !== undefined) headers[name] = value;
      }
      headers["accept-encoding"] = "identity";
      headers["content-length"] = body.length;
      if (this.requestBetas.length > 0) {
        const existing = Array.isArray(headers["anthropic-beta"])
          ? headers["anthropic-beta"].join(",")
          : String(headers["anthropic-beta"] ?? "");
        headers["anthropic-beta"] = [
          ...new Set([
            ...existing.split(",").map((value) => value.trim()).filter(Boolean),
            ...this.requestBetas,
          ]),
        ].join(",");
      }

      const pathPrefix = this.upstream.pathname.replace(/\/$/u, "");
      const transport = this.upstream.protocol === "https:" ? https : http;
      const agent = this.upstream.protocol === "https:" ? UPSTREAM_HTTPS_AGENT : UPSTREAM_HTTP_AGENT;
      const requestOptions: https.RequestOptions & Pick<net.TcpNetConnectOpts, "autoSelectFamilyAttemptTimeout"> = {
        protocol: this.upstream.protocol,
        hostname: this.upstream.hostname,
        port: this.upstream.port || undefined,
        method: "POST",
        path: `${pathPrefix}/v1/messages${requestUrl.search}`,
        headers,
        agent,
        timeout: this.timeoutMs,
        autoSelectFamilyAttemptTimeout: Math.max(
          MIN_CONNECT_ATTEMPT_TIMEOUT_MS,
          net.getDefaultAutoSelectFamilyAttemptTimeout(),
        ),
      };
      upstreamRequest = transport.request(requestOptions);
      this.sockets.add(upstreamRequest);
      upstreamRequest.on("timeout", () => {
        const timeoutError = new Error("Claude Code upstream request timed out");
        upstreamRequest?.destroy(timeoutError);
        upstreamResponseRef?.destroy(timeoutError);
      });

      const upstreamResponse = await new Promise<http.IncomingMessage>((resolve, reject) => {
        let settled = false;
        const cleanup = () => {
          clearTimeout(waitTimer);
          this.cancelWaiters.delete(onCancel);
          upstreamRequest!.off("response", onResponse);
          upstreamRequest!.off("error", onError);
        };
        const onResponse = (res: http.IncomingMessage) => {
          if (settled) return;
          settled = true;
          cleanup();
          upstreamRequest!.on("error", () => undefined);
          resolve(res);
        };
        const onError = (error: Error) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(error);
        };
        const onCancel = (error: Error) => {
          if (settled) return;
          settled = true;
          cleanup();
          upstreamRequest!.on("error", () => undefined);
          upstreamRequest!.destroy(error);
          reject(error);
        };
        // Bound queue wait (e.g. while all pooled sockets are busy) as well as socket I/O.
        const waitTimer = setTimeout(() => {
          onCancel(new Error("Claude Code upstream request timed out"));
        }, this.timeoutMs);
        waitTimer.unref?.();
        this.cancelWaiters.add(onCancel);
        upstreamRequest!.once("response", onResponse);
        upstreamRequest!.once("error", onError);
        if (this.cancelled) {
          onCancel(new Error("Claude Code request aborted"));
          return;
        }
        upstreamRequest!.end(body);
      });
      upstreamResponseRef = upstreamResponse;
      this.sockets.add(upstreamResponse);
      this.status = upstreamResponse.statusCode;
      this.requestId =
        String(upstreamResponse.headers["request-id"] ?? upstreamResponse.headers["x-request-id"] ?? "") || undefined;

      if (this.onResponse) {
        await this.onResponse({
          status: upstreamResponse.statusCode ?? 0,
          headers: flattenResponseHeaders(upstreamResponse.headers),
        });
      }

      const responseHeaders: http.OutgoingHttpHeaders = {};
      for (const [name, value] of Object.entries(upstreamResponse.headers)) {
        if (!STRIPPED_RESPONSE_HEADERS.has(name.toLowerCase()) && value !== undefined) responseHeaders[name] = value;
      }
      responseHeaders.connection = "close";
      response.writeHead(upstreamResponse.statusCode ?? 502, responseHeaders);

      for await (const rawChunk of upstreamResponse) {
        const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
        if (this.status === 200) this.capture.feed(chunk);
        else if (this.errorBody.length < 65_536) {
          this.errorBody = Buffer.concat([this.errorBody, chunk]).subarray(0, 65_536);
        }
        if (!response.write(chunk)) await this.waitForDrain(response);
      }
      upstreamEnded = true;
      if (this.status === 200) this.capture.finish();
      response.end();
    } catch (error) {
      this.failure = describeFailure(error);
      this.upstreamFailed = upstreamRequest !== undefined && this.status === undefined && !this.cancelled;
      if (error instanceof RequestBodyTooLargeError && !response.headersSent) {
        const body = Buffer.from(
          JSON.stringify({
            type: "error",
            error: { type: "invalid_request_error", message: error.message },
          }),
        );
        response.writeHead(413, {
          "content-type": "application/json",
          "content-length": body.length,
        });
        request.resume();
        response.end(body);
      } else if (!response.headersSent) response.writeHead(this.cancelled ? 499 : 502).end();
      else response.destroy();
    } finally {
      if (upstreamRequest) this.sockets.delete(upstreamRequest);
      if (upstreamResponseRef) this.sockets.delete(upstreamResponseRef);
      this.sockets.delete(request);
      this.sockets.delete(response);
      // Only destroy the upstream request when the response did not finish cleanly;
      // destroying a completed request would tear down the pooled keep-alive socket.
      if (!upstreamEnded) upstreamRequest?.destroy();
    }
  }

  private async waitForDrain(response: http.ServerResponse): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        response.off("drain", onDrain);
        response.off("close", onClose);
        response.off("error", onError);
      };
      const onDrain = () => {
        cleanup();
        resolve();
      };
      const onClose = () => {
        cleanup();
        reject(new Error("Claude Code disconnected from the turn relay"));
      };
      const onError = (error: Error) => {
        cleanup();
        reject(error);
      };
      response.once("drain", onDrain);
      response.once("close", onClose);
      response.once("error", onError);
    });
  }

  private async readBody(request: http.IncomingMessage): Promise<Buffer> {
    const declaredLength = Number(request.headers["content-length"]);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BODY_BYTES) {
      request.resume();
      throw new RequestBodyTooLargeError();
    }

    const chunks: Buffer[] = [];
    let length = 0;
    return new Promise<Buffer>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        request.off("data", onData);
        request.off("end", onEnd);
        request.off("error", onError);
        request.off("aborted", onAborted);
        request.off("close", onClose);
      };
      const onData = (rawChunk: Buffer) => {
        if (settled) return;
        if (length + rawChunk.length > MAX_REQUEST_BODY_BYTES) {
          settled = true;
          chunks.length = 0;
          length = 0;
          reject(new RequestBodyTooLargeError());
          return;
        }
        chunks.push(rawChunk);
        length += rawChunk.length;
      };
      const onEnd = () => {
        if (!settled) resolve(chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, length));
        settled = true;
        cleanup();
      };
      const onError = (error: Error) => {
        if (!settled) reject(error);
        settled = true;
        cleanup();
      };
      const onAborted = () => onError(new Error("Claude Code request body was aborted"));
      const onClose = () => onError(new Error("Claude Code request body connection closed"));
      request.on("data", onData);
      request.once("end", onEnd);
      request.once("error", onError);
      request.once("aborted", onAborted);
      request.once("close", onClose);
    });
  }
}
