import { closeClaudeProcesses, discoverClaudeModels, getClaudeStatus } from "../../../src/claude-cli.ts";
import { modelFromDiscovery, nativeModel } from "../../../src/model-catalog.ts";
import { streamClaudeCode } from "../../../src/stream.ts";

async function main() {
  const keepAlive = setInterval(() => undefined, 1_000);
  try {
    const status = await getClaudeStatus();
    console.log("=== STATUS ===");
    console.log(
      JSON.stringify({
        available: status.available,
        loggedIn: status.loggedIn,
        subscription: status.subscription,
        plan: status.plan,
        command: status.command,
      }),
    );

    const discovered = await discoverClaudeModels();
    console.log(`\n=== DISCOVERED MODELS (${discovered.length}) ===`);
    const mapped = discovered.map((row) => {
      const m = modelFromDiscovery(row);
      return {
        value: row.value,
        resolvedModel: row.resolvedModel,
        supportsThinkingOff: row.supportsThinkingOff,
        supportedEffortLevels: row.supportedEffortLevels,
        piId: m.id,
        nativeRoute: nativeModel(m.id),
        contextWindow: m.contextWindow,
        maxTokens: m.maxTokens,
      };
    });
    console.log(JSON.stringify(mapped, null, 2));

    // Live smoke turn with default maxTokens (PR #69) and high effort on Haiku 5.5
    const haikuRow = discovered.find((r) => r.value === "haiku") ?? discovered[0]!;
    const haikuModel = modelFromDiscovery(haikuRow);
    console.log(`\n=== LIVE SMOKE TURN (${haikuModel.id}, maxTokens=${haikuModel.maxTokens}, reasoning=high) ===`);
    const stream = streamClaudeCode(
      haikuModel,
      {
        messages: [
          {
            role: "system",
            content: `You are a concise test assistant.\n<cwd>\n${process.cwd()}\n</cwd>`,
            sections: { cwd: `<cwd>\n${process.cwd()}\n</cwd>` },
            timestamp: Date.now(),
          },
          { role: "user", content: [{ type: "text", text: "Reply with exactly: OK" }], timestamp: Date.now() },
        ],
      } as never,
      { reasoning: "high", cacheRetention: "none", timeoutMs: 60_000 } as never,
    );
    for await (const event of stream) {
      if (event.type === "start" || event.type === "done" || event.type === "error") {
        console.log(`event: ${event.type}`);
      }
    }
    const msg = await stream.result();
    console.log(
      JSON.stringify(
        {
          stopReason: msg.stopReason,
          errorMessage: msg.errorMessage,
          model: msg.model,
          responseModel: msg.responseModel,
          usage: msg.usage,
          text: msg.content
            .filter((b) => b.type === "text")
            .map((b) => b.text)
            .join(""),
          hasThinking: msg.content.some((b) => b.type === "thinking"),
          diagnostics: msg.diagnostics?.map((d) => d.type),
        },
        null,
        2,
      ),
    );
    if (msg.stopReason !== "stop") process.exitCode = 1;
  } finally {
    await closeClaudeProcesses();
    clearInterval(keepAlive);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
