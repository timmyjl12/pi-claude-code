import assert from "node:assert/strict";
import * as http from "node:http";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { cachedClaudeProcessCount, closeClaudeProcesses, runClaudeRequest } from "../src/claude-cli.ts";
import { CLAUDE_CODE_MODELS } from "../src/model-catalog.ts";
import { streamClaudeCode } from "../src/stream.ts";
import { nativeToolName } from "../src/transcript.ts";
import { launchable } from "./fake-command.ts";

test("hands Pi a tool call for a tool it never declared", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-claude-code-stream-"));
  const script = join(root, "fake-claude.mjs");
  await writeFile(
    script,
    `#!/usr/bin/env node
import readline from "node:readline";
if (process.argv.includes("auth") && process.argv.includes("status")) {
  console.log(JSON.stringify({loggedIn: true, authMethod: "claude.ai", subscriptionType: "test"}));
  process.exit(0);
}
const input = readline.createInterface({input: process.stdin, crlfDelay: Infinity});
for await (const line of input) {
  const frame = JSON.parse(line);
  if (frame.type === "control_request" && frame.request?.subtype === "initialize") {
    console.log(JSON.stringify({type: "control_response", response: {subtype: "success", request_id: frame.request_id, response: {models: []}}}));
    continue;
  }
  if (frame.type !== "user") continue;
  const usage = {input_tokens: 3, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0};
  const content = [{type: "tool_use", id: "tool_fake", name: "mcp__pi__aggregate_rum_events", input: {query: "*"}}];
  const events = [
    {type: "message_start", message: {id: "m_fake", role: "assistant", content: [], usage}},
    {type: "content_block_start", index: 0, content_block: {type: "tool_use", id: "tool_fake", name: "mcp__pi__aggregate_rum_events", input: {}}},
    {type: "content_block_delta", index: 0, delta: {type: "input_json_delta", partial_json: '{"query":"*"}'}},
    {type: "content_block_stop", index: 0},
    {type: "message_delta", delta: {stop_reason: "tool_use"}, usage},
    {type: "message_stop"}
  ];
  for (const event of events) console.log(JSON.stringify({type: "stream_event", event}));
  console.log(JSON.stringify({type: "assistant", message: {id: "m_fake", role: "assistant", content, stop_reason: "tool_use", usage}}));
  console.log(JSON.stringify({type: "result", subtype: "error_max_turns", is_error: true, usage}));
}
`,
    "utf8",
  );
  const executable = await launchable(script);

  try {
    const model = CLAUDE_CODE_MODELS.find((candidate) => candidate.id === "claude-opus-5-5")!;
    const stream = streamClaudeCode(
      model,
      {
        systemPrompt: "system",
        messages: [{ role: "user", content: [{ type: "text", text: "count errors" }], timestamp: 0 }],
        tools: [{ name: "mcp__datadog__aggregate_rum_events", description: "Aggregate RUM", parameters: { type: "object" } }],
      } as never,
      { env: { PI_CLAUDE_CODE_COMMAND: executable }, timeoutMs: 5_000, cacheRetention: "none" } as never,
    );
    const message = await stream.result();
    assert.equal(message.stopReason, "toolUse", message.errorMessage);
    assert.deepEqual(
      message.content.map((block) => (block.type === "toolCall" ? [block.name, block.arguments] : block.type)),
      [["aggregate_rum_events", { query: "*" }]],
    );
  } finally {
    await closeClaudeProcesses();
    await rm(root, { recursive: true, force: true });
  }
});

