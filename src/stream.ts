import { stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import {
  appendAssistantMessageDiagnostic,
  calculateCost,
  collapseSystemMessages,
  createAssistantMessageEventStream,
  getCurrentSystemMessage,
  getCurrentSystemPrompt,
  getCurrentTools,
  getDeclaredTools,
  getInitialSystemMessage,
  getSystemMessageText,
  type AssistantMessage,
  type AssistantMessageEventStream,
  type Model,
  type SimpleStreamOptions,
  type StopReason,
  type ThinkingContent,
  type ToolCall,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { describeUsageCreditsRejection } from "./billing.ts";
import { runClaudeRequest } from "./claude-cli.ts";
import { nativeModel, supportsNativeToolChanges } from "./model-catalog.ts";
import type {
  AnthropicStreamEvent,
  NativeContentBlock,
  NativeMessage,
  NativeRefusalEvent,
  NativeUsage,
  RefusalStopDetails,
} from "./native-types.ts";
import {
  buildExtraBody,
  getInitialSystemMessages,
  makeReplayDiagnostic,
  nativeToolNameMap,
  NATIVE_TOOL_CHANGES_BETA,
  prepareFrames,
  prepareMessages,
  prepareNativeTranscript,
  prepareTools,
  TOOL_PREFIX,
} from "./transcript.ts";

interface IndexedText {
  type: "text";
  text: string;
  nativeIndex: number;
}

interface IndexedThinking extends ThinkingContent {
  nativeIndex: number;
}

interface IndexedToolCall extends ToolCall {
  nativeIndex: number;
  partialJson: string;
}

type IndexedBlock = IndexedText | IndexedThinking | IndexedToolCall;

function emptyUsage(): AssistantMessage["usage"] {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}

function formatRefusalMessage(
  stopDetails?: RefusalStopDetails | null,
  refusalEvent?: NativeRefusalEvent,
): string {
  const base = "The model refused to complete the request";
  const category = (stopDetails?.category ?? refusalEvent?.api_refusal_category)?.trim();
  const explanation = (stopDetails?.explanation ?? refusalEvent?.api_refusal_explanation)?.trim();
  if (category && explanation) return `${base} (category: ${category}: ${explanation})`;
  if (category) return `${base} (category: ${category})`;
  if (explanation) return `${base} (${explanation})`;
  return base;
}

function mapStopReason(
  reason: string | null | undefined,
  stopDetails?: RefusalStopDetails | null,
  refusalEvent?: NativeRefusalEvent,
): {
  stopReason: StopReason;
  errorMessage?: string;
} {
  switch (reason) {
    case "end_turn":
    case "pause_turn":
    case "stop_sequence":
      return { stopReason: "stop" };
    case "max_tokens":
    case "model_context_window_exceeded":
      return { stopReason: "length" };
    case "tool_use":
      return { stopReason: "toolUse" };
    case "refusal":
      return { stopReason: "error", errorMessage: formatRefusalMessage(stopDetails, refusalEvent) };
    case "sensitive":
      return { stopReason: "error", errorMessage: "Provider stopped with: sensitive" };
    default:
      return { stopReason: "error", errorMessage: `Unhandled Claude Code stop reason: ${reason ?? "missing"}` };
  }
}

function parseArguments(raw: string, fallback: ToolCall["arguments"]): ToolCall["arguments"] {
  if (!raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as ToolCall["arguments"]) : fallback;
  } catch {
    return fallback;
  }
}

function updateUsage(output: AssistantMessage, model: Model<any>, usage: Partial<NativeUsage> | undefined): void {
  if (!usage) return;
  if (typeof usage.input_tokens === "number") output.usage.input = usage.input_tokens;
  if (typeof usage.output_tokens === "number") output.usage.output = usage.output_tokens;
  if (typeof usage.cache_read_input_tokens === "number") output.usage.cacheRead = usage.cache_read_input_tokens;
  if (typeof usage.cache_creation_input_tokens === "number") output.usage.cacheWrite = usage.cache_creation_input_tokens;
  const oneHour = usage.cache_creation?.ephemeral_1h_input_tokens;
  if (typeof oneHour === "number") output.usage.cacheWrite1h = oneHour;
  const thinking = usage.output_tokens_details?.thinking_tokens;
  if (typeof thinking === "number") output.usage.reasoning = thinking;
  output.usage.totalTokens =
    output.usage.input + output.usage.output + output.usage.cacheRead + output.usage.cacheWrite;
  calculateCost(model, output.usage);
}

function comparableContent(content: AssistantMessage["content"]): unknown[] {
  return content.map((block) => {
    if (block.type === "text") return { type: "text", text: block.text };
    if (block.type === "thinking") {
      return {
        type: "thinking",
        thinking: block.thinking,
        thinkingSignature: block.thinkingSignature,
        redacted: block.redacted,
      };
    }
    return { type: "toolCall", id: block.id, name: block.name, arguments: block.arguments };
  });
}

// Claude can name a tool that Pi never declared. Pi's agent loop answers that
// with a "not found" tool result the model can recover from, so the name passes
// through rather than failing the turn. Aliased (over-long) names resolve through
// the declared-tool map first.
function piToolName(nativeName: string, nativeNames?: ReadonlyMap<string, string>): string {
  const declared = nativeNames?.get(nativeName);
  if (declared !== undefined) return declared;
  return nativeName.startsWith(TOOL_PREFIX) ? nativeName.slice(TOOL_PREFIX.length) : nativeName;
}

function nativeContent(
  content: NativeContentBlock[],
  nativeNames?: ReadonlyMap<string, string>,
): AssistantMessage["content"] {
  const converted: AssistantMessage["content"] = [];
  for (const block of content) {
    if (block.type === "text") {
      converted.push({ type: "text", text: block.text });
    } else if (block.type === "thinking") {
      converted.push({
        type: "thinking",
        thinking: block.thinking,
        thinkingSignature: block.signature,
      });
    } else if (block.type === "redacted_thinking") {
      converted.push({
        type: "thinking",
        thinking: "[Reasoning redacted]",
        thinkingSignature: block.data,
        redacted: true,
      });
    } else if (block.type === "tool_use") {
      converted.push({
        type: "toolCall",
        id: block.id,
        name: piToolName(block.name, nativeNames),
        arguments: block.input as never,
      });
    }
  }
  return converted;
}

class EventTranslator {
  private readonly nativeToContent = new Map<number, number>();
  private sawContentEvent = false;
  private incompleteToolCall = false;
  private streamStopDetails?: RefusalStopDetails | null;

  constructor(
    private readonly model: Model<any>,
    private readonly output: AssistantMessage,
    private readonly stream: AssistantMessageEventStream,
    private readonly nativeNames?: ReadonlyMap<string, string>,
  ) {}

  get stopDetails(): RefusalStopDetails | null | undefined {
    return this.streamStopDetails;
  }

  event(event: AnthropicStreamEvent): void {
    switch (event.type) {
      case "message_start":
        if (event.message.id) this.output.responseId = event.message.id;
        if (event.message.model && event.message.model !== this.model.id) {
          this.output.responseModel = event.message.model;
        }
        updateUsage(this.output, this.model, event.message.usage);
        break;
      case "content_block_start":
        this.startBlock(event.index, event.content_block);
        break;
      case "content_block_delta":
        this.delta(event.index, event.delta);
        break;
      case "content_block_stop":
        this.stopBlock(event.index);
        break;
      case "message_delta": {
        if (event.delta.stop_details !== undefined) this.streamStopDetails = event.delta.stop_details;
        if (event.delta.stop_reason) {
          this.output.rawStopReason = event.delta.stop_reason;
          const mapped = mapStopReason(event.delta.stop_reason, event.delta.stop_details ?? this.streamStopDetails);
          this.output.stopReason = mapped.stopReason;
          this.output.errorMessage = mapped.errorMessage;
        }
        updateUsage(this.output, this.model, event.usage);
        break;
      }
      case "message_stop":
        this.closeNonToolBlocks();
        break;
    }
  }

  finish(
    message: NativeMessage,
    usage: NativeUsage,
    initialSystemMessages?: unknown[],
    refusalEvent?: NativeRefusalEvent,
  ): void {
    this.assertNoOpenToolCalls();
    const authoritative = nativeContent(message.content, this.nativeNames);
    if (!this.sawContentEvent) {
      this.emitComplete(authoritative);
    } else if (JSON.stringify(comparableContent(this.output.content)) !== JSON.stringify(comparableContent(authoritative))) {
      throw new Error("Claude Code final response differs from its incremental stream");
    }

    if (message.id) this.output.responseId = message.id;
    if (message.model && message.model !== this.model.id) {
      this.output.responseModel = message.model;
    }
    updateUsage(this.output, this.model, usage);
    this.output.rawStopReason = message.stop_reason ?? undefined;
    const stopDetails = message.stop_details ?? this.streamStopDetails;
    const mapped = mapStopReason(message.stop_reason, stopDetails, refusalEvent);
    this.output.stopReason = mapped.stopReason;
    this.output.errorMessage = mapped.errorMessage;
    this.output.diagnostics = [
      ...(this.output.diagnostics ?? []),
      makeReplayDiagnostic(message, this.output, initialSystemMessages) as never,
    ];
  }

  private startBlock(nativeIndex: number, native: NativeContentBlock): void {
    this.sawContentEvent = true;
    const contentIndex = this.output.content.length;
    this.nativeToContent.set(nativeIndex, contentIndex);
    if (native.type === "text") {
      this.output.content.push({ type: "text", text: native.text ?? "", nativeIndex } as IndexedText);
      this.stream.push({ type: "text_start", contentIndex, partial: this.output });
    } else if (native.type === "thinking") {
      this.output.content.push({
        type: "thinking",
        thinking: native.thinking ?? "",
        thinkingSignature: native.signature ?? "",
        nativeIndex,
      } as IndexedThinking);
      this.stream.push({ type: "thinking_start", contentIndex, partial: this.output });
    } else if (native.type === "redacted_thinking") {
      this.output.content.push({
        type: "thinking",
        thinking: "[Reasoning redacted]",
        thinkingSignature: native.data,
        redacted: true,
        nativeIndex,
      } as IndexedThinking);
      this.stream.push({ type: "thinking_start", contentIndex, partial: this.output });
    } else if (native.type === "tool_use") {
      this.output.content.push({
        type: "toolCall",
        id: native.id,
        name: piToolName(native.name, this.nativeNames),
        arguments: (native.input ?? {}) as ToolCall["arguments"],
        nativeIndex,
        partialJson: "",
      } as IndexedToolCall);
      this.stream.push({ type: "toolcall_start", contentIndex, partial: this.output });
    }
  }

  private delta(nativeIndex: number, delta: Extract<AnthropicStreamEvent, { type: "content_block_delta" }>["delta"]): void {
    const contentIndex = this.nativeToContent.get(nativeIndex);
    if (contentIndex === undefined) return;
    const block = this.output.content[contentIndex] as IndexedBlock | undefined;
    if (!block) return;

    if (delta.type === "text_delta" && block.type === "text") {
      block.text += delta.text;
      this.stream.push({ type: "text_delta", contentIndex, delta: delta.text, partial: this.output });
    } else if (delta.type === "thinking_delta" && block.type === "thinking") {
      block.thinking += delta.thinking;
      this.stream.push({ type: "thinking_delta", contentIndex, delta: delta.thinking, partial: this.output });
    } else if (delta.type === "signature_delta" && block.type === "thinking") {
      block.thinkingSignature = (block.thinkingSignature ?? "") + delta.signature;
    } else if (delta.type === "input_json_delta" && block.type === "toolCall") {
      block.partialJson += delta.partial_json;
      block.arguments = parseArguments(block.partialJson, block.arguments);
      this.stream.push({ type: "toolcall_delta", contentIndex, delta: delta.partial_json, partial: this.output });
    }
  }

  private closeNonToolBlocks(): void {
    for (const nativeIndex of [...this.nativeToContent.keys()]) {
      const contentIndex = this.nativeToContent.get(nativeIndex)!;
      if (this.output.content[contentIndex]?.type === "toolCall") this.incompleteToolCall = true;
      else this.stopBlock(nativeIndex);
    }
  }

  private assertNoOpenToolCalls(): void {
    if (this.incompleteToolCall) throw new Error("Claude Code message_stop arrived with an incomplete tool call");
    for (const contentIndex of this.nativeToContent.values()) {
      if (this.output.content[contentIndex]?.type === "toolCall") {
        throw new Error("Claude Code message_stop arrived with an incomplete tool call");
      }
    }
  }

  private stopBlock(nativeIndex: number): void {
    const contentIndex = this.nativeToContent.get(nativeIndex);
    if (contentIndex === undefined) return;
    this.nativeToContent.delete(nativeIndex);
    const block = this.output.content[contentIndex] as IndexedBlock | undefined;
    if (!block) return;
    delete (block as Partial<IndexedBlock>).nativeIndex;
    if (block.type === "toolCall" && this.incompleteToolCall) {
      delete (block as Partial<IndexedToolCall>).partialJson;
      return;
    }
    if (block.type === "text") {
      this.stream.push({ type: "text_end", contentIndex, content: block.text, partial: this.output });
    } else if (block.type === "thinking") {
      this.stream.push({ type: "thinking_end", contentIndex, content: block.thinking, partial: this.output });
    } else {
      block.arguments = parseArguments(block.partialJson, block.arguments);
      delete (block as Partial<IndexedToolCall>).partialJson;
      this.stream.push({ type: "toolcall_end", contentIndex, toolCall: block, partial: this.output });
    }
  }

  private emitComplete(content: AssistantMessage["content"]): void {
    for (const source of content) {
      const contentIndex = this.output.content.length;
      if (source.type === "text") {
        this.output.content.push({ ...source });
        this.stream.push({ type: "text_start", contentIndex, partial: this.output });
        if (source.text) this.stream.push({ type: "text_delta", contentIndex, delta: source.text, partial: this.output });
        this.stream.push({ type: "text_end", contentIndex, content: source.text, partial: this.output });
      } else if (source.type === "thinking") {
        this.output.content.push({ ...source });
        this.stream.push({ type: "thinking_start", contentIndex, partial: this.output });
        if (source.thinking && !source.redacted) {
          this.stream.push({ type: "thinking_delta", contentIndex, delta: source.thinking, partial: this.output });
        }
        this.stream.push({ type: "thinking_end", contentIndex, content: source.thinking, partial: this.output });
      } else {
        this.output.content.push({ ...source });
        this.stream.push({ type: "toolcall_start", contentIndex, partial: this.output });
        const json = JSON.stringify(source.arguments);
        if (json) this.stream.push({ type: "toolcall_delta", contentIndex, delta: json, partial: this.output });
        this.stream.push({ type: "toolcall_end", contentIndex, toolCall: source, partial: this.output });
      }
    }
  }
}

export function normalizeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const usageCredits = describeUsageCreditsRejection(message);
  if (usageCredits) return usageCredits;
  if (/prompt is too long|context(?:_| )length|context window exceeded|too many input tokens/iu.test(message)) {
    return `context_length_exceeded: ${message}`;
  }
  return message;
}

