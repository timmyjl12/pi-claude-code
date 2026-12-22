import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import * as http from "node:http";
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { isRetryableAssistantError, type AssistantMessage, type Message } from "@earendil-works/pi-ai";
import {
  cachedClaudeProcessCount,
  closeClaudeProcesses,
  commandCandidates,
  discoverClaudeModels,
  FrameHistoryDigest,
  getClaudeStatus,
  killProcessTree,
  rewriteInitialRequest,
  runClaudeRequest,
} from "../src/claude-cli.ts";
import type { NativeFrame } from "../src/native-types.ts";
import { createClaudeCodeProvider } from "../src/provider.ts";
import { prepareFrames } from "../src/transcript.ts";
import { launchable } from "./fake-command.ts";

type Block = Record<string, unknown>;
type WireMessage = { role: string; content: unknown };

const text = (value: string): Block => ({ type: "text", text: value });
const memory = "<system-reminder>[MEMORY.md contents]</system-reminder>";
const account = "<system-reminder># userEmail\nuser@example.com</system-reminder>";

/** Canonical frames for the non-system messages of a wire request without reminders. */
function framesFor(messages: WireMessage[]): NativeFrame[] {
  return messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      type: message.role as "user" | "assistant",
      message: { role: message.role as "user" | "assistant", content: structuredClone(message.content) as unknown[] },
    }));
}

function rewrite(
  wire: WireMessage[],
  frames: NativeFrame[],
  initialSystemMessages?: unknown[],
  injections?: Parameters<typeof rewriteInitialRequest>[3],
): WireMessage[] {
  const body = Buffer.from(JSON.stringify({ messages: wire }));
  return (JSON.parse(rewriteInitialRequest(body, frames, initialSystemMessages, injections).toString("utf8")) as {
    messages: WireMessage[];
  }).messages;
}

const withoutMarkers = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (key, child) => (key === "cache_control" ? undefined : child)));

test("stabilizes Claude Code's native replay reminders and cache breakpoint", () => {
  const initialSystemMessages = [
    {
      role: "system",
      content: [
        {
          type: "text",
          text: "environment reminder\ndate reminder",
          cache_control: { type: "ephemeral", ttl: "1h" },
        },
      ],
    },
  ];
  const canonical = [
    { role: "user", content: [text("inspect")] },
    { role: "assistant", content: [text("first reply")] },
    { role: "user", content: [text("follow up")] },
    { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "old result" }] },
    { role: "assistant", content: [{ type: "tool_use", id: "t2", name: "read", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", content: "current result" }] },
  ];
  const current = [
    { role: "user", content: [text("changed reminder"), text("inspect")] },
    { role: "system", content: "environment reminder" },
    { role: "assistant", content: [text("first reply")] },
    { role: "user", content: [text(account), text("follow up")] },
    { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "old result" }] },
    { role: "assistant", content: [{ type: "tool_use", id: "t2", name: "read", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", content: `current result\n${account}` }] },
    {
      role: "system",
      content: [{ type: "text", text: "date reminder", cache_control: { type: "ephemeral", ttl: "1h" } }],
    },
  ];

  const rewritten = rewrite(current, framesFor(canonical), initialSystemMessages);
  assert.equal(rewritten.length, 8);
  assert.equal(((rewritten[1]?.content as Block[])[0]?.text as string), "environment reminder\ndate reminder");
  assert.equal((rewritten[1]?.content as Block[])[0]?.cache_control, undefined);
  assert.deepEqual(
    withoutMarkers(rewritten.filter((message) => message.role !== "system")),
    withoutMarkers(canonical),
  );
  assert.deepEqual((rewritten[5]?.content as Block[]).at(-1)?.cache_control, { type: "ephemeral", ttl: "1h" });
  assert.deepEqual((rewritten.at(-1)?.content as Block[]).at(-1)?.cache_control, { type: "ephemeral", ttl: "1h" });
});

test("strips reminders when the first user message carries none (issue #27)", () => {
  const canonical = [
    { role: "user", content: [text("inspect")] },
    { role: "assistant", content: [text("first reply")] },
    { role: "user", content: [text("follow up")] },
    { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "result" }] },
  ];
  const wire = [
    { role: "user", content: [text("inspect")] },
    { role: "assistant", content: [text("first reply")] },
    { role: "user", content: [text(memory), text(account), text("follow up")] },
    { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: `result\n${memory}${account}` }] },
  ];
  // No captured system messages: stripping must not depend on them.
  assert.deepEqual(rewrite(wire, framesFor(canonical)), canonical);
  assert.deepEqual(
    withoutMarkers(
      rewrite(wire, framesFor(canonical), [{ role: "system", content: "environment reminder" }]).filter(
        (message) => message.role !== "system",
      ),
    ),
    canonical,
  );
});

test("strips reminder tails from tool results whatever their separator or subset", () => {
  const canonicalResult = { type: "tool_result", tool_use_id: "t1", content: "result" };
  const frames = framesFor([
    { role: "user", content: [text("inspect")] },
    { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read", input: {} }] },
    { role: "user", content: [canonicalResult] },
  ]);
  for (const tail of [
    `\n${memory}\n${account}`,
    `\n\n${memory}\n\n${account}`,
    `\n\n${account}`,
    `\n${account}`,
    account,
  ]) {
    const rewritten = rewrite(
      [
        { role: "user", content: [text("inspect")] },
        { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read", input: {} }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: `result${tail}` }] },
      ],
      frames,
    );
    assert.deepEqual((rewritten[2]?.content as Block[])[0]?.content, "result", JSON.stringify(tail));
  }
});

test("strips reminder blocks from text-array tool results and keeps Claude Code's images", () => {
  const image = { type: "image", source: { type: "base64", media_type: "image/png", data: "original" } };
  const resized = { type: "image", source: { type: "base64", media_type: "image/png", data: "resized" } };
  const note = text("[Image: original 4000x4000, displayed at 2000x2000. Multiply coordinates by 2.00 to map to original image.]");
  const frames = framesFor([
    { role: "user", content: [text("look"), image] },
    { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [text("result"), image] }] },
  ]);
  const rewritten = rewrite(
    [
      { role: "user", content: [text(memory), text("look"), resized, note] },
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read", input: {} }] },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "t1", content: [text("result"), image, text(`\n${account}`)] },
          text(memory),
        ],
      },
    ],
    frames,
  );
  assert.deepEqual(rewritten[0]?.content, [text("look"), resized, note]);
  assert.deepEqual(rewritten[2]?.content, [
    { type: "tool_result", tool_use_id: "t1", content: [text("result"), image] },
  ]);
});

