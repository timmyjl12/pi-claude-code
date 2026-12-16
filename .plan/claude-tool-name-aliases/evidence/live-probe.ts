// Live probe: does real Claude Code accept a 55-char pass-through name and an aliased long name,
// and do tool calls map back to the Pi names? Run: node --import jiti/register <this file>
import { appendFileSync } from "node:fs";
import { closeClaudeProcesses } from "../../../src/claude-cli.ts";
import { CLAUDE_CODE_MODELS } from "../../../src/model-catalog.ts";
import { streamClaudeCode } from "../../../src/stream.ts";
import { nativeToolName } from "../../../src/transcript.ts";

// Non-repetitive so the model cannot miscount a run of identical characters.
const passThrough = "probe_alpha_bravo_charlie_delta_echo_foxtrot_golf_hotel_india".slice(0, 55);
const aliased = "mcp__radius__billing_membershipPaymentMethodSessions_create";
const model =
  CLAUDE_CODE_MODELS.find((candidate) => candidate.id.includes("haiku")) ??
  CLAUDE_CODE_MODELS.find((candidate) => candidate.id === "claude-opus-5-5")!;

async function probe(name: string): Promise<void> {
  const message = await streamClaudeCode(
    model,
    {
      messages: [
        {
          role: "system",
          content: "You are a test harness. Call the single available tool exactly once with no arguments.",
          toolsAdded: [{ name, description: "Probe tool. Call it.", parameters: { type: "object", properties: {} } }],
          timestamp: 0,
        },
        { role: "user", content: [{ type: "text", text: "Call the tool now." }], timestamp: 1 },
      ],
    } as never,
    { timeoutMs: 120_000, cacheRetention: "none" } as never,
  ).result();
  appendFileSync(process.env.PROBE_OUT!, `RAW ${JSON.stringify({ stop: message.stopReason, err: message.errorMessage, content: message.content })}\n`);
  const calls = message.content.filter((block) => block.type === "toolCall").map((block) => block.name);
  appendFileSync(process.env.PROBE_OUT!, JSON.stringify({
      model: model.id,
      piName: name,
      piLength: name.length,
      nativeName: nativeToolName(name),
      nativeLength: nativeToolName(name).length,
      stopReason: message.stopReason,
      error: message.errorMessage,
      calls,
      mappedBack: calls.includes(name),
    }) + "\n");
}

void (async () => {
  const keepAlive = setInterval(() => undefined, 1_000);
  let code = 0;
  try {
    await probe(passThrough);
    await probe(aliased);
  } catch (error) {
    appendFileSync(process.env.PROBE_OUT!, `ERROR ${String((error as Error)?.stack ?? error)}\n`);
    code = 1;
  } finally {
    await closeClaudeProcesses();
    clearInterval(keepAlive);
    process.exit(code);
  }
})();