const CWD_SECTION = /^<cwd>\r?\n([^\r\n]+)\r?\n<\/cwd>$/u;

interface SessionCwd {
  cwd: string;
  rejected?: { cwd: string; reason: "malformed" | "not-absolute" | "not-a-directory" };
}

/**
 * Pi passes no cwd to providers, but its structured system prompt carries the
 * session cwd as the `cwd` section. Read that section by name, not by searching
 * the rendered prompt, so project instructions or extension sections containing
 * `<cwd>` text cannot redirect Claude Code.
 */
async function resolveSessionCwd(messages: TranscriptContext["messages"]): Promise<SessionCwd> {
  const section = getCurrentSystemMessage(messages)?.sections?.cwd;
  if (section == null) return { cwd: process.cwd() };
  const requested = CWD_SECTION.exec(section)?.[1];
  if (requested === undefined) {
    return { cwd: process.cwd(), rejected: { cwd: section, reason: "malformed" } };
  }
  if (!isAbsolute(requested)) {
    return { cwd: process.cwd(), rejected: { cwd: requested, reason: "not-absolute" } };
  }
  const isDirectory = await stat(requested).then(
    (stats) => stats.isDirectory(),
    () => false,
  );
  if (!isDirectory) {
    return { cwd: process.cwd(), rejected: { cwd: requested, reason: "not-a-directory" } };
  }
  return { cwd: requested };
}