test("aligns image-bearing error tool results flattened by Claude Code on the wire", () => {
  const messages: Message[] = [
    { role: "user", content: "run", timestamp: 0 },
    {
      role: "assistant",
      api: "claude-code",
      provider: "claude-code",
      model: "claude-opus-5-5",
      content: [{ type: "toolCall", id: "t1", name: "codemode", arguments: {} }],
      usage: {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 2,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "toolUse",
      timestamp: 1,
    },
    {
      role: "toolResult",
      toolCallId: "t1",
      toolName: "codemode",
      content: [
        { type: "text", text: "Script failed\nOutput:\n" },
        { type: "text", text: "[Image saved]" },
        { type: "image", data: "AAAA", mimeType: "image/png" },
        { type: "text", text: "Script error: ENOENT" },
      ],
      isError: true,
      timestamp: 2,
    },
  ];
  const frames = prepareFrames(messages);
  const rewritten = rewrite(
    [
      { role: "user", content: [text("run")] },
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "mcp__pi__codemode", input: {} }] },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "t1",
            is_error: true,
            content: [text(`Script failed\nOutput:\n\n\n[Image saved]\n\nScript error: ENOENT\n\n\n${account}`)],
          },
        ],
      },
    ],
    frames,
  );
  assert.deepEqual(rewritten[2]?.content, [
    {
      type: "tool_result",
      tool_use_id: "t1",
      is_error: true,
      content: "Script failed\nOutput:\n\n[Image saved]\nScript error: ENOENT",
    },
  ]);
});

test("keeps user-authored reminder-like text and ordinary output unchanged", () => {
  const canonical = [
    { role: "user", content: [text("<system-reminder>mine</system-reminder>"), text("inspect")] },
    { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read", input: {} }] },
    {
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "t1", content: `file says\n${account}`, is_error: false },
        text("<system-reminder>also mine</system-reminder>"),
      ],
    },
  ];
  const wire = structuredClone(canonical);
  (wire[2]!.content as Block[])[0]!.content = `file says\n${account}\n${memory}`;
  assert.deepEqual(rewrite(wire, framesFor(canonical)), canonical);
  assert.deepEqual(rewrite(structuredClone(canonical), framesFor(canonical)), canonical);
});

test("moves a breakpoint on a dropped reminder to the canonical tail", () => {
  const marker = { type: "ephemeral" };
  const rewritten = rewrite(
    [{ role: "user", content: [text("inspect"), { ...text(memory), cache_control: marker }] }],
    framesFor([{ role: "user", content: [text("inspect")] }]),
  );
  assert.deepEqual(rewritten[0]?.content, [{ ...text("inspect"), cache_control: marker }]);
});

test("refuses requests that do not line up with Pi's history", () => {
  const frames = framesFor([
    { role: "user", content: [text("inspect")] },
    { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "result" }] },
  ]);
  assert.throws(() => rewrite([{ role: "user", content: [text("inspect")] }], frames), /1 user messages where Pi's history has 2/);
  assert.throws(
    () =>
      rewrite(
        [
          { role: "user", content: [text("inspect")] },
          { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read", input: {} }] },
          { role: "user", content: [{ type: "tool_result", tool_use_id: "other", content: "result" }] },
        ],
        frames,
      ),
    /lost a tool_result block in user message 1/,
  );
});

test("injects native system history at assistant boundaries", () => {
  const body = {
    system: [
      { type: "text", text: "identity", cache_control: { type: "ephemeral", ttl: "1h" } },
      { type: "text", text: "prompt", cache_control: { type: "ephemeral", ttl: "1h" } },
    ],
    messages: [
      { role: "user", content: [{ type: "text", text: "first" }] },
      { role: "system", content: [{ type: "text", text: "environment" }] },
      { role: "assistant", content: [{ type: "text", text: "answer" }] },
      { role: "user", content: [{ type: "text", text: "second" }] },
      { role: "system", content: [{ type: "text", text: "token reminder" }] },
    ],
  };
  const rewritten = JSON.parse(
    rewriteInitialRequest(Buffer.from(JSON.stringify(body)), framesFor(body.messages), undefined, [
      {
        beforeAssistant: 0,
        content: [{ type: "tool_addition", tool: { type: "tool_reference", name: "mcp__pi__beta" } }],
      },
      {
        beforeAssistant: null,
        content: [{ type: "tool_removal", tool: { type: "tool_reference", name: "mcp__pi__alpha" } }],
      },
    ]).toString("utf8"),
  ) as typeof body;

  assert.deepEqual(rewritten.messages.map((message) => message.role), [
    "user",
    "system",
    "system",
    "assistant",
    "user",
    "system",
    "system",
  ]);
  assert.equal(
    ((rewritten.messages[2]?.content as Array<Record<string, unknown>>)[0] as Record<string, unknown>).type,
    "tool_addition",
  );
  assert.equal(
    ((rewritten.messages.at(-1)?.content as Array<Record<string, unknown>>)[0] as Record<string, unknown>).type,
    "tool_removal",
  );
  assert.equal((rewritten.system[0] as Record<string, unknown>).cache_control, undefined);
  assert.deepEqual((rewritten.system[1] as Record<string, unknown>).cache_control, {
    type: "ephemeral",
    ttl: "1h",
  });
  assert.deepEqual(
    (rewritten.messages.at(-1)?.content as Array<Record<string, unknown>>).at(-1)?.cache_control,
    { type: "ephemeral", ttl: "1h" },
  );
});

