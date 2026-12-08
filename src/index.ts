import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { closeClaudeProcesses, getClaudeStatus, registerClaudeProcessCleanup } from "./claude-cli.ts";
import { claudeCodeEnv, createClaudeCodeProvider } from "./provider.ts";

export default function claudeCodeExtension(pi: ExtensionAPI): void {
  // Child sessions share the parent process ModelRuntime and already inherit the `claude-code` provider.
  // Capture once per factory instance (INTEGRATION.md): re-registering in a child would overwrite the shared
  // provider and its session_shutdown (on child eviction) would close the parent session's warm Claude processes.
  const isSubagentChild = process.env.PI_SUBAGENT_CHILD === "1";
  if (isSubagentChild) return;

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