export function streamClaudeCode(
  model: Model<any>,
  sourceContext: TranscriptContext,
  options?: SimpleStreamOptions,
): AssistantMessageEventStream {
  const stream = createAssistantMessageEventStream();
  const output: AssistantMessage = {
    role: "assistant",
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: emptyUsage(),
    stopReason: "pending",
    timestamp: Date.now(),
  };

  void (async () => {
    try {
      const context = { ...sourceContext, messages: prepareMessages(sourceContext.messages, model) };
      const nativeTranscript = prepareNativeTranscript(
        context.messages,
        supportsNativeToolChanges(model.id),
      );
      const transcript = nativeTranscript ? context : collapseSystemMessages(context);
      const initialSystem = getInitialSystemMessage(transcript.messages);
      const systemPrompt = nativeTranscript
        ? initialSystem
          ? getSystemMessageText(initialSystem)
          : ""
        : getCurrentSystemPrompt(transcript.messages);
      const tools = getCurrentTools(transcript.messages);
      const frames = prepareFrames(transcript.messages);
      const initialSystemMessages = getInitialSystemMessages(transcript.messages);
      const preparedTools = prepareTools(tools);
      const sessionCwd = await resolveSessionCwd(transcript.messages);
      if (sessionCwd.rejected) {
        appendAssistantMessageDiagnostic(output, {
          type: "claude-code.session-cwd-fallback",
          timestamp: Date.now(),
          details: sessionCwd.rejected as never,
        });
      }
      // Claude Code otherwise caps output at its own default (32k), far below
      // 128k models' limit, causing high-effort thinking to truncate prematurely.
      const maxTokens = options?.maxTokens ?? (model.maxTokens > 0 ? model.maxTokens : undefined);
      const extraBody = buildExtraBody(
        model.id,
        nativeTranscript?.requestTools ?? preparedTools.nativeTools,
        maxTokens !== undefined ? { ...options, maxTokens } : options,
      );
      const translator = new EventTranslator(
        model,
        output,
        stream,
        nativeToolNameMap(getDeclaredTools(context.messages)),
      );

      let requestModel = nativeModel(model.id);
      let requestSystemPrompt = systemPrompt;
      let requestFrames = frames;
      let requestExtraBody = extraBody;
      let requestBetas = nativeTranscript ? [NATIVE_TOOL_CHANGES_BETA] : undefined;
      if (options?.onPayload) {
        const initialPayload = {
          model: requestModel,
          systemPrompt: requestSystemPrompt,
          frames: requestFrames,
          extraBody: requestExtraBody,
          ...(requestBetas ? { betas: requestBetas } : {}),
        };
        const replacement = await options.onPayload(initialPayload, model);
        if (replacement && typeof replacement === "object" && !Array.isArray(replacement)) {
          const record = replacement as Record<string, unknown>;
          if (typeof record.model === "string") requestModel = record.model;
          if (typeof record.systemPrompt === "string") requestSystemPrompt = record.systemPrompt;
          if (Array.isArray(record.frames)) requestFrames = record.frames as typeof frames;
          if (record.extraBody && typeof record.extraBody === "object" && !Array.isArray(record.extraBody)) {
            requestExtraBody = record.extraBody as Record<string, unknown>;
          }
          if (Array.isArray(record.betas) && record.betas.every((beta) => typeof beta === "string")) {
            requestBetas = record.betas as string[];
          }
        }
      }

      let started = false;
      const ensureStarted = (): void => {
        if (started) return;
        started = true;
        stream.push({ type: "start", partial: output });
      };

      let providerEventChain: Promise<void> | undefined;
      let providerEventError: unknown;
      const observeProviderEvent = (event: AnthropicStreamEvent): void => {
        if (!options?.onProviderStreamEvent || providerEventError !== undefined) return;
        const invoke = () => options.onProviderStreamEvent?.(event, model);
        if (providerEventChain) {
          providerEventChain = providerEventChain
            .then(invoke)
            .catch((error: unknown) => {
              if (providerEventError === undefined) providerEventError = error;
            });
          return;
        }
        try {
          const result = invoke();
          if (result && typeof (result as PromiseLike<void>).then === "function") {
            providerEventChain = Promise.resolve(result).catch((error: unknown) => {
              if (providerEventError === undefined) providerEventError = error;
            });
          }
        } catch (error) {
          providerEventError = error;
        }
      };

      const response = await runClaudeRequest({
        model: requestModel,
        cwd: sessionCwd.cwd,
        frames: requestFrames,
        systemPrompt: requestSystemPrompt,
        manifest: preparedTools.manifest,
        extraBody: requestExtraBody,
        signal: options?.signal,
        timeoutMs: options?.timeoutMs,
        env: options?.env,
        initialSystemMessages,
        nativeSystemInjections: nativeTranscript?.systemInjections,
        betas: requestBetas,
        // A replay that must not touch continuation state (Pi's cache warming: the last request again, capped at
        // one output token) runs on a one-shot process. Its output cap changes the launch fingerprint, so in the
        // session's slot it would close the retained process and leave the next real turn to start another.
        sessionId:
          options?.cacheRetention === "none" || options?.disableContinuation ? undefined : options?.sessionId,
        onStart: () => {
          ensureStarted();
        },
        onResponse: options?.onResponse
          ? async (providerResponse) => {
              ensureStarted();
              await options.onResponse?.(providerResponse, model);
            }
          : undefined,
        onEvent: (event) => {
          ensureStarted();
          observeProviderEvent(event);
          translator.event(event);
        },
      });
      await providerEventChain;
      if (providerEventError !== undefined) throw providerEventError;
      ensureStarted();
      translator.finish(response.message, response.usage, response.initialSystemMessages, response.refusal);
      output.providerThinkingLevel = options?.reasoning;
      const effectiveStopDetails = response.message.stop_details ?? translator.stopDetails;
      output.diagnostics = [
        ...(output.diagnostics ?? []),
        {
          type: "claude-code.turn-relay",
          timestamp: Date.now(),
          details: response.relay as never,
        },
        ...(response.rateLimit
          ? [
              {
                type: "claude-code.rate-limit",
                timestamp: Date.now(),
                details: response.rateLimit as never,
              },
            ]
          : []),
        ...(response.message.stop_reason === "refusal" || response.refusal || effectiveStopDetails
          ? [
              {
                type: "claude-code.refusal",
                timestamp: Date.now(),
                details: {
                  ...(effectiveStopDetails ? { stopDetails: effectiveStopDetails } : {}),
                  ...(response.refusal ? { event: response.refusal } : {}),
                  ...(response.relay.requestId ? { requestId: response.relay.requestId } : {}),
                } as never,
              },
            ]
          : []),
      ];

      if (output.stopReason === "error" || output.stopReason === "aborted" || output.stopReason === "pending") {
        throw new Error(output.errorMessage || `Claude Code ended with ${output.stopReason}`);
      }
      stream.push({ type: "done", reason: output.stopReason, message: output });
      stream.end();
    } catch (error) {
      output.stopReason = options?.signal?.aborted ? "aborted" : "error";
      output.errorMessage = normalizeError(error);
      for (const block of output.content) {
        delete (block as Partial<IndexedBlock>).nativeIndex;
        delete (block as Partial<IndexedToolCall>).partialJson;
      }
      stream.push({ type: "error", reason: output.stopReason, error: output });
      stream.end();
    }
  })();

  return stream;
}