test("keeps one breakpoint in a pre-marked multi-block final message (issue #10)", () => {
  // Shape Claude Code sends for Fable after a tool result: a trailing system
  // message whose first block is already marked.
  const marker = { type: "ephemeral", ttl: "1h" };
  const body = {
    system: [
      { type: "text", text: "billing" },
      { type: "text", text: "identity", cache_control: marker },
      { type: "text", text: "prompt", cache_control: marker },
    ],
    tools: [{ name: "mcp__pi__bash", input_schema: { type: "object" }, cache_control: marker }],
    messages: [
      { role: "user", content: [{ type: "text", text: "run it" }] },
      { role: "system", content: "environment" },
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "mcp__pi__bash", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "hi" }] },
      {
        role: "system",
        content: [
          { type: "text", text: "date reminder", cache_control: marker },
          { type: "text", text: "parallel tool nudge" },
        ],
      },
    ],
  };
  const rewritten = JSON.parse(
    rewriteInitialRequest(
      Buffer.from(JSON.stringify(body)),
      framesFor(body.messages),
      [{ role: "system", content: [{ type: "text", text: "environment", cache_control: marker }] }],
      [],
    ).toString("utf8"),
  );
  const count = (value: unknown): number =>
    Array.isArray(value)
      ? value.reduce((sum: number, child) => sum + count(child), 0)
      : value && typeof value === "object"
        ? Object.entries(value).reduce(
            (sum: number, [key, child]) => sum + (key === "cache_control" ? 1 : count(child)),
            0,
          )
        : 0;
  assert.ok(count(rewritten) <= 4, `found ${count(rewritten)} cache_control markers`);
  const final = rewritten.messages.at(-1).content as Array<Record<string, unknown>>;
  assert.equal(final[0]?.cache_control, undefined);
  assert.deepEqual(final.at(-1)?.cache_control, marker);
});

test("drops a stale user breakpoint when injections move the tail", () => {
  const marker = { type: "ephemeral", ttl: "1h" };
  const body = {
    system: [
      { type: "text", text: "identity", cache_control: marker },
      { type: "text", text: "prompt", cache_control: marker },
    ],
    tools: [{ name: "mcp__pi__bash", input_schema: { type: "object" }, cache_control: marker }],
    messages: [
      { role: "user", content: [{ type: "text", text: "first" }] },
      { role: "system", content: [{ type: "text", text: "environment", cache_control: marker }] },
      { role: "assistant", content: [{ type: "text", text: "answer" }] },
      { role: "user", content: [{ type: "text", text: "second", cache_control: marker }] },
    ],
  };
  const rewritten = JSON.parse(
    rewriteInitialRequest(Buffer.from(JSON.stringify(body)), framesFor(body.messages), undefined, [
      {
        beforeAssistant: null,
        content: [{ type: "tool_removal", tool: { type: "tool_reference", name: "mcp__pi__alpha" } }],
      },
    ]).toString("utf8"),
  );
  const count = (value: unknown): number =>
    Array.isArray(value)
      ? value.reduce((sum: number, child) => sum + count(child), 0)
      : value && typeof value === "object"
        ? Object.entries(value).reduce(
            (sum: number, [key, child]) => sum + (key === "cache_control" ? 1 : count(child)),
            0,
          )
        : 0;
  assert.ok(count(rewritten) <= 4, `found ${count(rewritten)} cache_control markers`);
  assert.equal((rewritten.messages[3].content as Block[])[0]?.cache_control, undefined);
  assert.deepEqual((rewritten.messages.at(-1).content as Block[]).at(-1)?.cache_control, marker);
});

test("keeps previous-query and tail breakpoints after three users with a trailing injection", () => {
  const marker = { type: "ephemeral", ttl: "1h" };
  const input = { cache_control: "model argument" };
  const body = {
    system: [{ type: "text", text: "prompt", cache_control: marker }],
    tools: [
      {
        name: "mcp__pi__bash",
        input_schema: { type: "object", properties: { cache_control: { type: "string" } } },
        cache_control: marker,
      },
    ],
    messages: [
      { role: "user", content: [{ type: "text", text: "first" }] },
      { role: "system", content: [{ type: "text", text: "environment", cache_control: marker }] },
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "mcp__pi__bash", input }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "hi" }] },
      { role: "assistant", content: [{ type: "text", text: "answer" }] },
      { role: "user", content: "third" },
    ],
  };
  const rewritten = JSON.parse(
    rewriteInitialRequest(
      Buffer.from(JSON.stringify(body)),
      framesFor([...body.messages.slice(0, -1), { role: "user", content: [text("third")] }]),
      undefined,
      [
        {
          beforeAssistant: null,
          content: [{ type: "tool_removal", tool: { type: "tool_reference", name: "mcp__pi__alpha" } }],
        },
      ],
    ).toString("utf8"),
  );
  const markers = (JSON.stringify(rewritten).match(/"cache_control":\{"type":"ephemeral"/g) ?? []).length;
  assert.equal(markers, 4);
  assert.equal((rewritten.messages[1].content as Block[])[0]?.cache_control, undefined);
  assert.deepEqual((rewritten.messages[2].content as Block[])[0]?.input, input);
  assert.deepEqual((rewritten.messages[3].content as Block[]).at(-1)?.cache_control, marker);
  assert.equal((rewritten.messages[5].content as Block[]).at(-1)?.cache_control, undefined);
  assert.deepEqual((rewritten.messages.at(-1).content as Block[]).at(-1)?.cache_control, marker);
});

const userFrame = (text: string) => ({
  type: "user" as const,
  message: { role: "user" as const, content: [{ type: "text", text }] },
});

for (const key of [
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "ANTHROPIC_FOUNDRY_API_KEY",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
]) {
  test(`rejects ${key} for model discovery and requests`, async () => {
    const env = { [key]: "1", ANTHROPIC_API_KEY: "pi-test-dummy" };
    const error = new RegExp(`refuses conflicting auth/backend overrides:.*${key}`);
    await assert.rejects(discoverClaudeModels(env), error);
    await assert.rejects(
      runClaudeRequest({
        model: "sonnet",
        frames: [],
        systemPrompt: "",
        manifest: [],
        extraBody: {},
        env,
      }),
      error,
    );
  });
}

