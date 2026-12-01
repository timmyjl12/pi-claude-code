import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { closeClaudeProcesses, getClaudeStatus, registerClaudeProcessCleanup } from "./claude-cli.ts";
import { claudeCodeEnv, createClaudeCodeProvider } from "./provider.ts";

export default function claudeCodeExtension(pi: ExtensionAPI): void {
  const unregisterCleanup = registerClaudeProcessCleanup();
  pi.registerProvider(createClaudeCodeProvider());

  pi.on("session_shutdown", async () => {
    unregisterCleanup();
    await closeClaudeProcesses();
  });

  pi.registerCommand("claude-code-status", {
    description: "Check the Claude Code executable and subscription login",
    handler: async (_args, ctx) => {
      const status = await getClaudeStatus(claudeCodeEnv(), ctx.signal);
      if (!status.available || !status.loggedIn) {
        ctx.ui.notify(status.detail ?? "Claude Code is not ready", "error");
        return;
      }
      const plan = status.plan ? ` (${status.plan})` : "";
      ctx.ui.notify(`Claude Code is installed and logged in${plan}`, "info");
    },
  });
}

export { createClaudeCodeProvider } from "./provider.ts";
export { streamClaudeCode } from "./stream.ts";
