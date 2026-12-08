import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import * as http from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import type { ChildProcess } from "node:child_process";
import { normalizeContext, type RefreshModelsContext } from "@earendil-works/pi-ai";
import {
  cachedClaudeProcessCount,
  closeClaudeProcesses,
  discoverClaudeModelsShared,
  getClaudeStatusShared,
  resetClaudeProbeCaches,
  runClaudeRequest,
  writeFrame,
} from "../src/claude-cli.ts";
import claudeCodeExtension from "../src/index.ts";
import { CLAUDE_CODE_MODELS } from "../src/model-catalog.ts";
import { createClaudeCodeProvider, PROVIDER_ID } from "../src/provider.ts";
import { streamClaudeCode } from "../src/stream.ts";
import { TurnRelay } from "../src/turn-relay.ts";
import { launchable } from "./fake-command.ts";

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("missing address");
      resolve(address.port);
    });
  });
}

test("auth.apiKey.check() is process-free and inspects executable + credential presence", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "pi-claude-code-fast-check-"));
  const spawnLog = join(root, "spawns.log");
  const configDir = join(root, "config");
  const emptyConfigDir = join(root, "empty-config");
  await mkdir(configDir, { recursive: true });
  await mkdir(emptyConfigDir, { recursive: true });
  await writeFile(
    join(configDir, ".credentials.json"),
    JSON.stringify({ claudeAiOauth: { accessToken: "tok", subscriptionType: "max" } }),
    "utf8",
  );
  const script = join(root, "fake-claude.mjs");
  await writeFile(
    script,
    `#!/usr/bin/env node
import { appendFileSync } from "node:fs";
appendFileSync(process.env.SPAWN_LOG, "spawn\\n");
console.log(JSON.stringify({ loggedIn: true, subscriptionType: "max" }));
`,
    "utf8",
  );
  const executable = await launchable(script);
  t.after(async () => {
    resetClaudeProbeCaches();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  resetClaudeProbeCaches();

  const provider = createClaudeCodeProvider();
  const checkWith = async (overrides: Record<string, string | undefined>) =>
    provider.auth.apiKey?.check?.({
      ctx: {
        env: async (name) => overrides[name],
        fileExists: async () => false,
      },
      signal: new AbortController().signal,
    });

  const ok = await checkWith({
    PI_CLAUDE_CODE_COMMAND: executable,
    PI_CLAUDE_CODE_CONFIG_DIR: configDir,
  });
  assert.equal(ok?.type, "oauth");
  assert.equal(ok?.source, "Claude Code max");

  const loggedOut = await checkWith({
    PI_CLAUDE_CODE_COMMAND: executable,
    PI_CLAUDE_CODE_CONFIG_DIR: emptyConfigDir,
  });
  assert.equal(loggedOut, undefined);

  const missing = await checkWith({
    PI_CLAUDE_CODE_COMMAND: join(root, "does-not-exist.exe"),
    PI_CLAUDE_CODE_CONFIG_DIR: configDir,
  });
  assert.equal(missing, undefined);

  let spawned = "";
  try {
    spawned = await readFile(spawnLog, "utf8");
  } catch {
    spawned = "";
  }
  assert.equal(spawned, "", "startup auth check must never spawn the Claude CLI");
});