test("runs a request through a stream-json Claude executable with an inherited API key", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-claude-code-test-"));
  const workingRoot = await realpath(root);
  const script = join(root, "fake-claude.mjs");
  await writeFile(
    script,
    `#!/usr/bin/env node
import readline from "node:readline";
import {appendFileSync, readFileSync} from "node:fs";
if ("ANTHROPIC_API_KEY" in process.env) throw new Error("API key leaked to Claude child");
// Checked before the status branch: status probes share Pi's terminal too.
if (process.env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE !== "1") throw new Error("Claude child may overwrite the terminal title");
if (process.argv.includes("auth") && process.argv.includes("status")) {
  console.log(JSON.stringify({loggedIn: true, authMethod: "claude.ai", subscriptionType: "test"}));
  process.exit(0);
}
if (process.argv.includes("--system-prompt-file")) {
  for (const name of ["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "DISABLE_TELEMETRY", "DISABLE_ERROR_REPORTING"]) {
    if (process.env[name] !== "1") throw new Error(\`worker privacy flag missing: \${name}\`);
  }
}
if (process.cwd() !== process.env.EXPECTED_CWD) throw new Error(\`wrong cwd: \${process.cwd()}\`);
if (process.env.CLAUDE_CODE_ENTRYPOINT !== "pi-agent") throw new Error(\`wrong entrypoint: \${process.env.CLAUDE_CODE_ENTRYPOINT}\`);
if (process.env.CLAUDE_CODE_DISABLE_FILE_MENTIONS !== "1") throw new Error("file mentions enabled");
if (process.env.PROCESS_LOG) appendFileSync(process.env.PROCESS_LOG, \`\${process.pid}\\n\`);
const systemIndex = process.argv.indexOf("--system-prompt-file");
if (systemIndex >= 0 && readFileSync(process.argv[systemIndex + 1], "utf8") !== process.env.EXPECTED_SYSTEM_PROMPT) {
  throw new Error("wrong system prompt");
}
const input = readline.createInterface({input: process.stdin, crlfDelay: Infinity});
let queryCount = 0;
// Real Claude Code echoes a frame's uuid on that frame's result.
const echoUuid = frame => frame.uuid ? {user_message_uuids: [frame.uuid]} : {};
const strayResult = {type: "result", subtype: "error_during_execution", is_error: true, num_turns: 0};
for await (const line of input) {
  const frame = JSON.parse(line);
  if (frame.type === "control_request" && frame.request?.subtype === "initialize") {
    console.log(JSON.stringify({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: frame.request_id,
        response: {
          models: [
            {value: "default", resolvedModel: "claude-opus-5-5[1m]", displayName: "Default", description: "Opus with 1M context"},
            {value: "sonnet", resolvedModel: "claude-sonnet-5", displayName: "Sonnet", description: "Efficient", supportsAdaptiveThinking: true}
          ]
        }
      }
    }));
    continue;
  }
  if (frame.shouldQuery === false) {
    console.log(JSON.stringify({type: "result", num_turns: 0, ...echoUuid(frame)}));
    continue;
  }
  if (frame.type !== "user") continue;
  queryCount += 1;
  const requestedTool = frame.message?.content?.some?.(block => block.type === "text" && block.text === "call-tool");
  const text = queryCount === 1 ? "ok" : \`ok\${queryCount}\`;
  const id = queryCount === 1 ? "m_fake" : \`m_fake_\${queryCount}\`;
  const usage = {input_tokens: 3, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0};
  if (requestedTool) {
    const content = [{type: "tool_use", id: "tool_fake", name: "mcp__pi__echo", input: {value: "test"}}];
    console.log(JSON.stringify({type: "stream_event", event: {type: "message_stop"}}));
    console.log(JSON.stringify({type: "assistant", message: {id, role: "assistant", content, stop_reason: "tool_use", usage}}));
    console.log(JSON.stringify({type: "result", subtype: "error_max_turns", is_error: true, usage, ...echoUuid(frame)}));
    continue;
  }
  if (process.env.NATIVE_ERROR) {
    const content = [{type: "text", text: "Usage limit"}];
    console.log(JSON.stringify({type: "assistant", error: "rate_limit", message: {id, role: "assistant", content, usage}}));
    console.log(JSON.stringify({type: "result", subtype: "success", is_error: true, usage, ...echoUuid(frame)}));
    continue;
  }
  const events = [
    {type: "message_start", message: {id, role: "assistant", content: [], usage}},
    {type: "content_block_start", index: 0, content_block: {type: "text", text: ""}},
    {type: "content_block_delta", index: 0, delta: {type: "text_delta", text}},
    {type: "content_block_stop", index: 0},
    {type: "message_delta", delta: {stop_reason: "end_turn"}, usage},
    {type: "message_stop"}
  ];
  for (const event of events) console.log(JSON.stringify({type: "stream_event", event}));
  console.log(JSON.stringify({type: "assistant", message: {id, role: "assistant", content: [{type: "text", text}], stop_reason: "end_turn", usage}}));
  console.log(JSON.stringify({type: "result", subtype: "success", is_error: false, usage, ...echoUuid(frame)}));
  // A result no turn waits for stays buffered until the next turn reads it.
  if (process.env.STALE_RESULT === "foreign") console.log(JSON.stringify({...strayResult, user_message_uuids: ["other"]}));
  if (process.env.STALE_RESULT === "bare") console.log(JSON.stringify(strayResult));
}
`,
    "utf8",
  );
  // Windows cannot execute a shebang script directly; go through a .cmd shim,
  // which also exercises the extension's cmd.exe launch path.
  const executable = process.platform === "win32" ? join(root, "fake-claude.cmd") : script;
  if (executable !== script) {
    await writeFile(executable, `@ECHO off\r\n"${process.execPath}" "${script}" %*\r\n`, "utf8");
  }
  await chmod(executable, 0o755);

  const events: string[] = [];
  const originalApiKey = process.env.ANTHROPIC_API_KEY;
  try {
    process.env.ANTHROPIC_API_KEY = "pi-test-dummy";
    const provider = createClaudeCodeProvider();
    const authCheck = await provider.auth.apiKey?.check?.({
      ctx: {
        env: async (name) => (name === "PI_CLAUDE_CODE_COMMAND" ? executable : undefined),
        fileExists: async () => false,
      },
      signal: new AbortController().signal,
    });
    assert.equal(authCheck?.type, "oauth");
    assert.equal(provider.auth.oauth?.isSubscription, true);
    await assert.rejects(
      provider.auth.oauth!.login({
        signal: new AbortController().signal,
        prompt: async () => "",
        notify: () => {},
      }),
      /claude auth login/,
    );

    const explicitEnv = Object.freeze({
      PATH: process.env.PATH,
      PI_CLAUDE_CODE_COMMAND: executable,
      EXPECTED_CWD: process.cwd(),
      ANTHROPIC_API_KEY: "pi-test-explicit-dummy",
    });
    assert.equal((await getClaudeStatus(explicitEnv)).subscription, true);
    for (const env of [
      { PI_CLAUDE_CODE_COMMAND: executable, EXPECTED_CWD: process.cwd() },
      explicitEnv,
    ]) {
      const discovered = await discoverClaudeModels(env, undefined, 5_000);
      assert.deepEqual(discovered.map((model) => model.value), ["default", "sonnet"]);
    }

    const result = await runClaudeRequest({
      model: "sonnet",
      cwd: workingRoot,
      frames: [
        { type: "user", message: { role: "user", content: [{ type: "text", text: "old" }] }, shouldQuery: false },
        { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "old reply" }] } },
        { type: "user", message: { role: "user", content: [{ type: "text", text: "new" }] } },
      ],
      systemPrompt: "system",
      manifest: [],
      extraBody: { tools: [] },
      env: {
        PI_CLAUDE_CODE_COMMAND: executable,
        EXPECTED_CWD: workingRoot,
        EXPECTED_SYSTEM_PROMPT: "system",
      },
      timeoutMs: 60_000,
      onEvent: (event) => events.push(event.type),
    });
    assert.equal(result.message.id, "m_fake");
    assert.equal(result.message.stop_reason, "end_turn");
    assert.equal(result.usage.input_tokens, 3);
    assert.equal(result.relay.upstreamRequests, 0);
    assert.equal(events.at(-1), "message_stop");

    const processLog = join(root, "processes.log");
    const common = {
      model: "sonnet",
      cwd: workingRoot,
      systemPrompt: "system",
      manifest: [],
      extraBody: { tools: [] },
      env: {
        PI_CLAUDE_CODE_COMMAND: executable,
        EXPECTED_CWD: workingRoot,
        EXPECTED_SYSTEM_PROMPT: "system",
        PROCESS_LOG: processLog,
        ANTHROPIC_API_KEY: explicitEnv.ANTHROPIC_API_KEY,
      },
      timeoutMs: 60_000,
    };
    const first = await runClaudeRequest({
      ...common,
      sessionId: "stable-session",
      frames: [{ type: "user", message: { role: "user", content: [{ type: "text", text: "one" }] } }],
    });
    const second = await runClaudeRequest({
      ...common,
      sessionId: "stable-session",
      frames: [
        {
          type: "user",
          message: { role: "user", content: [{ type: "text", text: "one" }] },
          shouldQuery: false,
        },
        { type: "assistant", message: { role: "assistant", content: first.message.content } },
        { type: "user", message: { role: "user", content: [{ type: "text", text: "two" }] } },
      ],
    });
    assert.equal(second.message.id, "m_fake_2");
    assert.equal((await readFile(processLog, "utf8")).trim().split("\n").length, 1);
    assert.equal(cachedClaudeProcessCount(), 1);

    // A branch mismatch replaces the warm process instead of risking stale
    // hidden Claude state.
    const branched = await runClaudeRequest({
      ...common,
      sessionId: "stable-session",
      frames: [{ type: "user", message: { role: "user", content: [{ type: "text", text: "branch" }] } }],
    });
    assert.equal(branched.message.id, "m_fake");
    assert.equal((await readFile(processLog, "utf8")).trim().split("\n").length, 2);

    // Retained workers are deliberately bounded. Creating two more sessions
    // evicts the least-recently-used idle worker and leaves only two alive.
    for (const sessionId of ["second-session", "third-session"]) {
      await runClaudeRequest({
        ...common,
        sessionId,
        frames: [{ type: "user", message: { role: "user", content: [{ type: "text", text: sessionId }] } }],
      });
    }
    assert.equal(cachedClaudeProcessCount(), 2);
    assert.equal((await readFile(processLog, "utf8")).trim().split("\n").length, 4);

    // A tool call makes Claude's hidden history diverge because its inert MCP
    // server has already returned a denial. Never retain that process; replay
    // the real Pi tool result in a fresh process on the next request.
    const toolCommon = {
      ...common,
      manifest: [
        {
          name: "echo",
          description: "Echo a value",
          inputSchema: { type: "object", properties: { value: { type: "string" } } },
        },
      ],
      extraBody: {
        tools: [
          {
            name: "mcp__pi__echo",
            description: "Echo a value",
            input_schema: { type: "object", properties: { value: { type: "string" } } },
          },
        ],
      },
    };
    const toolCall = await runClaudeRequest({
      ...toolCommon,
      sessionId: "tool-session",
      frames: [{ type: "user", message: { role: "user", content: [{ type: "text", text: "call-tool" }] } }],
    });
    assert.equal(toolCall.message.stop_reason, "tool_use");
    assert.equal(cachedClaudeProcessCount(), 1);
    const afterTool = await runClaudeRequest({
      ...toolCommon,
      sessionId: "tool-session",
      frames: [
        {
          type: "user",
          message: { role: "user", content: [{ type: "text", text: "call-tool" }] },
          shouldQuery: false,
        },
        { type: "assistant", message: { role: "assistant", content: toolCall.message.content } },
        {
          type: "user",
          message: {
            role: "user",
            content: [{ type: "tool_result", tool_use_id: "tool_fake", content: "echoed" }],
          },
        },
      ],
    });
    assert.equal(afterTool.message.id, "m_fake");
    assert.equal((await readFile(processLog, "utf8")).trim().split("\n").length, 6);
    assert.equal(explicitEnv.ANTHROPIC_API_KEY === "pi-test-explicit-dummy", true);
    assert.equal(common.env.ANTHROPIC_API_KEY === "pi-test-explicit-dummy", true);
    assert.equal(process.env.ANTHROPIC_API_KEY === "pi-test-dummy", true);

    // A late result for another user message must not end the next warm turn.
    const warmTurns = async (sessionId: string, extra: Record<string, string>) => {
      const warm = { ...common, env: { ...common.env, ...extra }, sessionId };
      const one = await runClaudeRequest({ ...warm, frames: [userFrame("one")] });
      return runClaudeRequest({
        ...warm,
        frames: [
          { ...userFrame("one"), shouldQuery: false },
          { type: "assistant", message: { role: "assistant", content: one.message.content } },
          userFrame("two"),
        ],
      });
    };
    const foreign = await warmTurns("foreign-session", { STALE_RESULT: "foreign" });
    assert.equal(foreign.message.id, "m_fake_2");
    assert.equal((await readFile(processLog, "utf8")).trim().split("\n").length, 7);

    // A stray result without a uuid fails the warm turn before any output, so
    // it is replayed once on a fresh process.
    const bare = await warmTurns("bare-session", { STALE_RESULT: "bare" });
    assert.equal(bare.message.id, "m_fake");
    assert.equal((await readFile(processLog, "utf8")).trim().split("\n").length, 9);

    // A native error assistant reports its text, not an incomplete response.
    await assert.rejects(
      runClaudeRequest({ ...common, env: { ...common.env, NATIVE_ERROR: "1" }, frames: [userFrame("one")] }),
      /Claude Code API error: Usage limit/,
    );
  } finally {
    if (originalApiKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = originalApiKey;
    await closeClaudeProcesses();
    await rm(root, { recursive: true, force: true });
  }
});