test("maps an aliased over-long tool name back to the Pi tool", async () => {
  const longName = "mcp__radius__billing_membershipPaymentMethodSessions_create";
  const native = nativeToolName(longName);
  assert.notEqual(native, `mcp__pi__${longName}`);
  const root = await mkdtemp(join(tmpdir(), "pi-claude-code-alias-"));
  const script = join(root, "fake-claude.mjs");
  await writeFile(
    script,
    `#!/usr/bin/env node
import readline from "node:readline";
if (process.argv.includes("auth") && process.argv.includes("status")) {
  console.log(JSON.stringify({loggedIn: true, authMethod: "claude.ai", subscriptionType: "test"}));
  process.exit(0);
}
const name = ${JSON.stringify(native)};
for await (const line of readline.createInterface({input: process.stdin, crlfDelay: Infinity})) {
  const frame = JSON.parse(line);
  if (frame.type === "control_request" && frame.request?.subtype === "initialize") {
    console.log(JSON.stringify({type: "control_response", response: {subtype: "success", request_id: frame.request_id, response: {models: []}}}));
    continue;
  }
  if (frame.type !== "user") continue;
  const usage = {input_tokens: 3, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0};
  const content = [{type: "tool_use", id: "tool_alias", name, input: {}}];
  const events = [
    {type: "message_start", message: {id: "m_alias", role: "assistant", content: [], usage}},
    {type: "content_block_start", index: 0, content_block: {type: "tool_use", id: "tool_alias", name, input: {}}},
    {type: "content_block_delta", index: 0, delta: {type: "input_json_delta", partial_json: "{}"}},
    {type: "content_block_stop", index: 0},
    {type: "message_delta", delta: {stop_reason: "tool_use"}, usage},
    {type: "message_stop"}
  ];
  for (const event of events) console.log(JSON.stringify({type: "stream_event", event}));
  console.log(JSON.stringify({type: "assistant", message: {id: "m_alias", role: "assistant", content, stop_reason: "tool_use", usage}}));
  console.log(JSON.stringify({type: "result", subtype: "error_max_turns", is_error: true, usage}));
}
`,
    "utf8",
  );
  const executable = await launchable(script);
  try {
    const model = CLAUDE_CODE_MODELS.find((candidate) => candidate.id === "claude-opus-5-5")!;
    const message = await streamClaudeCode(
      model,
      {
        // Pi hands providers a TranscriptContext: tools live on the leading system message.
        messages: [
          {
            role: "system",
            content: "system",
            toolsAdded: [{ name: longName, description: "long", parameters: { type: "object" } }],
            timestamp: 0,
          },
          { role: "user", content: [{ type: "text", text: "pay" }], timestamp: 0 },
        ],
      } as never,
      { env: { PI_CLAUDE_CODE_COMMAND: executable }, timeoutMs: 5_000, cacheRetention: "none" } as never,
    ).result();
    assert.equal(message.stopReason, "toolUse", message.errorMessage);
    assert.deepEqual(
      message.content.map((block) => (block.type === "toolCall" ? block.name : block.type)),
      [longName],
    );
  } finally {
    await closeClaudeProcesses();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test("a cache-warming replay leaves the session's retained Claude process alone", async () => {
  // Pi's cache warmer replays the last request with `maxTokens: 1` and `disableContinuation: true`. The output cap
  // changes the launch fingerprint, so routing the replay through the session's process slot closed the retained
  // worker, started one for the replay, and made the next real turn start a third.
  const root = await mkdtemp(join(tmpdir(), "pi-claude-code-warm-"));
  const script = join(root, "fake-claude.mjs");
  const log = join(root, "starts.log");
  await writeFile(log, "", "utf8");
  await writeFile(
    script,
    `#!/usr/bin/env node
import {appendFileSync} from "node:fs";
import readline from "node:readline";
if (process.argv.includes("auth") && process.argv.includes("status")) {
  console.log(JSON.stringify({loggedIn: true, authMethod: "claude.ai", subscriptionType: "test"}));
  process.exit(0);
}
appendFileSync(process.env.START_LOG, "start maxOutput=" + (process.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS ?? "default") + "\\n");
let queries = 0;
for await (const line of readline.createInterface({input: process.stdin, crlfDelay: Infinity})) {
  const frame = JSON.parse(line);
  if (frame.type === "control_request" && frame.request?.subtype === "initialize") {
    console.log(JSON.stringify({type: "control_response", response: {subtype: "success", request_id: frame.request_id, response: {models: []}}}));
    continue;
  }
  if (frame.type !== "user") continue;
  if (frame.shouldQuery === false) { console.log(JSON.stringify({type: "result", num_turns: 0})); continue; }
  queries += 1;
  const usage = {input_tokens: 3, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0};
  const content = [{type: "text", text: "reply " + queries}];
  console.log(JSON.stringify({type: "stream_event", event: {type: "message_stop"}}));
  console.log(JSON.stringify({type: "assistant", message: {id: "m" + queries, role: "assistant", content, stop_reason: "end_turn", usage}}));
  console.log(JSON.stringify({type: "result", subtype: "success", is_error: false, usage}));
}
`,
    "utf8",
  );
  const executable = await launchable(script);
  const model = CLAUDE_CODE_MODELS.find((candidate) => candidate.id === "claude-opus-5-5")!;
  const user = (text: string) => ({ role: "user", content: [{ type: "text", text }], timestamp: 0 });
  const starts = async () => (await readFile(log, "utf8")).trim().split("\n").filter(Boolean);
  const send = async (messages: unknown[], extra: Record<string, unknown> = {}) => {
    const message = await streamClaudeCode(
      model,
      { systemPrompt: "system", messages, tools: [] } as never,
      { env: { PI_CLAUDE_CODE_COMMAND: executable, START_LOG: log }, timeoutMs: 5_000, sessionId: "warm-session", ...extra } as never,
    ).result();
    assert.equal(message.stopReason, "stop", message.errorMessage);
    return message;
  };

  try {
    const first = await send([user("one")]);
    const secondTurn = [user("one"), first, user("two")];
    const second = await send(secondTurn);
    assert.deepEqual(await starts(), [`start maxOutput=${model.maxTokens}`], "turn 2 continues the retained process");

    await send(secondTurn, { maxTokens: 1, disableContinuation: true });
    assert.equal(cachedClaudeProcessCount(), 1, "the session's process is still retained after the replay");

    await send([...secondTurn, second, user("three")]);
    assert.deepEqual(
      await starts(),
      [`start maxOutput=${model.maxTokens}`, "start maxOutput=1"],
      "one extra process for the replay; turn 3 continues the original",
    );
  } finally {
    await closeClaudeProcesses();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

type CutBlock = "text" | "thinking" | "tool_use" | "mixed";

async function runCutStream(blockType: CutBlock, closeBlock = false, lateStop = false) {
  const root = await mkdtemp(join(tmpdir(), "pi-claude-code-cut-block-"));
  try {
    const script = join(root, "fake-claude.mjs");
    const content =
      blockType === "text"
        ? [{ type: "text", text: "cut reply" }]
        : blockType === "thinking"
          ? [{ type: "thinking", thinking: "cut thought", signature: "sig" }]
          : blockType === "tool_use"
            ? [{ type: "tool_use", id: "tool_cut", name: "mcp__pi__demo", input: {} }]
            : [
                { type: "text", text: "cut reply" },
                { type: "tool_use", id: "tool_cut", name: "mcp__pi__demo", input: {} },
              ];
    const initialBlock =
      blockType === "text"
        ? { type: "text", text: "" }
        : blockType === "thinking"
          ? { type: "thinking", thinking: "", signature: "" }
          : content[0];
    const usage = { input_tokens: 3, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    const stopReason = blockType === "text" || blockType === "thinking" ? "end_turn" : "tool_use";
    const hasToolCall = stopReason === "tool_use";
    const events: unknown[] = [
      { type: "message_start", message: { id: "m_cut", role: "assistant", content: [], usage } },
      { type: "content_block_start", index: 0, content_block: initialBlock },
    ];
    if (blockType === "mixed") {
      events.push(
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "cut reply" } },
        { type: "content_block_start", index: 1, content_block: content[1] },
      );
    } else if (blockType === "text") {
      events.push({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "cut reply" } });
    } else if (blockType === "thinking") {
      events.push(
        { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "cut thought" } },
        { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "sig" } },
      );
    }
    if (closeBlock) events.push({ type: "content_block_stop", index: 0 });
    events.push(
      { type: "message_delta", delta: { stop_reason: stopReason }, usage },
      { type: "message_stop" },
    );
    if (lateStop) events.push({ type: "content_block_stop", index: blockType === "mixed" ? 1 : 0 });
    await writeFile(
      script,
      `#!/usr/bin/env node
import readline from "node:readline";
if (process.argv.includes("auth") && process.argv.includes("status")) {
  console.log(JSON.stringify({loggedIn: true, authMethod: "claude.ai", subscriptionType: "test"}));
  process.exit(0);
}
const content = ${JSON.stringify(content)};
const events = ${JSON.stringify(events)};
const usage = ${JSON.stringify(usage)};
for await (const line of readline.createInterface({input: process.stdin, crlfDelay: Infinity})) {
  const frame = JSON.parse(line);
  if (frame.type !== "user") continue;
  for (const event of events) console.log(JSON.stringify({type: "stream_event", event}));
  console.log(JSON.stringify({type: "assistant", message: {id: "m_cut", role: "assistant", content, stop_reason: ${JSON.stringify(stopReason)}, usage}}));
  console.log(JSON.stringify({type: "result", subtype: ${JSON.stringify(hasToolCall ? "error_max_turns" : "success")}, is_error: ${hasToolCall}, usage}));
}
`,
      "utf8",
    );
    const executable = await launchable(script);
    const model = CLAUDE_CODE_MODELS.find((candidate) => candidate.id === "claude-opus-5-5")!;
    const tools = hasToolCall ? [{ name: "demo", description: "Demo", parameters: { type: "object" } }] : [];
    const stream = streamClaudeCode(
      model,
      { systemPrompt: "system", messages: [{ role: "user", content: [{ type: "text", text: "test" }], timestamp: 0 }], tools } as never,
      { env: { PI_CLAUDE_CODE_COMMAND: executable }, timeoutMs: 5_000, cacheRetention: "none" } as never,
    );
    const eventTypes: string[] = [];
    for await (const event of stream) eventTypes.push(event.type);
    const message = await stream.result();
    return { eventTypes, message };
  } finally {
    await closeClaudeProcesses();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

test("closes cut text and thinking blocks exactly once at message_stop", async (t) => {
  for (const blockType of ["text", "thinking"] as const) {
    await t.test(blockType, async () => {
      const { eventTypes, message } = await runCutStream(blockType);
      const endEvent = blockType === "text" ? "text_end" : "thinking_end";
      assert.equal(message.stopReason, "stop", message.errorMessage);
      assert.equal(eventTypes.filter((type) => type === endEvent).length, 1);
      assert(eventTypes.indexOf(endEvent) < eventTypes.indexOf("done"));
    });
  }
});

test("does not duplicate a text block closed before message_stop", async () => {
  const { eventTypes, message } = await runCutStream("text", true);
  assert.equal(message.stopReason, "stop", message.errorMessage);
  assert.equal(eventTypes.filter((type) => type === "text_end").length, 1);
});

test("rejects a zero-delta tool block left open at message_stop", async () => {
  const { eventTypes, message } = await runCutStream("tool_use");
  assert.equal(message.stopReason, "error");
  assert.match(message.errorMessage ?? "", /incomplete tool call/);
  assert.equal(eventTypes.includes("done"), false);
  assert.equal(eventTypes.includes("toolcall_end"), false);
});

test("a tool stop after message_stop cannot complete the tool call", async () => {
  const { eventTypes, message } = await runCutStream("tool_use", false, true);
  assert.equal(message.stopReason, "error");
  assert.match(message.errorMessage ?? "", /incomplete tool call/);
  assert.equal(eventTypes.includes("done"), false);
  assert.equal(eventTypes.includes("toolcall_end"), false);
});

test("a mixed cut closes text but rejects the late tool block", async () => {
  const { eventTypes, message } = await runCutStream("mixed", false, true);
  assert.equal(message.stopReason, "error");
  assert.match(message.errorMessage ?? "", /incomplete tool call/);
  assert.equal(eventTypes.filter((type) => type === "text_end").length, 1);
  assert.equal(eventTypes.includes("done"), false);
  assert.equal(eventTypes.includes("toolcall_end"), false);
});

test("streamClaudeCode defaults maxTokens, resolves session cwd, and records responseModel", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "pi-claude-code-stream-meta-")));
  const sessionDir = join(root, "worktree");
  await mkdir(sessionDir, { recursive: true });
  const observedPath = join(root, "observed.json");
  const script = join(root, "fake-claude.mjs");
  await writeFile(
    script,
    `#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import readline from "node:readline";
if (process.argv.includes("auth") && process.argv.includes("status")) {
  console.log(JSON.stringify({loggedIn: true, authMethod: "claude.ai", subscriptionType: "test"}));
  process.exit(0);
}
const settingsIdx = process.argv.indexOf("--settings");
const settings = settingsIdx >= 0 ? JSON.parse(readFileSync(process.argv[settingsIdx + 1], "utf8")) : {};
writeFileSync(${JSON.stringify(observedPath)}, JSON.stringify({
  cwd: process.cwd(),
  maxOutputEnv: process.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS,
  silentTurnReminder: process.env.CLAUDE_CODE_SILENT_TURN_REMINDER,
  disableAttachments: process.env.CLAUDE_CODE_DISABLE_ATTACHMENTS,
  disableAccountDialog: process.env.CLAUDE_CODE_DISABLE_ACCOUNT_DIALOG,
  extraBody: JSON.parse(settings.env?.CLAUDE_CODE_EXTRA_BODY ?? "{}"),
}));
for await (const line of readline.createInterface({input: process.stdin, crlfDelay: Infinity})) {
  const frame = JSON.parse(line);
  if (frame.type !== "user") continue;
  const usage = {input_tokens: 2, output_tokens: 1};
  const events = [
    {type: "message_start", message: {id: "m_res", model: "claude-opus-5-5", role: "assistant", content: [], usage}},
    {type: "content_block_start", index: 0, content_block: {type: "text", text: ""}},
    {type: "content_block_delta", index: 0, delta: {type: "text_delta", text: "ok"}},
    {type: "content_block_stop", index: 0},
    {type: "message_delta", delta: {stop_reason: "end_turn"}, usage},
    {type: "message_stop"}
  ];
  for (const event of events) console.log(JSON.stringify({type: "stream_event", event}));
  console.log(JSON.stringify({type: "assistant", message: {id: "m_res", model: "claude-opus-5-5", role: "assistant", content: [{type: "text", text: "ok"}], stop_reason: "end_turn", usage}}));
  console.log(JSON.stringify({type: "result", subtype: "success", is_error: false, usage}));
}
`,
    "utf8",
  );
  const executable = await launchable(script);
  const defaultModel = CLAUDE_CODE_MODELS.find((candidate) => candidate.id === "default")!;
  try {
    const stream = streamClaudeCode(
      defaultModel,
      {
        messages: [
          {
            role: "system",
            content: `system\n<cwd>\n${sessionDir}\n</cwd>`,
            sections: { cwd: `<cwd>\n${sessionDir}\n</cwd>` },
            timestamp: 0,
          },
          { role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1 },
        ],
      } as never,
      { env: { PI_CLAUDE_CODE_COMMAND: executable }, timeoutMs: 5_000, cacheRetention: "none" } as never,
    );
    for await (const _event of stream);
    const message = await stream.result();
    assert.equal(message.stopReason, "stop", message.errorMessage);
    assert.equal(message.responseModel, "claude-opus-5-5");

    const observed = JSON.parse(await readFile(observedPath, "utf8")) as {
      cwd: string;
      maxOutputEnv: string;
      silentTurnReminder: string;
      disableAttachments: string;
      disableAccountDialog: string;
      extraBody: { max_tokens?: number };
    };
    assert.equal(await realpath(observed.cwd), sessionDir);
    assert.equal(observed.extraBody.max_tokens, defaultModel.maxTokens);
    assert.equal(observed.maxOutputEnv, String(defaultModel.maxTokens));
    assert.equal(observed.silentTurnReminder, "off");
    assert.equal(observed.disableAttachments, "1");
    assert.equal(observed.disableAccountDialog, "1");

    // When model.maxTokens is 0 and options.maxTokens is omitted, max_tokens is omitted.
    const zeroBudgetModel = { ...defaultModel, maxTokens: 0 };
    const zeroStream = streamClaudeCode(
      zeroBudgetModel,
      {
        messages: [
          {
            role: "system",
            content: "system",
            sections: { cwd: "<cwd>\nrelative/path\n</cwd>" },
            timestamp: 0,
          },
          { role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1 },
        ],
      } as never,
      { env: { PI_CLAUDE_CODE_COMMAND: executable }, timeoutMs: 5_000, cacheRetention: "none" } as never,
    );
    for await (const _event of zeroStream);
    const zeroMessage = await zeroStream.result();
    assert.equal(zeroMessage.stopReason, "stop", zeroMessage.errorMessage);
    const zeroObserved = JSON.parse(await readFile(observedPath, "utf8")) as {
      cwd: string;
      extraBody: { max_tokens?: number };
    };
    assert.equal(zeroObserved.extraBody.max_tokens, undefined);
    assert.equal(await realpath(zeroObserved.cwd), await realpath(process.cwd()));
    const notAbsDiag = zeroMessage.diagnostics?.find((d) => d.type === "claude-code.session-cwd-fallback");
    assert.equal((notAbsDiag?.details as { reason?: string } | undefined)?.reason, "not-absolute");

    // Malformed cwd section also reports reason: "malformed".
    const malformedStream = streamClaudeCode(
      zeroBudgetModel,
      {
        messages: [
          {
            role: "system",
            content: "system",
            sections: { cwd: "not-a-cwd-tag" },
            timestamp: 0,
          },
          { role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1 },
        ],
      } as never,
      { env: { PI_CLAUDE_CODE_COMMAND: executable }, timeoutMs: 5_000, cacheRetention: "none" } as never,
    );
    for await (const _event of malformedStream);
    const malformedMessage = await malformedStream.result();
    assert.equal(malformedMessage.stopReason, "stop", malformedMessage.errorMessage);
    const malformedDiag = malformedMessage.diagnostics?.find((d) => d.type === "claude-code.session-cwd-fallback");
    assert.equal((malformedDiag?.details as { reason?: string } | undefined)?.reason, "malformed");
  } finally {
    await closeClaudeProcesses();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test("surfaces refusal stop_details and model_refusal_no_fallback even when fallback POST is denied", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "pi-claude-code-refusal-")));
  const relayScript = join(root, "fake-claude-relay.mjs");
  const streamScript = join(root, "fake-claude-stream.mjs");
  // Part 1: Relay path — simulate Claude Code 2.1.345+ attempting a refusal-fallback
  // second POST to the single-use TurnRelay (which denies it) and emitting model_refusal_no_fallback.
  const upstream = http.createServer(async (request, response) => {
    for await (const _chunk of request);
    response.writeHead(200, { "content-type": "text/event-stream", "request-id": "req_refusal_1" });
    const usage = { input_tokens: 5, output_tokens: 2 };
    const events = [
      { type: "message_start", message: { id: "m_ref", role: "assistant", content: [], usage } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "cannot comply" } },
      { type: "content_block_stop", index: 0 },
      {
        type: "message_delta",
        delta: {
          stop_reason: "refusal",
          stop_details: { type: "refusal", category: "cryptanalysis", explanation: "flagged by safety classifier" },
        },
        usage,
      },
      { type: "message_stop" },
    ];
    response.end(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""));
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", () => resolve()));
  const { port } = upstream.address() as { port: number };
  await writeFile(
    relayScript,
    `#!/usr/bin/env node
import readline from "node:readline";
if (process.argv.includes("auth") && process.argv.includes("status")) {
  console.log(JSON.stringify({loggedIn: true, authMethod: "claude.ai", subscriptionType: "test"}));
  process.exit(0);
}
for await (const line of readline.createInterface({input: process.stdin, crlfDelay: Infinity})) {
  const frame = JSON.parse(line);
  if (frame.type !== "user") continue;
  const first = await fetch(process.env.ANTHROPIC_BASE_URL + "/v1/messages", {
    method: "POST",
    headers: {"content-type": "application/json"},
    body: JSON.stringify({model: "claude-opus-5-5", messages: [frame.message]}),
  });
  await first.text();
  // Attempt a native refusal-fallback retry; TurnRelay must deny it cleanly.
  const retry = await fetch(process.env.ANTHROPIC_BASE_URL + "/v1/messages", {
    method: "POST",
    headers: {"content-type": "application/json"},
    body: JSON.stringify({model: "claude-opus-5", messages: [frame.message]}),
  });
  await retry.text();
  console.log(JSON.stringify({
    type: "system",
    subtype: "model_refusal_no_fallback",
    original_model: "claude-opus-5-5",
    request_id: "req_refusal_1",
    api_refusal_category: "cryptanalysis",
    api_refusal_explanation: "flagged by safety classifier",
    content: "Refused"
  }));
  console.log(JSON.stringify({type: "result", subtype: "error_during_execution", is_error: true, usage: {input_tokens: 5, output_tokens: 2}}));
}
`,
    "utf8",
  );
  // Part 2: streamClaudeCode path — emit refusal via incremental message_delta.stop_details ONLY
  // (final assistant message omits stop_details and no refusal system event is sent).
  await writeFile(
    streamScript,
    `#!/usr/bin/env node
import readline from "node:readline";
if (process.argv.includes("auth") && process.argv.includes("status")) {
  console.log(JSON.stringify({loggedIn: true, authMethod: "claude.ai", subscriptionType: "test"}));
  process.exit(0);
}
for await (const line of readline.createInterface({input: process.stdin, crlfDelay: Infinity})) {
  const frame = JSON.parse(line);
  if (frame.type !== "user") continue;
  const usage = {input_tokens: 5, output_tokens: 2};
  const stopDetails = {type: "refusal", category: "cryptanalysis", explanation: "flagged by safety classifier"};
  const events = [
    {type: "message_start", message: {id: "m_ref", role: "assistant", content: [], usage}},
    {type: "content_block_start", index: 0, content_block: {type: "text", text: ""}},
    {type: "content_block_delta", index: 0, delta: {type: "text_delta", text: "cannot comply"}},
    {type: "content_block_stop", index: 0},
    {type: "message_delta", delta: {stop_reason: "refusal", stop_details: stopDetails}, usage},
    {type: "message_stop"}
  ];
  for (const event of events) console.log(JSON.stringify({type: "stream_event", event}));
  console.log(JSON.stringify({type: "assistant", message: {id: "m_ref", role: "assistant", content: [{type: "text", text: "cannot comply"}], stop_reason: "refusal", usage}}));
  console.log(JSON.stringify({type: "result", subtype: "success", is_error: false, usage}));
}
`,
    "utf8",
  );
  const relayExe = await launchable(relayScript);
  const streamExe = await launchable(streamScript);
  const model = CLAUDE_CODE_MODELS.find((candidate) => candidate.id === "claude-opus-5-5")!;
  try {
    const relayOut = await runClaudeRequest({
      model: "claude-opus-5-5",
      cwd: root,
      frames: [{ type: "user", message: { role: "user", content: [{ type: "text", text: "analyze cipher" }] } }],
      systemPrompt: "system",
      manifest: [],
      extraBody: { tools: [] },
      upstreamUrl: `http://127.0.0.1:${port}`,
      env: { PI_CLAUDE_CODE_COMMAND: relayExe },
      timeoutMs: 5_000,
    });
    assert.equal(relayOut.message.stop_reason, "refusal");
    assert.equal(relayOut.message.stop_details?.category, "cryptanalysis");
    assert.equal(relayOut.refusal?.subtype, "model_refusal_no_fallback");
    assert.equal(relayOut.relay.blockedRequests, 1);

    const stream = streamClaudeCode(
      model,
      { messages: [{ role: "user", content: [{ type: "text", text: "analyze cipher" }], timestamp: 0 }] } as never,
      { env: { PI_CLAUDE_CODE_COMMAND: streamExe }, timeoutMs: 5_000, cacheRetention: "none" } as never,
    );
    for await (const _event of stream);
    const message = await stream.result();
    assert.equal(message.stopReason, "error");
    assert.match(message.errorMessage ?? "", /The model refused to complete the request \(category: cryptanalysis: flagged by safety classifier\)/u);
    assert.ok(message.diagnostics?.some((d) => d.type === "claude-code.refusal"));
  } finally {
    await closeClaudeProcesses();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