test("refreshModels reuses fresh stored models, honors force, and aborts shared probe when all waiters cancel", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "pi-claude-code-refresh-"));
  const probeLog = join(root, "probe.log");
  const script = join(root, "fake-claude.mjs");
  await writeFile(
    script,
    `#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import readline from "node:readline";
appendFileSync(process.env.PROBE_LOG, "discover\\n");
if (process.env.HOLD_MS) {
  setTimeout(() => process.exit(0), Number(process.env.HOLD_MS));
} else {
  for await (const line of readline.createInterface({ input: process.stdin })) {
    const frame = JSON.parse(line);
    if (frame.type === "control_request") {
      console.log(JSON.stringify({
        type: "control_response",
        response: {
          subtype: "success",
          request_id: frame.request_id,
          response: {
            models: [{ value: "claude-sonnet-4-6", resolvedModel: "claude-sonnet-4-6", displayName: "Sonnet", description: "s" }]
          }
        }
      }));
    }
  }
}
`,
    "utf8",
  );
  const executable = await launchable(script);
  t.after(async () => {
    resetClaudeProbeCaches();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  resetClaudeProbeCaches();

  const previousProbeLog = process.env.PROBE_LOG;
  process.env.PROBE_LOG = probeLog;
  t.after(() => {
    if (previousProbeLog === undefined) delete process.env.PROBE_LOG;
    else process.env.PROBE_LOG = previousProbeLog;
  });

  const provider = createClaudeCodeProvider();
  await provider.auth.apiKey?.resolve({
    ctx: {
      env: async (name) => (name === "PI_CLAUDE_CODE_COMMAND" ? executable : undefined),
      fileExists: async () => false,
    },
    signal: new AbortController().signal,
  });

  const storedModel = CLAUDE_CODE_MODELS[0]!;
  let publishedCount = 0;
  const makeContext = (overrides: Partial<RefreshModelsContext>): RefreshModelsContext => ({
    allowNetwork: true,
    signal: new AbortController().signal,
    publish: async (pub) => {
      publishedCount += 1;
      pub.update?.();
      return true;
    },
    ...overrides,
  });

  // Fresh stored catalog + force=false -> must not spawn discovery.
  await provider.refreshModels!(
    makeContext({
      force: false,
      stored: { models: [storedModel], checkedAt: Date.now() },
    }),
  );
  let runs = 0;
  try {
    runs = (await readFile(probeLog, "utf8")).trim().split("\n").filter(Boolean).length;
  } catch {
    runs = 0;
  }
  assert.equal(runs, 0, "fresh stored catalog must skip spawning claude -p");
  assert.ok(publishedCount >= 1);

  // force=true -> must spawn discovery even when stored catalog is fresh.
  await provider.refreshModels!(
    makeContext({
      force: true,
      stored: { models: [storedModel], checkedAt: Date.now() },
    }),
  );
  runs = (await readFile(probeLog, "utf8")).trim().split("\n").filter(Boolean).length;
  assert.equal(runs, 1, "force=true must run live discovery");

  // Aborting all shared waiters cancels the underlying child probe quickly.
  resetClaudeProbeCaches();
  const slowEnv = { PATH: process.env.PATH, PI_CLAUDE_CODE_COMMAND: executable, PROBE_LOG: probeLog, HOLD_MS: "30000" };
  const c1 = new AbortController();
  const c2 = new AbortController();
  const startedAt = Date.now();
  const p1 = discoverClaudeModelsShared(slowEnv, c1.signal);
  const p2 = discoverClaudeModelsShared(slowEnv, c2.signal);
  const r1 = assert.rejects(p1, /one/);
  const r2 = assert.rejects(p2, /two/);
  c1.abort(new Error("one"));
  c2.abort(new Error("two"));
  await Promise.all([r1, r2]);
  assert.ok(Date.now() - startedAt < 5_000, "all waiters aborting must reject immediately and kill the probe");

  // Also verify shared status probe aborts when sole waiter aborts.
  const sc = new AbortController();
  const sp = getClaudeStatusShared(slowEnv, sc.signal);
  const sr = assert.rejects(sp, /stop-status/);
  sc.abort(new Error("stop-status"));
  await sr;
});