/**
 * Run one turn through a fake Claude Code that, like the real one, reads the
 * relayed response and retries once natively. `upstream` answers the relayed
 * request; without it the relay points at a closed port.
 */
async function failingUpstreamTurn(
  upstream?: (request: http.IncomingMessage, response: http.ServerResponse) => void,
): Promise<{ message: string; retryable: boolean }> {
  let server: http.Server | undefined;
  let port: number;
  if (upstream) {
    server = http.createServer(upstream);
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("missing address");
    port = address.port;
  } else {
    // Reserve a port, then close it so connecting is refused.
    const probe = http.createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    port = (probe.address() as { port: number }).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
  }

  const root = await realpath(await mkdtemp(join(tmpdir(), "pi-claude-code-upstream-")));
  const script = join(root, "fake-claude.mjs");
  await writeFile(
    script,
    `#!/usr/bin/env node
import readline from "node:readline";
if (process.argv.includes("auth") && process.argv.includes("status")) {
  console.log(JSON.stringify({loggedIn: true, authMethod: "claude.ai", subscriptionType: "max"}));
  process.exit(0);
}
const input = readline.createInterface({input: process.stdin, crlfDelay: Infinity});
for await (const line of input) {
  const frame = JSON.parse(line);
  if (frame.type !== "user") continue;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(\`\${process.env.ANTHROPIC_BASE_URL}/v1/messages\`, {
        method: "POST",
        body: JSON.stringify({messages: [frame.message]}),
      });
      await response.text();
    } catch {}
  }
  console.log(JSON.stringify({type: "result", subtype: "error_during_execution", is_error: true}));
}
`,
    "utf8",
  );
  const executable = await launchable(script);

  try {
    const error = await runClaudeRequest({
      model: "sonnet",
      cwd: root,
      frames: [{ type: "user", message: { role: "user", content: [{ type: "text", text: "hi" }] } }],
      systemPrompt: "system",
      manifest: [],
      extraBody: { tools: [] },
      env: { PI_CLAUDE_CODE_COMMAND: executable },
      upstreamUrl: `http://127.0.0.1:${port}`,
      timeoutMs: 60_000,
    }).then(
      () => assert.fail("expected the upstream failure to fail the turn"),
      (error: Error) => error,
    );
    const failed = { role: "assistant", stopReason: "error", errorMessage: error.message } as AssistantMessage;
    return { message: error.message, retryable: isRetryableAssistantError(failed) };
  } finally {
    closeClaudeProcesses();
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  }
}

