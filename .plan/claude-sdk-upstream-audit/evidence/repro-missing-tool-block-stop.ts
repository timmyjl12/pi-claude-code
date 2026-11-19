import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeClaudeProcesses } from "../../../src/claude-cli.ts";
import { CLAUDE_CODE_MODELS } from "../../../src/model-catalog.ts";
import { streamClaudeCode } from "../../../src/stream.ts";
import { AnthropicCapture } from "../../../src/turn-relay.ts";
import { launchable } from "../../../tests/fake-command.ts";

const root = await mkdtemp(join(tmpdir(), "pi-claude-code-cut-tool-"));
try {
  const script = join(root, "fake-claude.mjs");
  await writeFile(script, `#!/usr/bin/env node
import readline from "node:readline";
if (process.argv.includes("auth") && process.argv.includes("status")) {
  console.log(JSON.stringify({loggedIn: true, authMethod: "claude.ai", subscriptionType: "test"}));
  process.exit(0);
}
for await (const line of readline.createInterface({input: process.stdin, crlfDelay: Infinity})) {
  const frame = JSON.parse(line);
  if (frame.type !== "user") continue;
  const usage = {input_tokens: 3, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0};
  const content = [{type: "tool_use", id: "tool_cut", name: "mcp__pi__demo", input: {}}];
  const events = [
    {type: "message_start", message: {id: "m_cut_tool", role: "assistant", content: [], usage}},
    {type: "content_block_start", index: 0, content_block: content[0]},
    {type: "message_delta", delta: {stop_reason: "tool_use"}, usage},
    {type: "message_stop"}
  ];
  for (const event of events) console.log(JSON.stringify({type: "stream_event", event}));
  console.log(JSON.stringify({type: "assistant", message: {id: "m_cut_tool", role: "assistant", content, stop_reason: "tool_use", usage}}));
  console.log(JSON.stringify({type: "result", subtype: "error_max_turns", is_error: true, usage}));
}
`, "utf8");
  const executable = await launchable(script);
  const model = CLAUDE_CODE_MODELS.find((candidate) => candidate.id === "claude-opus-5-5")!;
  const stream = streamClaudeCode(
    model,
    { systemPrompt: "system", messages: [{ role: "user", content: [{ type: "text", text: "test" }], timestamp: 0 }], tools: [{ name: "demo", description: "Demo", parameters: { type: "object" } }] } as never,
    { env: { PI_CLAUDE_CODE_COMMAND: executable }, timeoutMs: 5_000, cacheRetention: "none" } as never,
  );
  const eventTypes: string[] = [];
  for await (const event of stream) eventTypes.push(event.type);
  const message = await stream.result();

  const usage = { input_tokens: 3, output_tokens: 1 };
  const content = { type: "tool_use", id: "tool_cut", name: "mcp__pi__demo", input: {} };
  const capture = new AnthropicCapture();
  const captureEvents = [
    { type: "message_start", message: { id: "m_cut_tool", role: "assistant", content: [], usage } },
    { type: "content_block_start", index: 0, content_block: content },
    { type: "message_delta", delta: { stop_reason: "tool_use" }, usage },
    { type: "message_stop" },
  ];
  capture.feed(new TextEncoder().encode(captureEvents.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")));
  capture.finish();

  console.log(JSON.stringify({
    eventTypes,
    toolcallEndCount: eventTypes.filter((type) => type === "toolcall_end").length,
    stopReason: message.stopReason,
    relayCaptureComplete: capture.complete,
    reproducedZeroDeltaOpenToolGap: message.stopReason === "toolUse" && capture.complete && !eventTypes.includes("toolcall_end"),
  }, null, 2));
} finally {
  await closeClaudeProcesses();
  await rm(root, { recursive: true, force: true });
}