test("session_shutdown closes warm Claude processes and disposes cleanup without leaking across reloads", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "pi-claude-code-shutdown-"));
  const script = join(root, "fake-claude.mjs");
  await writeFile(
    script,
    `#!/usr/bin/env node
import readline from "node:readline";
if (process.argv.includes("auth") && process.argv.includes("status")) {
  console.log(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "test" }));
  process.exit(0);
}
for await (const line of readline.createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const frame = JSON.parse(line);
  if (frame.type !== "user") continue;
  const usage = { input_tokens: 1, output_tokens: 1 };
  console.log(JSON.stringify({ type: "stream_event", event: { type: "message_stop" } }));
  console.log(JSON.stringify({ type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", usage } }));
  console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, usage }));
}
`,
    "utf8",
  );
  const executable = await launchable(script);
  t.after(async () => {
    await closeClaudeProcesses();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const shutdownHandlers: Array<() => Promise<void> | void> = [];
  const fakePi = {
    registerProvider() {},
    registerCommand() {},
    on(event: string, handler: () => Promise<void> | void) {
      if (event === "session_shutdown") shutdownHandlers.push(handler);
    },
  };

  // Simulate two reloads: each registers and shuts down cleanly.
  claudeCodeExtension(fakePi as never);
  assert.equal(shutdownHandlers.length, 1);

  await runClaudeRequest({
    model: "sonnet",
    cwd: root,
    frames: [{ type: "user", message: { role: "user", content: [{ type: "text", text: "hi" }] } }],
    systemPrompt: "sys",
    manifest: [],
    extraBody: {},
    env: { PATH: process.env.PATH, PI_CLAUDE_CODE_COMMAND: executable },
    sessionId: "shutdown-session",
    timeoutMs: 5_000,
  });
  assert.equal(cachedClaudeProcessCount(), 1, "warm process retained before shutdown");

  await shutdownHandlers[0]!();
  assert.equal(cachedClaudeProcessCount(), 0, "session_shutdown must close warm processes");
});

test("skips provider, command, cleanup and shutdown registration inside a subagent child (PI_SUBAGENT_CHILD=1)", () => {
  const prev = process.env.PI_SUBAGENT_CHILD;
  process.env.PI_SUBAGENT_CHILD = "1";
  const calls: string[] = [];
  const fakePi = {
    registerProvider() {
      calls.push("registerProvider");
    },
    registerCommand() {
      calls.push("registerCommand");
    },
    on(event: string) {
      calls.push(`on:${event}`);
    },
  };
  try {
    claudeCodeExtension(fakePi as never);
    assert.deepEqual(calls, []);
  } finally {
    if (prev === undefined) delete process.env.PI_SUBAGENT_CHILD;
    else process.env.PI_SUBAGENT_CHILD = prev;
  }
});