test("reports a dropped upstream stream as a retryable error", async () => {
  // Anthropic answers 200, starts streaming, then the connection drops.
  const { message, retryable } = await failingUpstreamTurn(async (request, response) => {
    for await (const _chunk of request);
    response.writeHead(200, { "content-type": "text/event-stream" });
    const usage = { input_tokens: 2, output_tokens: 0 };
    response.write(
      `event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { id: "m1", role: "assistant", content: [], usage } })}\n\n`,
    );
    setTimeout(() => response.socket?.destroy(), 20);
  });
  assert.match(message, /status 200, capture incomplete/);
  assert.match(message, /native retries denied 1/);
  assert.equal(retryable, true);
});

test("reports an incomplete tool call without claiming message_stop was missing", async () => {
  const { message, retryable } = await failingUpstreamTurn(async (request, response) => {
    for await (const _chunk of request);
    response.writeHead(200, { "content-type": "text/event-stream" });
    const usage = { input_tokens: 2, output_tokens: 1 };
    const events = [
      { type: "message_start", message: { id: "m1", role: "assistant", content: [], usage } },
      { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "tool1", name: "demo", input: {} } },
      { type: "message_delta", delta: { stop_reason: "tool_use" }, usage },
      { type: "message_stop" },
    ];
    response.end(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""));
  });
  assert.match(message, /incomplete tool call/);
  assert.doesNotMatch(message, /ended before message_stop/);
  assert.equal(retryable, true);
});

test("reports an upstream connection lost before a response as a retryable error", async () => {
  // The connection drops before Anthropic sends a status.
  const hangUp = await failingUpstreamTurn(async (request) => {
    for await (const _chunk of request);
    request.socket.destroy();
  });
  assert.match(hangUp.message, /connection lost before a response \(status unknown/);
  assert.match(hangUp.message, /relay failure Error: socket hang up/);
  assert.equal(hangUp.retryable, true);

  // The connection is refused outright; the reason lives in the error code.
  const refused = await failingUpstreamTurn();
  assert.match(refused.message, /connection lost before a response \(status unknown/);
  assert.match(refused.message, /ECONNREFUSED/);
  assert.equal(refused.retryable, true);
});

test("reports upstream 5xx as retryable and keeps 4xx non-retryable", async () => {
  // 529 (overloaded) is not in Pi's status list and may come without a body.
  const overloaded = await failingUpstreamTurn(async (request, response) => {
    for await (const _chunk of request);
    response.writeHead(529).end();
  });
  assert.match(overloaded.message, /upstream server error \(status 529/);
  assert.equal(overloaded.retryable, true);

  const invalid = await failingUpstreamTurn(async (request, response) => {
    for await (const _chunk of request);
    response
      .writeHead(400, { "content-type": "application/json" })
      .end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "bad request" } }));
  });
  assert.match(invalid.message, /Incomplete Claude Code upstream response \(status 400.*upstream said: bad request/);
  assert.equal(invalid.retryable, false);
});

