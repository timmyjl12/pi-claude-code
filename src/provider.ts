import {
  createProvider,
  type AuthContext,
  type ModelsStoreEntry,
  type ProviderEnv,
  type RefreshModelsContext,
} from "@earendil-works/pi-ai";
import {
  checkClaudeAvailabilityFast,
  discoverClaudeModelsShared,
  getClaudeStatusShared,
  LOGIN_HINT,
  POWERSHELL_ENV,
} from "./claude-cli.ts";
import { API_ID, CLAUDE_CODE_MODELS, modelFromDiscovery, PROVIDER_ID } from "./model-catalog.ts";
import { streamClaudeCode } from "./stream.ts";

const STORED_CATALOG_FRESH_MS = 30 * 60_000;

function isStoredCatalogFresh(stored: Readonly<ModelsStoreEntry> | undefined): boolean {
  if (!stored) return false;
  const ownModels = stored.models.filter((model) => model.provider === PROVIDER_ID);
  if (ownModels.length === 0) return false;
  if (stored.checkedAt === undefined) return true;
  const age = Date.now() - stored.checkedAt;
  return age >= -60_000 && age < STORED_CATALOG_FRESH_MS;
}

const PROVIDER_ENV_NAMES = [
  "PI_CLAUDE_CODE_COMMAND",
  "PI_CLAUDE_CODE_CONFIG_DIR",
  "CLAUDE_CONFIG_DIR",
  POWERSHELL_ENV,
] as const;

async function providerEnvironment(ctx: AuthContext): Promise<ProviderEnv | undefined> {
  const env: ProviderEnv = {};
  await Promise.all(
    PROVIDER_ENV_NAMES.map(async (name) => {
      const value = await ctx.env(name);
      if (value !== undefined) env[name] = value;
    }),
  );
  return Object.keys(env).length ? env : undefined;
}

// Pi resolves provider-scoped settings (such as PI_CLAUDE_CODE_COMMAND) only
// through auth hooks. Remember the latest values so model discovery and the
// status command look at the same Claude Code installation as requests do.
let lastProviderEnv: ProviderEnv | undefined;

/** The environment used to locate and configure Claude Code. */
export function claudeCodeEnv(): Record<string, string | undefined> {
  return { ...process.env, ...lastProviderEnv };
}

export function createClaudeCodeProvider() {
  let discoveredIds: Set<string> | undefined;
  const externalOAuthMarker = () => ({
    type: "oauth" as const,
    access: "claude-code-external",
    refresh: "claude-code-external",
    expires: Date.now() + 365 * 24 * 60 * 60 * 1_000,
  });
  const provider = createProvider({
    id: PROVIDER_ID,
    name: "Claude Code Subscription (Experimental)",
    baseUrl: "process://claude-code",
    auth: {
      apiKey: {
        name: "Claude Code login",
        // Report the external Claude Code subscription as OAuth-shaped auth so
        // Pi can label list-price accounting as "(sub)". Requests still resolve
        // through this ambient method; credentials remain owned by Claude Code.
        async check({ ctx, signal }) {
          const providerEnv = await providerEnvironment(ctx);
          lastProviderEnv = providerEnv;
          // Startup check must remain process-free: rely on cached status or
          // async PATH + credential/config presence without spawning the CLI.
          const status = await checkClaudeAvailabilityFast(claudeCodeEnv(), signal);
          // Only report the provider as configured when Claude Code is
          // installed and logged in, so Pi hides its models otherwise.
          if (!status.available || !status.loggedIn) return undefined;
          return {
            type: status.subscription ? "oauth" : "api_key",
            source: status.subscription ? `Claude Code ${status.plan ?? "subscription"}` : "Claude Code CLI",
          };
        },
        async resolve({ ctx, signal }) {
          signal.throwIfAborted();
          const providerEnv = await providerEnvironment(ctx);
          lastProviderEnv = providerEnv;
          return {
            auth: { apiKey: "external-process" }, // scan-allow: fixed placeholder; credentials stay in the external CLI
            env: providerEnv,
            source: "Claude Code CLI",
          };
        },
      },
      // Metadata marker for Pi's subscription-aware UI. This is deliberately
      // not the request auth path and never imports Claude Code credentials.
      // Login and logout are handled by the Claude Code CLI itself.
      oauth: {
        name: "Claude Code subscription (managed by Claude Code)",
        isSubscription: true,
        async login() {
          throw new Error(
            "Claude Code manages its own login. Run `claude auth login` in a terminal instead; " +
              "this provider uses it automatically.",
          );
        },
        async refresh(_credential, signal) {
          const status = await getClaudeStatusShared(claudeCodeEnv(), signal);
          if (!status.subscription) throw new Error(status.detail ?? LOGIN_HINT);
          return externalOAuthMarker();
        },
        async toAuth() {
          return { apiKey: "external-process" }; // scan-allow: fixed placeholder; credentials stay in the external CLI
        },
      },
    },
    models: CLAUDE_CODE_MODELS,
    async fetchModels({ signal, force }) {
      const models = (await discoverClaudeModelsShared(claudeCodeEnv(), signal, { force })).map(modelFromDiscovery);
      discoveredIds = new Set(models.map((model) => model.id));
      return models;
    },
    filterModels(models) {
      const ids = discoveredIds;
      return ids ? models.filter((model) => ids.has(model.id)) : models;
    },
    api: {
      stream: streamClaudeCode,
      streamSimple: streamClaudeCode,
    },
  });

  const baseRefreshModels = provider.refreshModels;
  if (baseRefreshModels) {
    provider.refreshModels = async (context: RefreshModelsContext): Promise<void> => {
      context.signal.throwIfAborted();
      const storedOwn = context.stored?.models.filter((model) => model.provider === PROVIDER_ID);
      if (!context.allowNetwork) {
        await baseRefreshModels(context);
        if (!context.signal.aborted && storedOwn?.length) {
          discoveredIds = new Set(storedOwn.map((model) => model.id));
        }
        return;
      }
      if (!context.force && isStoredCatalogFresh(context.stored)) {
        await baseRefreshModels({ ...context, allowNetwork: false });
        if (!context.signal.aborted && storedOwn?.length) {
          discoveredIds = new Set(storedOwn.map((model) => model.id));
        }
        return;
      }
      await baseRefreshModels(context);
    };
  }

  return provider;
}

export { API_ID, PROVIDER_ID };