test("TurnRelay aborts stalled upstream requests when timeout fires", async () => {
  const hangingSockets: http.ServerResponse[] = [];
  const upstream = http.createServer((request, response) => {
    request.resume();
    hangingSockets.push(response);
    // Deliberately never respond so TurnRelay's upstreamRequest timeout fires.
  });
  const upstreamPort = await listen(upstream);
  const relay = new TurnRelay(`http://127.0.0.1:${upstreamPort}`, 150);

  try {
    const baseUrl = await relay.start();
    const started = Date.now();
    const response = await fetch(`${baseUrl}/v1/messages`, { method: "POST", body: "{}" });
    assert.equal(response.status, 502);
    await response.text();
    await relay.settled();
    assert.ok(Date.now() - started < 3_000, "relay must settle promptly on upstream timeout");
    assert.match(relay.failure ?? "", /timed out/iu);
    assert.equal(relay.upstreamFailed, true);
  } finally {
    for (const res of hangingSockets) res.destroy();
    await relay.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});

test("writeFrame handles drain, close, and abort with full listener cleanup", async () => {
  const makeFakeChild = () => {
    const stdin = new PassThrough({ highWaterMark: 1 });
    // Force backpressure by not reading from PassThrough.
    const child = Object.assign(new EventEmitter(), { stdin }) as unknown as ChildProcess;
    return { child, stdin };
  };

  const frame = { type: "user" as const, message: { role: "user" as const, content: [{ type: "text" as const, text: "x".repeat(64) }] } };

  // 1. Drain path cleans up listeners.
  {
    const { child, stdin } = makeFakeChild();
    const writePromise = writeFrame(child, frame);
    stdin.resume();
    const uuid = await writePromise;
    assert.ok(uuid.length > 0);
    assert.equal(stdin.listenerCount("drain"), 0);
    assert.equal(stdin.listenerCount("error"), 0);
    assert.equal(stdin.listenerCount("close"), 0);
  }

  // 2. Close during backpressure rejects cleanly.
  {
    const { child, stdin } = makeFakeChild();
    const writePromise = writeFrame(child, frame);
    stdin.destroy();
    await assert.rejects(writePromise, /stdin closed/);
    assert.equal(stdin.listenerCount("drain"), 0);
    assert.equal(stdin.listenerCount("close"), 0);
  }

  // 3. Abort during backpressure rejects cleanly and cleans listeners.
  {
    const { child, stdin } = makeFakeChild();
    const controller = new AbortController();
    const writePromise = writeFrame(child, frame, controller.signal);
    controller.abort(new Error("cancelled-write"));
    await assert.rejects(writePromise, /cancelled-write/);
    assert.equal(stdin.listenerCount("drain"), 0);
    assert.equal(stdin.listenerCount("error"), 0);
    assert.equal(stdin.listenerCount("close"), 0);
  }
});

test("streamClaudeCode wires onPayload, onResponse, onProviderStreamEvent and defers start until setup succeeds", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "pi-claude-code-hooks-"));
  const script = join(root, "fake-claude.mjs");
  await writeFile(
    script,
    `#!/usr/bin/env node
import readline from "node:readline";
if (process.argv.includes("auth") && process.argv.includes("status")) {
  console.log(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "test" }));
  process.exit(0);
}
for await (const line of readline.createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const frame = JSON.parse(line);
  if (frame.type !== "user") continue;
  const usage = { input_tokens: 2, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const events = [
    { type: "message_start", message: { id: "m_hook", role: "assistant", content: [], usage } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "hello" } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage },
    { type: "message_stop" },
  ];
  for (const event of events) console.log(JSON.stringify({ type: "stream_event", event }));
  console.log(JSON.stringify({ type: "assistant", message: { id: "m_hook", role: "assistant", content: [{ type: "text", text: "hello" }], stop_reason: "end_turn", usage } }));
  console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, usage }));
}
`,
    "utf8",
  );
  const executable = await launchable(script);
  t.after(async () => {
    await closeClaudeProcesses();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const model = CLAUDE_CODE_MODELS.find((candidate) => candidate.provider === PROVIDER_ID)!;
  const transcript = normalizeContext({
    systemPrompt: "base system",
    messages: [{ role: "user" as const, content: [{ type: "text" as const, text: "hi" }], timestamp: 0 }],
  });

  // Setup failure (onPayload throws): no `start` event emitted, only `error`.
  {
    const stream = streamClaudeCode(model, transcript, {
      env: { PI_CLAUDE_CODE_COMMAND: executable },
      onPayload: async () => {
        throw new Error("payload-rejected");
      },
    });
    const types: string[] = [];
    for await (const event of stream) types.push(event.type);
    const result = await stream.result();
    assert.equal(result.stopReason, "error");
    assert.match(result.errorMessage ?? "", /payload-rejected/);
    assert.deepEqual(types, ["error"], "start must not be emitted when setup fails");
  }

  // Happy path: onPayload -> start -> onResponse -> onProviderStreamEvent -> content -> done.
  {
    const trace: string[] = [];
    const providerEvents: string[] = [];
    const stream = streamClaudeCode(model, transcript, {
      env: { PI_CLAUDE_CODE_COMMAND: executable },
      cacheRetention: "none",
      timeoutMs: 5_000,
      onPayload: async (payload) => {
        trace.push("onPayload");
        assert.ok(payload && typeof payload === "object");
        return undefined;
      },
      onResponse: async (response) => {
        trace.push(`onResponse:${response.status}`);
      },
      onProviderStreamEvent: (event) => {
        const type = (event as { type?: string }).type ?? "unknown";
        providerEvents.push(type);
        if (type === "message_start") trace.push("onProviderStreamEvent:message_start");
      },
    });
    for await (const event of stream) {
      if (event.type === "start" || event.type === "text_delta" || event.type === "done") {
        trace.push(`stream:${event.type}`);
      }
    }
    const result = await stream.result();
    assert.equal(result.stopReason, "stop", result.errorMessage);
    assert.ok(providerEvents.includes("message_stop"));
    assert.ok(trace.indexOf("onPayload") < trace.indexOf("stream:start"));
    assert.ok(trace.indexOf("stream:start") < trace.indexOf("onResponse:0"));
    assert.ok(trace.indexOf("onResponse:0") < trace.indexOf("onProviderStreamEvent:message_start"));
    assert.ok(trace.indexOf("stream:text_delta") < trace.indexOf("stream:done"));
  }
});