test("killProcessTree awaits teardown of a spawned child process", async () => {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    detached: process.platform !== "win32",
  });
  const exited = new Promise<void>((resolve) => child.once("close", () => resolve()));
  await killProcessTree(child);
  await exited;
  assert.ok(child.exitCode !== null || child.signalCode !== null);
});

test("rewriteInitialRequest accepts a string first user message (issue #31)", () => {
  const frames: NativeFrame[] = [
    { type: "user", message: { role: "user", content: [text("/tmp/photo.png what is this?")] } },
  ];
  const rewritten = rewrite([{ role: "user", content: "/tmp/photo.png what is this?" }], frames);
  assert.deepEqual(rewritten[0]?.content, [text("/tmp/photo.png what is this?")]);
});

test("rewriteInitialRequest keeps Pi's own image scale note without losing trailing text (issue #71)", () => {
  const img = { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAAA" } };
  const scaleNote = text("[Image: original 2400x1784, displayed at 2000x1487. Multiply coordinates by 1.20 to map to original image.]");
  const canonicalToolContent = [text("before"), img, scaleNote, text("after")];
  const frames: NativeFrame[] = [
    {
      type: "user",
      message: {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "t1", content: canonicalToolContent, is_error: false }],
      },
    },
  ];
  const rewritten = rewrite(
    [
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "t1",
            content: [text("before"), img, scaleNote, text("after"), text(memory)],
            is_error: false,
          },
        ],
      },
    ],
    frames,
  );
  assert.deepEqual(((rewritten[0]?.content as Block[])[0] as { content: unknown }).content, canonicalToolContent);
});

test("rewriteInitialRequest skips empty canonical text and handles media-limit image eviction", () => {
  const img1 = { type: "image", source: { type: "base64", media_type: "image/png", data: "OLD" } };
  const img2 = { type: "image", source: { type: "base64", media_type: "image/png", data: "NEW" } };
  const removedNote = text("[media removed: request limit. You have already seen this.]");
  const frames: NativeFrame[] = [
    {
      type: "user",
      message: {
        role: "user",
        content: [
          text(""),
          img1,
          img2,
          {
            type: "tool_result",
            tool_use_id: "t1",
            content: [text("shot"), img1, img2],
            is_error: false,
          },
        ],
      },
    },
  ];
  const rewritten = rewrite(
    [
      {
        role: "user",
        content: [
          img2,
          text(memory),
          {
            type: "tool_result",
            tool_use_id: "t1",
            content: [text("shot"), removedNote, img2],
            is_error: false,
          },
        ],
      },
    ],
    frames,
  );
  const content = rewritten[0]?.content as Block[];
  assert.deepEqual(content[0], img2);
  assert.deepEqual((content[1] as { content: unknown }).content, [text("shot"), removedNote, img2]);

  // Evicted leading image before surviving text must not consume a later image's eviction note.
  const interleaved = rewrite(
    [{ role: "user", content: [text("middle"), removedNote] }],
    [{ type: "user", message: { role: "user", content: [img1, text("middle"), img2] } }],
  );
  assert.deepEqual(interleaved[0]?.content, [text("middle"), removedNote]);
});

test("rewriteInitialRequest strips output_config on fallback replay and stabilizes repeated/midnight date reminders", () => {
  const marker = { type: "ephemeral", ttl: "1h" };
  const initialSystems = [
    {
      role: "system",
      content: [text("Environment\nToday's date is 2026-12-19.")],
      output_config: { effort: "medium" },
    },
  ];
  const messages: WireMessage[] = [
    { role: "user", content: [text("u1")] },
    { role: "system", content: [text("Environment\nToday's date is 2026-12-19.")] },
    { role: "assistant", content: [text("a1")] },
    { role: "system", content: [text("Today's date is 2026-12-19.")] },
    { role: "user", content: [text("u2")] },
    { role: "system", content: [text("Today's date is 2026-12-20.")] },
    { role: "assistant", content: [text("a2")] },
    { role: "user", content: [text("u3")] },
  ];
  const frames = framesFor(messages);
  const body = Buffer.from(JSON.stringify({ system: [{ type: "text", text: "sys", cache_control: marker }], messages }));

  // Fallback replay (no nativeSystemInjections): strips output_config, drops repeated date, moves new date to end uncached.
  const fallback = JSON.parse(rewriteInitialRequest(body, frames, initialSystems).toString("utf8")) as {
    messages: Array<WireMessage & { output_config?: unknown }>;
  };
  assert.equal(fallback.messages[1]?.output_config, undefined);
  assert.equal(fallback.messages.filter((m) => m.role === "system").length, 2);
  assert.deepEqual(fallback.messages.at(-1), { role: "system", content: "Today's date is 2026-12-20." });
  // Final breakpoint sits on u3 (before the trailing date reminder), not on the date reminder.
  assert.deepEqual(((fallback.messages.at(-2)?.content as Block[]).at(-1) as Block).cache_control, marker);

  // Native replay keeps output_config and places trailing Pi injection before the trailing midnight date reminder.
  const native = JSON.parse(
    rewriteInitialRequest(body, frames, initialSystems, [
      { beforeAssistant: null, content: [{ type: "text", text: "pi update" }] },
    ]).toString("utf8"),
  ) as { messages: Array<WireMessage & { output_config?: unknown }> };
  assert.deepEqual(native.messages[1]?.output_config, { effort: "medium" });
  assert.deepEqual(native.messages.at(-1), { role: "system", content: "Today's date is 2026-12-20." });
  assert.equal(native.messages.at(-2)?.role, "system");
  assert.deepEqual(((native.messages.at(-2)?.content as Block[]).at(-1) as Block).cache_control, marker);

  // A Pi-authored system injection that happens to look like a date reminder stays distinct from CLI reminders and keeps its breakpoint.
  const noCliDateBody = Buffer.from(
    JSON.stringify({
      system: [{ type: "text", text: "sys", cache_control: marker }],
      messages: [
        { role: "user", content: [text("u1")] },
        { role: "system", content: [text("Environment")] },
        { role: "assistant", content: [text("a1")] },
        { role: "user", content: [text("u2")] },
      ],
    }),
  );
  const piDateFrames = framesFor([
    { role: "user", content: [text("u1")] },
    { role: "assistant", content: [text("a1")] },
    { role: "user", content: [text("u2")] },
  ]);
  const piDateRewritten = JSON.parse(
    rewriteInitialRequest(noCliDateBody, piDateFrames, undefined, [
      { beforeAssistant: null, content: [{ type: "text", text: "Today's date is 2026-12-20." }] },
    ]).toString("utf8"),
  ) as { messages: WireMessage[] };
  assert.equal(piDateRewritten.messages.at(-1)?.role, "system");
  assert.deepEqual(((piDateRewritten.messages.at(-1)?.content as Block[]).at(-1) as Block).cache_control, marker);
});

test("FrameHistoryDigest ignores replay-only assistant model tag for warm continuation", () => {
  const digest = new FrameHistoryDigest();
  const withModel: NativeFrame[] = [
    { type: "user", message: { role: "user", content: [text("one")] }, shouldQuery: false },
    { type: "assistant", message: { role: "assistant", content: [text("reply")], model: "claude-opus-5-5" } },
  ];
  const withoutModel: NativeFrame[] = [
    { type: "user", message: { role: "user", content: [text("one")] }, shouldQuery: false },
    { type: "assistant", message: { role: "assistant", content: [text("reply")] } },
  ];
  assert.equal(digest.hash(withModel), digest.hash(withoutModel));
});

test("reports HTTP 200 SSE api_error/overloaded_error as retryable and includes rate-limit retry after hint", async () => {
  const sseServerError = await failingUpstreamTurn(async (request, response) => {
    for await (const _chunk of request);
    response.writeHead(200, { "content-type": "text/event-stream" });
    const usage = { input_tokens: 2, output_tokens: 0 };
    response.end(
      [
        { type: "message_start", message: { id: "m_err", role: "assistant", content: [], usage } },
        { type: "error", error: { type: "api_error", message: "Unable to complete right now" } },
      ]
        .map((event) => `data: ${JSON.stringify(event)}\n\n`)
        .join(""),
    );
  });
  assert.match(sseServerError.message, /upstream server error \(status 200.*api_error/);
  assert.equal(sseServerError.retryable, true);

  // Rate-limit rejection with future resetsAt appends retry after <seconds>s.
  const root = await realpath(await mkdtemp(join(tmpdir(), "pi-claude-code-rl-")));
  const script = join(root, "fake-claude.mjs");
  const upstream = http.createServer(async (request, response) => {
    for await (const _chunk of request);
    response
      .writeHead(429, { "content-type": "application/json" })
      .end(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "Plan limit exceeded" } }));
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", () => resolve()));
  const { port } = upstream.address() as { port: number };
  const futureReset = Math.floor(Date.now() / 1000) + 120;
  await writeFile(
    script,
    `#!/usr/bin/env node
import readline from "node:readline";
if (process.argv.includes("auth") && process.argv.includes("status")) {
  console.log(JSON.stringify({loggedIn: true, authMethod: "claude.ai", subscriptionType: "max"}));
  process.exit(0);
}
for await (const line of readline.createInterface({input: process.stdin, crlfDelay: Infinity})) {
  const frame = JSON.parse(line);
  if (frame.type !== "user") continue;
  const r = await fetch(process.env.ANTHROPIC_BASE_URL + "/v1/messages", {
    method: "POST",
    headers: {"content-type": "application/json"},
    body: JSON.stringify({model: "sonnet", messages: [frame.message]}),
  });
  await r.text();
  console.log(JSON.stringify({type: "rate_limit_event", rate_limit_info: {status: "rejected", rateLimitType: "five_hour", resetsAt: ${futureReset}}}));
  console.log(JSON.stringify({type: "result", subtype: "error_during_execution", is_error: true}));
}
`,
    "utf8",
  );
  const executable = await launchable(script);
  try {
    await assert.rejects(
      runClaudeRequest({
        model: "sonnet",
        cwd: root,
        frames: [{ type: "user", message: { role: "user", content: [text("hi")] } }],
        systemPrompt: "system",
        manifest: [],
        extraBody: { tools: [] },
        upstreamUrl: `http://127.0.0.1:${port}`,
        env: { PI_CLAUDE_CODE_COMMAND: executable },
        timeoutMs: 60_000,
      }),
      /status 429.*retry after \d+s/u,
    );
  } finally {
    await closeClaudeProcesses();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test("commandCandidates deduplicates repeated PATH/PATHEXT entries and getClaudeStatus validates boolean loggedIn and timeouts", async () => {
  const sep = process.platform === "win32" ? ";" : ":";
  const dirA = process.platform === "win32" ? "C:\\Tools\\Bin" : "/tools/bin";
  const dirDup = process.platform === "win32" ? "c:\\tools\\bin" : "/tools/bin";
  const candidates = commandCandidates("claude", {
    PATH: [dirA, dirDup, "relative-bin"].join(sep),
    PATHEXT: ".CMD;.cmd;.EXE",
  });
  assert.ok(candidates.every((candidate) => candidate.startsWith("/") || /^[A-Za-z]:\\/u.test(candidate)));
  if (process.platform === "win32") {
    assert.equal(candidates.length, 4);
  } else {
    assert.equal(candidates.length, 2);
  }

  const root = await realpath(await mkdtemp(join(tmpdir(), "pi-claude-code-status-")));
  const badPayloadScript = join(root, "bad-status.mjs");
  await writeFile(
    badPayloadScript,
    `#!/usr/bin/env node\nconsole.log(JSON.stringify({ loggedIn: "yes", secretEmail: "private@example.com" }));\n`,
    "utf8",
  );
  const badCmd = await launchable(badPayloadScript);

  const slowScript = join(root, "slow-status.mjs");
  await writeFile(slowScript, `#!/usr/bin/env node\nsetInterval(() => {}, 1000);\n`, "utf8");
  const slowCmd = await launchable(slowScript);

  try {
    const bad = await getClaudeStatus({ PI_CLAUDE_CODE_COMMAND: badCmd });
    assert.equal(bad.loggedIn, false);
    assert.equal(bad.diagnostic, true);
    assert.match(bad.detail ?? "", /missing boolean loggedIn/u);
    assert.doesNotMatch(bad.detail ?? "", /private@example\.com/u);

    const timedOut = await getClaudeStatus({ PI_CLAUDE_CODE_COMMAND: slowCmd }, undefined, 150);
    assert.equal(timedOut.loggedIn, false);
    assert.equal(timedOut.diagnostic, true);
    assert.match(timedOut.detail ?? "", /timed out after 150ms/u);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
