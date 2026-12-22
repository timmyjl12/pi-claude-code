import { createHash, randomUUID } from "node:crypto";
import { accessSync, constants as fsConstants, statSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { registerSessionResourceCleanup } from "@earendil-works/pi-ai";
import { TurnRelay, type TurnRelayResponseInfo } from "./turn-relay.ts";
import {
  isUsingUsageCredits,
  usageCreditsAllowed,
  usageCreditsChargeError,
  type RateLimitInfo,
} from "./billing.ts";
import { envFlagEnabled } from "./env.ts";
import type { DiscoveredClaudeModel } from "./model-catalog.ts";
import type {
  AnthropicStreamEvent,
  NativeFrame,
  NativeMessage,
  NativeOutputEvent,
  NativeRefusalEvent,
  NativeResult,
  NativeUsage,
} from "./native-types.ts";
import type { NativeSystemInjection, ToolManifestEntry } from "./transcript.ts";

export const INSTALL_HINT =
  "Claude Code is not installed. Install it with `npm install -g @anthropic-ai/claude-code` " +
  "or set PI_CLAUDE_CODE_COMMAND to the executable.";
export const LOGIN_HINT = "Claude Code is installed but not logged in. Run `claude auth login` and try again.";
/** Optional PowerShell host used to launch a configured `.ps1` Claude Code command. */
export const POWERSHELL_ENV = "PI_CLAUDE_CODE_POWERSHELL";

export interface ClaudeStatus {
  available: boolean;
  loggedIn: boolean;
  /** True when Claude Code reports a Claude Pro/Max-style subscription login. */
  subscription: boolean;
  authMethod?: string;
  plan?: string;
  detail?: string;
  command?: string;
  /**
   * Set when `claude auth status` could not be spawned, exited without a JSON
   * payload, or returned JSON without a boolean `loggedIn`. A genuine logout
   * leaves this unset.
   */
  diagnostic?: boolean;
}

export interface RunClaudeInput {
  model: string;
  /** Working directory exposed to Claude and used for Pi tool paths. */
  cwd?: string;
  frames: NativeFrame[];
  systemPrompt: string;
  manifest: ToolManifestEntry[];
  extraBody: Record<string, unknown>;
  signal?: AbortSignal;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
  upstreamUrl?: string;
  /** Native system messages Claude Code injected immediately after that user message. */
  initialSystemMessages?: unknown[];
  /** Pi system/tool deltas to restore at their historical assistant boundaries. */
  nativeSystemInjections?: NativeSystemInjection[];
  /** Beta features appended to Claude Code's own request header by the turn relay. */
  betas?: string[];
  onStart?: () => void | Promise<void>;
  onResponse?: (response: TurnRelayResponseInfo) => void | Promise<void>;
  onEvent?: (event: AnthropicStreamEvent) => void;
  /** Pi session whose linear continuation may reuse a warm Claude process. */
  sessionId?: string;
}

export interface RunClaudeOutput {
  message: NativeMessage;
  result: NativeResult;
  usage: NativeUsage;
  exitCode: number;
  relay: {
    upstreamRequests: number;
    blockedRequests: number;
    requestId?: string;
  };
  initialSystemMessages?: unknown[];
  /** Latest plan-limit status Claude Code reported for this turn. */
  rateLimit?: RateLimitInfo;
  /** Refusal fallback/no-fallback metadata Claude Code reported for this turn. */
  refusal?: NativeRefusalEvent;
}

function configuredCommand(env: Record<string, string | undefined>): string {
  return envValue(env, "PI_CLAUDE_CODE_COMMAND") || "claude";
}

/**
 * Read an environment entry. Windows environment blocks are case-insensitive
 * (`Path`, not `PATH`), and copying `process.env` into a plain object loses
 * Node's case-insensitive proxy, so look the name up case-insensitively there.
 */
function envValue(env: Record<string, string | undefined>, name: string): string | undefined {
  const direct = env[name];
  if (direct !== undefined) return direct;
  if (process.platform !== "win32") return undefined;
  const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : env[key];
}

/**
 * Whether a candidate exists (and, off Windows, is executable). Synchronous on
 * purpose: a missing path through async `access` costs milliseconds (a thrown
 * error plus a thread-pool hop) against ~40 us for a non-throwing `statSync`,
 * and PATH lookup probes mostly missing paths.
 */
function executable(path: string): boolean {
  try {
    if (!statSync(path, { throwIfNoEntry: false })) return false;
  } catch {
    // A Windows app execution alias (WindowsApps\pwsh.exe) exists but refuses
    // stat with EACCES; let access decide, as it always has.
  }
  try {
    accessSync(path, process.platform === "win32" ? fsConstants.F_OK : fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Candidate paths for a command name, in the order Windows would resolve them.
 * Windows paths are case-insensitive, so repeated PATH directories or PATHEXT
 * suffixes in any spelling are probed once. Exported for tests.
 */
export function commandCandidates(command: string, env: Record<string, string | undefined>): string[] {
  if (isAbsolute(command) || command.includes("/") || command.includes("\\")) return [resolve(command)];

  const win32 = process.platform === "win32";
  const extensions = win32
    ? extname(command) !== ""
      ? [""]
      : (envValue(env, "PATHEXT") || ".COM;.EXE;.BAT;.CMD")
          .split(";")
          .map((suffix) => suffix.trim())
          .filter(Boolean)
    : [""];
  const candidates: string[] = [];
  const seen = new Set<string>();
  for (const directory of (envValue(env, "PATH") || "").split(delimiter)) {
    if (!directory) continue;
    for (const suffix of extensions) {
      const candidate = resolve(directory, command + suffix);
      const key = win32 ? candidate.toLowerCase() : candidate;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push(candidate);
    }
  }
  return candidates;
}

export async function resolveClaudeExecutable(
  env: Record<string, string | undefined> = process.env,
): Promise<string | undefined> {
  return commandCandidates(configuredCommand(env), env).find(executable);
}

const powerShellCache = new Map<string, string>();

/**
 * PowerShell host for a configured `.ps1` command. Noninteractive and
 * deterministic: an explicit override wins, then PowerShell 7 (`pwsh`) because
 * its native argument forwarding preserves embedded quotes, then the Windows
 * PowerShell that ships with every supported Windows release.
 */
function resolvePowerShell(env: Record<string, string | undefined>): string {
  const configured = envValue(env, POWERSHELL_ENV)?.trim();
  if (configured) return configured;
  const cacheKey = JSON.stringify([envValue(env, "PATH"), envValue(env, "PATHEXT")]);
  const cached = powerShellCache.get(cacheKey);
  if (cached) return cached;
  for (const command of ["pwsh", "powershell"]) {
    const candidate = commandCandidates(command, env).find(executable);
    if (candidate) {
      remember(powerShellCache, cacheKey, candidate);
      return candidate;
    }
  }
  const fallback = "powershell.exe";
  remember(powerShellCache, cacheKey, fallback);
  return fallback;
}

function claudeEnvironment(env: Record<string, string | undefined>): Record<string, string> {
  const output: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue;
    // Windows environment names are case-insensitive, so strip every spelling.
    const apiKey = process.platform === "win32" ? key.toUpperCase() === "ANTHROPIC_API_KEY" : key === "ANTHROPIC_API_KEY";
    if (!apiKey) output[key] = value;
  }
  const configDir = envValue(output, "PI_CLAUDE_CODE_CONFIG_DIR");
  if (configDir) output.CLAUDE_CONFIG_DIR = configDir;
  // Every Claude Code child shares Pi's terminal, whose title belongs to Pi.
  output.CLAUDE_CODE_DISABLE_TERMINAL_TITLE = "1";
  return output;
}

/** Run a Claude Code command to completion and capture its output. Exported for tests. */
export async function captureProcess(
  command: string,
  args: string[],
  env: Record<string, string>,
  signal?: AbortSignal,
  timeoutMs = 20_000,
): Promise<{ code: number; stdout: string; stderr: string }> {
  signal?.throwIfAborted();
  const child = trackChild(spawnCommand(command, args, { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }));
  let stdout = "";
  let stderr = "";
  child.stdout?.setEncoding("utf8");
  child.stderr?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => (stdout = (stdout + chunk).slice(-1_000_000)));
  child.stderr?.on("data", (chunk: string) => (stderr = (stderr + chunk).slice(-65_536)));

  const abort = () => killProcessTree(child);
  signal?.addEventListener("abort", abort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    abort();
  }, timeoutMs);
  timer.unref?.();
  try {
    const code = await childExit(child).catch((error: unknown) => {
      signal?.throwIfAborted();
      if (timedOut) throw new Error(`timed out after ${timeoutMs}ms`);
      throw error;
    });
    signal?.throwIfAborted();
    if (timedOut) throw new Error(`timed out after ${timeoutMs}ms`);
    return { code, stdout, stderr };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

function outputTail(text: string, limit = 500): string {
  const trimmed = text.trim();
  return trimmed.length > limit ? `...${trimmed.slice(-limit)}` : trimmed;
}

/** Parse the `claude auth status` payload, tolerating leading non-JSON noise. */
function statusPayload(stdout: string): Record<string, unknown> | undefined {
  const text = stdout.trim();
  if (!text) return undefined;
  const candidates = [text];
  const brace = text.indexOf("{");
  if (brace > 0) candidates.push(text.slice(brace));
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch {
      // Try the next candidate; a parse failure is reported by the caller.
    }
  }
  return undefined;
}

export async function getClaudeStatus(
  envInput: Record<string, string | undefined> = process.env,
  signal?: AbortSignal,
  timeoutMs = 60_000,
): Promise<ClaudeStatus> {
  const env = claudeEnvironment(envInput);
  const command = await resolveClaudeExecutable(env);
  if (!command) return { available: false, loggedIn: false, subscription: false, detail: INSTALL_HINT };

  let result: { code: number; stdout: string; stderr: string };
  try {
    result = await captureProcess(command, ["auth", "status"], env, signal, timeoutMs);
  } catch (error) {
    if (signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      available: true,
      loggedIn: false,
      subscription: false,
      command,
      diagnostic: true,
      detail: `Claude Code status check failed: ${message}`,
    };
  }

  const payload = statusPayload(result.stdout);
  if (!payload) {
    // A launch or CLI failure must not masquerade as a logged-out account.
    const output = outputTail(result.stdout) || outputTail(result.stderr) || "(no output)";
    return {
      available: true,
      loggedIn: false,
      subscription: false,
      command,
      diagnostic: true,
      detail: `Claude Code status check failed (exit ${result.code}): unexpected auth status output: ${output}`,
    };
  }

  if (typeof payload.loggedIn !== "boolean") {
    // Missing or non-boolean `loggedIn` is an invalid payload, not a logout; do
    // not echo raw account JSON in the error detail.
    return {
      available: true,
      loggedIn: false,
      subscription: false,
      command,
      diagnostic: true,
      detail: `Claude Code status check failed (exit ${result.code}): auth status payload missing boolean loggedIn`,
    };
  }

  // Claude Code reports a logout as JSON with `loggedIn: false`, sometimes with
  // a non-zero exit code. Only a JSON payload with boolean `loggedIn` is authoritative.
  const loggedIn = payload.loggedIn;
  const plan = typeof payload.subscriptionType === "string" ? payload.subscriptionType : undefined;
  return {
    available: true,
    loggedIn,
    subscription: loggedIn && !!plan,
    command,
    authMethod: typeof payload.authMethod === "string" ? payload.authMethod : undefined,
    plan,
    detail: loggedIn ? undefined : LOGIN_HINT,
  };
}

// ---------------------------------------------------------------------------
// Shared, cached availability and catalog probes
// ---------------------------------------------------------------------------
// Pi asks a provider whether it is configured (`auth.check`) and for its model list (`fetchModels`)
// from many places during startup and on every model refresh. Each answer used to start a fresh
// Claude Code CLI process (a full Node start, roughly 0.5-0.8 s of CPU): 25 of them in one burst per
// pi start, which also slowed everything else starting alongside. Concurrent callers now share one
// in-flight probe and recent answers are reused. Request paths that need an authoritative answer
// refuse cached failures, so logging in is noticed immediately where it matters.

const STATUS_TTL_MS = 60_000;
const STATUS_FAILURE_TTL_MS = 10_000;
const DISCOVERY_TTL_MS = 30 * 60_000;
const DISCOVERY_FAILURE_TTL_MS = 2 * 60_000;
const MAX_PROBE_KEYS = 8;

/** What makes two probes interchangeable: the same Claude Code installation and configuration. */
function environmentKey(env: Record<string, string | undefined>): string {
  return JSON.stringify([
    configuredCommand(env),
    envValue(env, "PATH"),
    envValue(env, "HOME") ?? envValue(env, "USERPROFILE"),
    env.CLAUDE_CONFIG_DIR,
    envValue(env, POWERSHELL_ENV),
  ]);
}

function remember<V>(map: Map<string, V>, key: string, value: V): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > MAX_PROBE_KEYS) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

interface SharedFlight<T> {
  promise: Promise<T>;
  controller: AbortController;
  waiters: number;
}

/**
 * Join or start a shared probe flight. Individual callers can abort without
 * cancelling the probe for other waiters; once all shared waiters abort, the
 * underlying probe signal is aborted so its child process terminates promptly.
 */
function joinSharedFlight<T>(
  flights: Map<string, SharedFlight<T>>,
  key: string,
  signal: AbortSignal | undefined,
  start: (flightSignal: AbortSignal) => Promise<T>,
): Promise<T> {
  signal?.throwIfAborted();
  let flight = flights.get(key);
  if (!flight) {
    const controller = new AbortController();
    const created: SharedFlight<T> = {
      controller,
      waiters: 0,
      promise: Promise.resolve() as Promise<T>,
    };
    const started = start(controller.signal);
    created.promise = started;
    flights.set(key, created);
    const settle = (): void => {
      if (flights.get(key) === created) flights.delete(key);
    };
    started.then(settle, settle);
    flight = created;
  }
  flight.waiters += 1;
  if (!signal) return flight.promise;
  const activeFlight = flight;
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const onAbort = () => {
      if (done) return;
      done = true;
      activeFlight.waiters -= 1;
      const reason = signal.reason ?? new DOMException("aborted", "AbortError");
      if (activeFlight.waiters <= 0) {
        if (flights.get(key) === activeFlight) flights.delete(key);
        activeFlight.controller.abort(reason);
      }
      reject(reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    activeFlight.promise.then(
      (value) => {
        if (done) return;
        done = true;
        signal.removeEventListener("abort", onAbort);
        activeFlight.waiters -= 1;
        resolve(value);
      },
      (error: unknown) => {
        if (done) return;
        done = true;
        signal.removeEventListener("abort", onAbort);
        activeFlight.waiters -= 1;
        reject(error);
      },
    );
  });
}

const statusCache = new Map<string, { status: ClaudeStatus; expires: number }>();
const statusFlights = new Map<string, SharedFlight<ClaudeStatus>>();
const discoveryCache = new Map<string, { models?: DiscoveredClaudeModel[]; error?: unknown; expires: number }>();
const discoveryFlights = new Map<string, SharedFlight<DiscoveredClaudeModel[]>>();

/** Forget every shared probe result (tests, and after the user changes their Claude Code setup). */
export function resetClaudeProbeCaches(): void {
  for (const flight of statusFlights.values()) flight.controller.abort(new DOMException("reset", "AbortError"));
  for (const flight of discoveryFlights.values()) flight.controller.abort(new DOMException("reset", "AbortError"));
  statusCache.clear();
  statusFlights.clear();
  discoveryCache.clear();
  discoveryFlights.clear();
  readyStatusCache.clear();
  powerShellCache.clear();
}

async function readJsonObject(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const raw = await readFile(path, "utf8");
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Process-free availability check for startup `auth.check()`. Uses any fresh
 * cached `getClaudeStatusShared` answer first; otherwise checks executable
 * presence on PATH plus lightweight Claude Code credential/config markers
 * without spawning a CLI child process.
 */
export async function checkClaudeAvailabilityFast(
  envInput: Record<string, string | undefined> = process.env,
  signal?: AbortSignal,
): Promise<ClaudeStatus> {
  signal?.throwIfAborted();
  const env = claudeEnvironment(envInput);
  const key = environmentKey(env);
  const cached = statusCache.get(key);
  if (cached && cached.expires > Date.now()) {
    return cached.status;
  }

  const command = await resolveClaudeExecutable(env);
  signal?.throwIfAborted();
  if (!command) {
    return { available: false, loggedIn: false, subscription: false, detail: INSTALL_HINT };
  }

  if (envValue(env, "CLAUDE_CODE_OAUTH_TOKEN")?.trim()) {
    return { available: true, loggedIn: true, subscription: true, authMethod: "oauth_token", command };
  }

  const explicitConfigDir = envValue(env, "CLAUDE_CONFIG_DIR")?.trim();
  const home = envValue(env, "HOME") ?? envValue(env, "USERPROFILE") ?? homedir();
  const configDir = explicitConfigDir || join(home, ".claude");

  const credentials = await readJsonObject(join(configDir, ".credentials.json"));
  signal?.throwIfAborted();
  const oauth = credentials?.claudeAiOauth;
  if (oauth && typeof oauth === "object" && !Array.isArray(oauth)) {
    const record = oauth as Record<string, unknown>;
    if (record.accessToken || record.refreshToken) {
      const plan = typeof record.subscriptionType === "string" ? record.subscriptionType : undefined;
      return {
        available: true,
        loggedIn: true,
        subscription: true,
        authMethod: "claude.ai",
        plan,
        command,
      };
    }
  }

  const configCandidates = explicitConfigDir
    ? [join(configDir, ".claude.json")]
    : [join(configDir, ".claude.json"), join(home, ".claude.json")];
  for (const candidate of configCandidates) {
    const config = await readJsonObject(candidate);
    signal?.throwIfAborted();
    const account = config?.oauthAccount;
    if (account && typeof account === "object" && !Array.isArray(account)) {
      const record = account as Record<string, unknown>;
      const plan = typeof record.subscriptionType === "string" ? record.subscriptionType : undefined;
      return {
        available: true,
        loggedIn: true,
        subscription: true,
        authMethod: "claude.ai",
        plan,
        command,
      };
    }
  }

  // An explicit custom command (e.g., wrapper or test shim) without an explicit
  // unauthenticated config directory is treated as configured here; requests
  // still run the authoritative `claude auth status` check before spawning.
  if (envValue(env, "PI_CLAUDE_CODE_COMMAND")?.trim() && !explicitConfigDir) {
    return { available: true, loggedIn: true, subscription: true, command };
  }

  return { available: true, loggedIn: false, subscription: false, command, detail: LOGIN_HINT };
}

/**
 * `getClaudeStatus` with a single in-flight probe per installation and a short result cache. A
 * logged-in answer is reused for a minute; failures only for ten seconds and, unless the caller opts
 * in with `acceptCachedFailure`, never: a request must see a fresh login immediately.
 */
export async function getClaudeStatusShared(
  envInput: Record<string, string | undefined> = process.env,
  signal?: AbortSignal,
  options: { acceptCachedFailure?: boolean } = {},
): Promise<ClaudeStatus> {
  signal?.throwIfAborted();
  const env = claudeEnvironment(envInput);
  const key = environmentKey(env);
  const cached = statusCache.get(key);
  if (cached && cached.expires > Date.now()) {
    const usable = cached.status.available && cached.status.loggedIn;
    if (usable || options.acceptCachedFailure) return cached.status;
  }
  return joinSharedFlight(statusFlights, key, signal, (flightSignal) =>
    getClaudeStatus(env, flightSignal).then((status) => {
      if (!flightSignal.aborted) {
        const usable = status.available && status.loggedIn;
        remember(statusCache, key, { status, expires: Date.now() + (usable ? STATUS_TTL_MS : STATUS_FAILURE_TTL_MS) });
      }
      return status;
    }),
  );
}

const READY_STATUS_TTL_MS = 60_000;
const readyStatusCache = new Map<string, { command: string; expires: number }>();

/**
 * Resolve a logged-in Claude Code executable. Successful checks are cached
 * briefly because a fresh worker is spawned after every tool call, and an
 * extra `claude auth status` process on each of those turns adds latency.
 */
async function readyClaudeCommand(
  envInput: Record<string, string | undefined>,
  signal?: AbortSignal,
): Promise<string> {
  const env = claudeEnvironment(envInput);
  const key = environmentKey(env);
  const cached = readyStatusCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.command;

  const status = await getClaudeStatusShared(env, signal);
  if (!status.available || !status.command) throw new Error(INSTALL_HINT);
  if (!status.loggedIn) {
    readyStatusCache.delete(key);
    throw new Error(status.detail ?? LOGIN_HINT);
  }
  readyStatusCache.set(key, { command: status.command, expires: Date.now() + READY_STATUS_TTL_MS });
  return status.command;
}

function isDiscoveredModel(value: unknown): value is DiscoveredClaudeModel {
  if (!value || typeof value !== "object") return false;
  const model = value as Partial<DiscoveredClaudeModel>;
  return (
    typeof model.value === "string" &&
    typeof model.displayName === "string" &&
    typeof model.description === "string" &&
    (model.resolvedModel === undefined || typeof model.resolvedModel === "string")
  );
}

/** Ask the installed Claude Code process for the account's selectable model catalog. */
export async function discoverClaudeModels(
  envInput: Record<string, string | undefined> = process.env,
  signal?: AbortSignal,
  timeoutMs = 20_000,
): Promise<DiscoveredClaudeModel[]> {
  signal?.throwIfAborted();
  const env = processEnvironment(envInput, {}, "discovery");
  const command = await resolveClaudeExecutable(env);
  if (!command) throw new Error(INSTALL_HINT);
  signal?.throwIfAborted();

  const args = [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--model",
    "default",
    "--tools",
    "",
    "--setting-sources",
    "",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--permission-mode",
    "dontAsk",
    "--permission-prompts",
    "none",
    "--no-session-persistence",
    "--mcp-config",
    JSON.stringify({ mcpServers: {} }),
  ];
  const child = trackChild(
    spawnCommand(command, args, {
      cwd: process.cwd(),
      env,
      detached: process.platform !== "win32",
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    }),
  );
  const exitPromise = childExit(child);
  // Prevent unhandled rejection if reading stdout throws before exitPromise is awaited.
  exitPromise.catch(() => undefined);
  child.stdin?.on("error", () => undefined);
  let stderr = "";
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => (stderr = (stderr + chunk).slice(-65_536)));

  const abort = () => killProcessTree(child);
  signal?.addEventListener("abort", abort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    killProcessTree(child);
  }, timeoutMs);
  timer.unref?.();

  const requestId = `pi-models-${Date.now()}`;
  child.stdin?.write(
    `${JSON.stringify({ type: "control_request", request_id: requestId, request: { subtype: "initialize" } })}\n`,
  );
  child.stdin?.end(
    `${JSON.stringify({
      type: "user",
      message: { role: "user", content: [{ type: "text", text: "model-catalog-probe" }] },
      shouldQuery: false,
    })}\n`,
  );

  let models: DiscoveredClaudeModel[] | undefined;
  try {
    const reader = createInterface({ input: child.stdout!, crlfDelay: Infinity });
    for await (const line of reader) {
      if (!line.trim()) continue;
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (event.type !== "control_response") continue;
      const envelope = event.response as Record<string, unknown> | undefined;
      if (envelope?.request_id !== requestId || envelope.subtype !== "success") continue;
      const response = envelope.response as Record<string, unknown> | undefined;
      if (Array.isArray(response?.models)) models = response.models.filter(isDiscoveredModel);
    }
    const exitCode = await exitPromise;
    signal?.throwIfAborted();
    if (timedOut) throw new Error("Claude Code model discovery timed out");
    if (exitCode !== 0) throw new Error(`Claude Code model discovery failed${stderr ? `: ${stderr.trim().slice(-500)}` : ""}`);
    if (!models?.length) throw new Error("Claude Code returned no selectable models");
    return models;
  } catch (error) {
    if (timedOut) throw new Error("Claude Code model discovery timed out", { cause: error });
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    if (child.exitCode === null) await killProcessTree(child);
  }
}

/**
 * `discoverClaudeModels` with one in-flight probe per installation and a long result cache: the
 * catalog is a full Claude Code process start and changes rarely. A failure is remembered briefly so
 * a broken installation is not re-probed on every refresh.
 */
export async function discoverClaudeModelsShared(
  envInput: Record<string, string | undefined> = process.env,
  signal?: AbortSignal,
  options: { force?: boolean } = {},
): Promise<DiscoveredClaudeModel[]> {
  signal?.throwIfAborted();
  const key = environmentKey(claudeEnvironment(envInput));
  if (!options.force) {
    const cached = discoveryCache.get(key);
    if (cached && cached.expires > Date.now()) {
      if (cached.models) return cached.models;
      throw cached.error;
    }
  }
  return joinSharedFlight(discoveryFlights, key, signal, (flightSignal) =>
    discoverClaudeModels(envInput, flightSignal).then(
      (models) => {
        if (!flightSignal.aborted) {
          remember(discoveryCache, key, { models, expires: Date.now() + DISCOVERY_TTL_MS });
        }
        return models;
      },
      (error: unknown) => {
        if (!flightSignal.aborted) {
          remember(discoveryCache, key, { error, expires: Date.now() + DISCOVERY_FAILURE_TTL_MS });
        }
        throw error;
      },
    ),
  );
}

// cmd.exe reparses the whole `/c` string, so tokens need cmd-level escaping in
// addition to the quoting the receiving program's own command line parser
// (CommandLineToArgvW) expects. The token rules below follow https://qntm.org/cmd.
const CMD_META_CHARS = /([()\][%!^"`<>&|;, *?])/gu;

function escapeCmdCommand(value: string): string {
  return value.replace(CMD_META_CHARS, "^$1");
}

function escapeCmdArgument(value: string): string {
  // Double backslashes that precede a quote, or that would precede the closing
  // quote added below, so the child's parser restores them verbatim.
  const quoted = `"${value.replace(/(?=(\\+?)?)\1"/gu, '$1$1\\"').replace(/(?=(\\+?)?)\1$/u, "$1$1")}"`;
  return quoted.replace(CMD_META_CHARS, "^$1");
}

/** PowerShell single-quoted literal: everything is literal except `'`, which doubles. */
function powershellLiteral(value: string): string {
  return `'${value.replace(/'/gu, "''")}'`;
}

/**
 * Launch a configured `.ps1` Claude Code command through a noninteractive
 * PowerShell. The script text travels as `-EncodedCommand` so the Windows
 * command line parser never sees the scripts' arguments.
 */
function spawnPowerShellScript(
  command: string,
  args: string[],
  options: Parameters<typeof spawn>[2],
): ChildProcess {
  const shell = resolvePowerShell(options?.env ?? process.env);
  // `-Command` collapses a script's exit code to 0 or 1, so forward it explicitly.
  const script = [
    [`& ${powershellLiteral(command)}`, ...args.map(powershellLiteral)].join(" "),
    "$ok = $?",
    "if ($LASTEXITCODE) { exit $LASTEXITCODE }",
    "if (-not $ok) { exit 1 }",
  ].join("; ");
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return spawn(
    shell,
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
    options,
  );
}

/**
 * Spawn Claude Code. `.cmd`/`.bat` shims need a cmd.exe command line that is
 * escaped once and passed verbatim; `.ps1` needs a PowerShell host. Native
 * executables (and every POSIX command) are spawned directly.
 */
export function spawnCommand(
  command: string,
  args: string[],
  options: Parameters<typeof spawn>[2],
): ChildProcess {
  if (process.platform !== "win32") return spawn(command, args, options);
  if (/\.(?:cmd|bat)$/iu.test(command)) {
    const comspec = envValue(options?.env ?? {}, "COMSPEC") || process.env.COMSPEC || "cmd.exe";
    const line = `"${[escapeCmdCommand(command), ...args.map(escapeCmdArgument)].join(" ")}"`;
    return spawn(comspec, ["/d", "/s", "/c", line], { ...options, windowsVerbatimArguments: true });
  }
  if (/\.ps1$/iu.test(command)) return spawnPowerShellScript(command, args, options);
  return spawn(command, args, options);
}

function childExit(child: ChildProcess): Promise<number> {
  if (child.exitCode !== null) return Promise.resolve(child.exitCode);
  if (child.signalCode !== null) {
    return Promise.reject(new Error(`Claude Code exited from signal ${child.signalCode}`));
  }
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code !== null) resolve(code);
      else reject(new Error(`Claude Code exited from signal ${signal ?? "unknown"}`));
    });
  });
}

const activeChildren = new Set<ChildProcess>();
let exitHandlerInstalled = false;

function getTaskkillPath(): string {
  return join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe");
}

const onProcessExit = (): void => {
  exitHandlerInstalled = false;
  for (const child of activeChildren) {
    if (child.pid === undefined) continue;
    if (process.platform === "win32") {
      try {
        spawnSync(getTaskkillPath(), ["/F", "/T", "/PID", String(child.pid)], {
          stdio: "ignore",
          windowsHide: true,
          timeout: 2_000,
        });
      } catch {
        // Best-effort synchronous teardown during process exit.
      }
    } else if (child.exitCode === null) {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        try {
          child.kill("SIGKILL");
        } catch {
          // It exited between the checks.
        }
      }
    }
  }
  activeChildren.clear();
};

function syncExitHandler(): void {
  if (activeChildren.size > 0 && !exitHandlerInstalled) {
    exitHandlerInstalled = true;
    process.once("exit", onProcessExit);
  } else if (activeChildren.size === 0 && exitHandlerInstalled) {
    exitHandlerInstalled = false;
    process.off("exit", onProcessExit);
  }
}

function trackChild(child: ChildProcess): ChildProcess {
  activeChildren.add(child);
  syncExitHandler();
  const untrack = () => {
    if (!activeChildren.delete(child)) return;
    syncExitHandler();
  };
  // Untrack on "close" (not "exit") so wrapper shells (.cmd) that exit while child
  // processes (e.g. inert-mcp.mjs) still hold stdio remain eligible for tree-kill.
  child.once("close", untrack);
  child.once("error", untrack);
  return child;
}

function destroyChildStdio(child: ChildProcess): void {
  child.stdin?.destroy();
  child.stdout?.destroy();
  child.stderr?.destroy();
}

export function killProcessTree(child: ChildProcess): Promise<void> {
  try {
    if (child.pid === undefined) return Promise.resolve();
    if (process.platform === "win32") {
      return new Promise<void>((resolveKill) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolveKill();
        };
        try {
          const killer = spawn(getTaskkillPath(), ["/F", "/T", "/PID", String(child.pid)], {
            stdio: "ignore",
            windowsHide: true,
          });
          killer.once("error", () => {
            try {
              if (child.exitCode === null) child.kill();
            } catch {
              // It exited between the checks.
            }
            finish();
          });
          killer.once("close", finish);
          killer.unref();
        } catch {
          try {
            if (child.exitCode === null) child.kill();
          } catch {
            // It exited between the checks.
          }
          finish();
        }
      });
    }
    if (child.exitCode !== null) return Promise.resolve();
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      try {
        child.kill("SIGKILL");
      } catch {
        // It exited between the checks.
      }
    }
    return Promise.resolve();
  } finally {
    destroyChildStdio(child);
  }
}

interface QueueWaiter<T> {
  resolve(value: T | undefined): void;
  reject(reason: unknown): void;
}

/** Serial event consumer with one idle watchdog and one abort listener per turn. */
export class AsyncQueue<T> {
  private readonly values: T[] = [];
  private waiter?: QueueWaiter<T>;
  private ended = false;
  private failure?: Error;
  private idleTimer?: NodeJS.Timeout;
  private timeoutMs?: number;
  private signal?: AbortSignal;

  private readonly onAbort = () => {
    const reason = this.signal?.reason ?? new Error("Claude Code request aborted");
    this.takeWaiter()?.reject(reason);
  };

  private readonly onIdleTimeout = () => {
    this.takeWaiter()?.reject(new Error("Claude Code stream timed out"));
  };

  push(value: T): void {
    const waiter = this.waiter;
    this.waiter = undefined;
    if (!this.ended) this.idleTimer?.refresh();
    if (waiter) waiter.resolve(value);
    else this.values.push(value);
  }

  end(error?: Error): void {
    this.ended = true;
    this.failure = error;
    const waiter = this.takeWaiter();
    if (error) waiter?.reject(error);
    else waiter?.resolve(undefined);
  }

  /** Release per-turn resources without ending the worker-scoped stream. */
  disarm(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    this.timeoutMs = undefined;
    this.signal?.removeEventListener("abort", this.onAbort);
    this.signal = undefined;
  }

  async next(signal: AbortSignal | undefined, timeoutMs: number): Promise<T | undefined> {
    if (this.values.length) {
      if (!this.ended) this.arm(signal, timeoutMs);
      return this.values.shift();
    }
    if (this.ended) {
      this.disarm();
      if (this.failure) throw this.failure;
      return undefined;
    }
    signal?.throwIfAborted();
    if (this.waiter) throw new Error("Claude Code stream supports one pending consumer");

    this.arm(signal, timeoutMs);
    return new Promise<T | undefined>((resolve, reject) => {
      this.waiter = { resolve, reject };
    });
  }

  private arm(signal: AbortSignal | undefined, timeoutMs: number): void {
    if (this.signal !== signal) {
      this.signal?.removeEventListener("abort", this.onAbort);
      this.signal = signal;
      signal?.addEventListener("abort", this.onAbort, { once: true });
    }
    if (this.timeoutMs !== timeoutMs) {
      if (this.idleTimer) clearTimeout(this.idleTimer);
      this.idleTimer = undefined;
      this.timeoutMs = timeoutMs;
    }
    if (this.idleTimer) this.idleTimer.refresh();
    else {
      this.idleTimer = setTimeout(this.onIdleTimeout, timeoutMs);
      this.idleTimer.unref?.();
    }
  }

  private takeWaiter(): QueueWaiter<T> | undefined {
    const waiter = this.waiter;
    this.waiter = undefined;
    this.disarm();
    return waiter;
  }
}

function conflictingEnvironment(env: Record<string, string>): string[] {
  const conflicts = ["ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_FOUNDRY_API_KEY"].filter(
    (key) => !!env[key],
  );
  for (const key of ["CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY"]) {
    if (envFlagEnabled(env[key])) conflicts.push(key);
  }
  return conflicts;
}

function processEnvironment(
  input: Record<string, string | undefined> | undefined,
  extraBody: Record<string, unknown>,
  purpose: "request" | "discovery" = "request",
): Record<string, string> {
  const env = claudeEnvironment({ ...process.env, ...input });
  const conflicts = conflictingEnvironment(env);
  if (conflicts.length) {
    throw new Error(`Claude Code subscription provider refuses conflicting auth/backend overrides: ${conflicts.join(", ")}`);
  }
  delete env.CLAUDE_CODE_EXTRA_BODY;
  Object.assign(env, {
    CLAUDE_CODE_ENTRYPOINT: "pi-agent",
    ENABLE_TOOL_SEARCH: "false",
    DISABLE_AUTOUPDATER: "1",
    DISABLE_FEEDBACK_COMMAND: "1",
    CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL: "1",
    CLAUDE_CODE_DISABLE_FILE_MENTIONS: "1",
    CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
    CLAUDE_CODE_DISABLE_ACCOUNT_DIALOG: "1",
    // Claude Code would add these as reminders to user messages and tool
    // results. The relay also strips anything else it adds there.
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
    CLAUDE_CODE_MAX_RETRIES: "0",
    DISABLE_AUTO_COMPACT: "1",
    DISABLE_COMPACT: "1",
    CLAUDE_CODE_TOTAL_TOKENS_REMINDER: "off",
    CLAUDE_CODE_SILENT_TURN_REMINDER: "off",
    DISABLE_ERROR_REPORTING: "1",
  });
  // These flags also disable the feature flags that unlock Claude Code's served
  // model catalog. Discovery inherits the user's choices instead of forcing them;
  // conversation workers remain isolated from nonessential traffic.
  if (purpose === "request") {
    env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
    env.DISABLE_TELEMETRY = "1";
  }
  if (typeof extraBody.max_tokens === "number") env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(extraBody.max_tokens);
  return env;
}

/** Writes a frame stamped with a fresh uuid, which Claude Code echoes back on that frame's result. */
export async function writeFrame(child: ChildProcess, frame: NativeFrame, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const stdin = child.stdin;
  if (!stdin?.writable || stdin.destroyed) throw new Error("Claude Code stdin closed during history replay");
  const uuid = randomUUID();
  if (!stdin.write(`${JSON.stringify({ ...frame, uuid })}\n`)) {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        stdin.off("drain", onDrain);
        stdin.off("error", onError);
        stdin.off("close", onClose);
        signal?.removeEventListener("abort", onAbort);
      };
      const onDrain = () => {
        cleanup();
        resolve();
      };
      const onError = (error: Error) => {
        cleanup();
        reject(error);
      };
      const onClose = () => {
        cleanup();
        reject(new Error("Claude Code stdin closed during history replay"));
      };
      const onAbort = () => {
        cleanup();
        reject(signal?.reason ?? new DOMException("Claude Code request aborted", "AbortError"));
      };
      stdin.once("drain", onDrain);
      stdin.once("error", onError);
      stdin.once("close", onClose);
      signal?.addEventListener("abort", onAbort, { once: true });
      if (stdin.destroyed || !stdin.writable) onClose();
      else if (signal?.aborted) onAbort();
    });
  }
  return uuid;
}

/**
 * Anthropic error types that stand for a server-side failure (HTTP 500 and 529).
 * Sent as an error event inside a 200 stream, they are as transient as the status.
 */
const SERVER_STREAM_ERROR_TYPES = new Set(["api_error", "overloaded_error"]);

/** True when the result names user messages and this turn's frame is not one of them. */
function resultIsForAnotherMessage(result: NativeResult, uuid: string): boolean {
  const ids = result.user_message_uuids;
  return Array.isArray(ids) && ids.length > 0 && !ids.includes(uuid);
}

function nativeErrorText(event: Extract<NativeOutputEvent, { type: "assistant" }>): string | undefined {
  const messageError = (event.message as Record<string, unknown>).error;
  if (!event.error && !messageError) return undefined;
  return event.message.content
    .filter((block): block is Extract<(typeof event.message.content)[number], { type: "text" }> => block.type === "text")
    .map((block) => block.text)
    .join("\n");
}

function withoutCacheControl(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutCacheControl);
  if (!value || typeof value !== "object") return value;
  const output: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (key !== "cache_control") output[key] = withoutCacheControl(child);
  }
  return output;
}

interface NativeRequestMessage {
  role?: string;
  content?: unknown;
  output_config?: unknown;
}

function requestMessages(body: Buffer | undefined): NativeRequestMessage[] | undefined {
  if (!body) return undefined;
  try {
    const payload = JSON.parse(body.toString("utf8")) as { messages?: unknown };
    return Array.isArray(payload.messages) ? (payload.messages as NativeRequestMessage[]) : undefined;
  } catch {
    return undefined;
  }
}

function deriveInitialSystemMessages(body: Buffer | undefined): unknown[] | undefined {
  const messages = requestMessages(body);
  if (messages?.[0]?.role !== "user") return undefined;
  let end = 1;
  while (messages[end]?.role === "system") end += 1;
  const systems = messages.slice(1, end);

  // A replayed history from an older carrier has the date reminder at the
  // moving tail rather than in the initial environment reminder. Snapshot it
  // beside the environment so the next request has a stable prefix.
  let trailingStart = messages.length;
  while (trailingStart > end && messages[trailingStart - 1]?.role === "system") trailingStart -= 1;
  if (trailingStart < messages.length) systems.push(...messages.slice(trailingStart));
  return systems.length ? structuredClone(systems) : undefined;
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) =>
      block && typeof block === "object" && typeof (block as Record<string, unknown>).text === "string"
        ? ((block as Record<string, unknown>).text as string)
        : "",
    )
    .join("");
}

function setCacheBreakpoint(message: NativeRequestMessage): void {
  if (typeof message.content === "string") {
    message.content = [
      { type: "text", text: message.content, cache_control: { type: "ephemeral", ttl: "1h" } },
    ];
    return;
  }
  if (!Array.isArray(message.content) || message.content.length === 0) return;
  const last = message.content.at(-1);
  if (!last || typeof last !== "object") return;
  // One breakpoint per message: Claude Code may already have marked an earlier
  // block (e.g. a trailing date-reminder system message), and a second marker
  // here would exceed Anthropic's four-breakpoint limit.
  for (const block of message.content) {
    if (block && typeof block === "object") delete (block as Record<string, unknown>).cache_control;
  }
  (last as Record<string, unknown>).cache_control = { type: "ephemeral", ttl: "1h" };
}

const MAX_CACHE_BREAKPOINTS = 4;

/**
 * Count markers on blocks (and nested tool_result content) only, so a
 * `cache_control` key inside tool input or a tool schema is never miscounted.
 */
function countCacheControl(blocks: unknown): number {
  if (!Array.isArray(blocks)) return 0;
  return blocks.reduce((sum: number, block) => {
    if (!isBlock(block)) return sum;
    return sum + (block.cache_control ? 1 : 0) + countCacheControl(block.content);
  }, 0);
}

/** Remove block-level markers in place, leaving tool inputs and other data untouched. */
function stripCacheControl(blocks: unknown): void {
  if (!Array.isArray(blocks)) return;
  for (const block of blocks) {
    if (!isBlock(block)) continue;
    delete block.cache_control;
    stripCacheControl(block.content);
  }
}

/**
 * Decide every message breakpoint here rather than trusting markers Claude Code
 * left behind: restored user content keeps Claude Code's tail marker even when
 * Pi's injected system messages mean that user message is no longer the tail.
 * Anthropic rejects requests with more than four markers in total.
 */
function setReplayCacheBreakpoints(
  messages: NativeRequestMessage[],
  prefixMarkers: number,
  trailingDateReminders = 0,
): void {
  const userIndexes = messages
    .map((message, index) => (message.role === "user" ? index : -1))
    .filter((index) => index >= 0);
  // Before a prior queried user exists, keep the native environment marker on
  // the leading system messages. Afterwards, move it to that exact previous
  // query boundary; automatic lookback is unreliable (notably with images).
  let keep = -1;
  if (userIndexes.length < 3) {
    for (let index = 1; messages[index]?.role === "system"; index++) {
      if (countCacheControl(messages[index]!.content)) keep = index;
    }
  }
  messages.forEach((message, index) => {
    if (index !== keep) stripCacheControl(message.content);
  });

  const wanted: NativeRequestMessage[] = [];
  if (userIndexes.length >= 3) wanted.push(messages[userIndexes.at(-2)!]!);
  // The final breakpoint goes on the newest message before any trailing CLI
  // date reminder. Pi-native system injections (even date-shaped ones) stay
  // ahead of the CLI reminder and keep their breakpoint.
  const finalIndex = messages.length - 1 - trailingDateReminders;
  if (finalIndex >= 0) wanted.push(messages[finalIndex]!);
  for (const message of wanted) setCacheBreakpoint(message);

  // Never exceed the limit: drop the oldest message markers first, the tail last.
  let excess =
    prefixMarkers +
    messages.reduce((sum, message) => sum + countCacheControl(message.content), 0) -
    MAX_CACHE_BREAKPOINTS;
  for (let index = 0; excess > 0 && index < messages.length; index++) {
    const markers = countCacheControl(messages[index]!.content);
    if (!markers) continue;
    stripCacheControl(messages[index]!.content);
    excess -= markers;
  }
}

type ContentBlock = Record<string, unknown>;

function isBlock(value: unknown): value is ContentBlock {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Claude Code's note after an image it downscaled, mapping coordinates to the original. */
function isImageScaleNote(block: unknown): boolean {
  return (
    isBlock(block) &&
    block.type === "text" &&
    typeof block.text === "string" &&
    /^\[Image: original \d+x\d+/u.test(block.text)
  );
}

/** Claude Code's note in place of an image it removed to keep the request under its media limits. */
function isMediaRemovedNote(block: unknown): boolean {
  return (
    isBlock(block) &&
    block.type === "text" &&
    typeof block.text === "string" &&
    block.text.startsWith("[media removed: request limit.")
  );
}

function countImages(blocks: unknown[]): number {
  return blocks.filter((block) => isBlock(block) && block.type === "image").length;
}

/**
 * Rebuild native user content from Pi's canonical blocks. Claude Code adds
 * reminders (auto-memory, account context, attachments) to user messages and
 * appends them to tool-result text; none of that is Pi history. Canonical
 * blocks are matched in order to Claude Code's blocks by type, and anything
 * Claude Code added is dropped. Images are the exception: Claude Code may
 * downscale them and add a coordinate note, so its copies are kept. In a long
 * session it also removes the oldest images to fit its media limits; those
 * stay removed along with the note Claude Code leaves in their place.
 */
function alignCanonicalContent(canonical: unknown[], wire: unknown[], where: string): unknown[] {
  const output: unknown[] = [];
  let cursor = 0;
  // Claude Code removes oldest first, so the missing images are the leading ones.
  let removedImages = Math.max(0, countImages(canonical) - countImages(wire));
  for (const [blockIndex, block] of canonical.entries()) {
    if (!isBlock(block)) throw new Error(`Claude Code request has an invalid canonical block in ${where}`);
    // Claude Code drops empty text, such as the text of an image sent without a
    // caption, so matching it would consume a later block it added instead.
    if (block.type === "text" && block.text === "") continue;
    if (block.type === "image" && removedImages > 0) {
      removedImages -= 1;
      const note = wire.findIndex((candidate, position) => position >= cursor && isMediaRemovedNote(candidate));
      if (note >= 0) {
        const crossesNonText = wire
          .slice(cursor, note)
          .some((candidate) => isBlock(candidate) && candidate.type !== "text");
        const remainingCanonicalText = canonical
          .slice(blockIndex + 1)
          .filter((candidate) => isBlock(candidate) && candidate.type === "text" && candidate.text !== "").length;
        const remainingWireText = wire
          .slice(note + 1)
          .filter((candidate) => isBlock(candidate) && candidate.type === "text" && !isMediaRemovedNote(candidate))
          .length;
        if (!crossesNonText && remainingWireText >= remainingCanonicalText) {
          output.push(withoutCacheControl(wire[note]));
          cursor = note + 1;
        }
      }
      continue;
    }
    const index = wire.findIndex(
      (candidate, position) =>
        position >= cursor &&
        isBlock(candidate) &&
        candidate.type === block.type &&
        (block.type !== "tool_result" || candidate.tool_use_id === block.tool_use_id),
    );
    if (index < 0) throw new Error(`Claude Code request lost a ${String(block.type)} block in ${where}`);
    const native = wire[index] as ContentBlock;
    cursor = index + 1;

    if (block.type === "image") {
      output.push(withoutCacheControl(native));
      // Pi writes its own note after images it resized; that note is canonical
      // and is matched as ordinary text below, not taken as Claude Code's.
      if (isImageScaleNote(wire[cursor]) && !isImageScaleNote(canonical[blockIndex + 1])) {
        output.push(withoutCacheControl(wire[cursor++]));
      }
    } else if (block.type === "tool_result" && Array.isArray(block.content) && Array.isArray(native.content)) {
      output.push({ ...structuredClone(block), content: alignCanonicalContent(block.content, native.content, where) });
    } else {
      output.push(structuredClone(block));
    }
  }
  return output;
}

/** Replace every native user message's content with Pi's canonical content for it. */
function restoreCanonicalUserContent(messages: NativeRequestMessage[], frames: NativeFrame[]): void {
  const canonical = frames.filter((frame) => frame.type === "user");
  const native = messages.filter((message) => message.role === "user");
  if (native.length !== canonical.length) {
    throw new Error(
      `Claude Code request has ${native.length} user messages where Pi's history has ${canonical.length}`,
    );
  }
  native.forEach((message, index) => {
    const wire = Array.isArray(message.content)
      ? message.content
      : typeof message.content === "string"
        ? [{ type: "text", text: message.content }]
        : [];
    // Keep Claude Code's breakpoint on this message even if it marked a dropped block.
    const marker = (wire.findLast((block) => isBlock(block) && block.cache_control) as ContentBlock | undefined)
      ?.cache_control;
    const content = alignCanonicalContent(canonical[index]!.message.content, wire, `user message ${index}`);
    if (marker && content.length) {
      content[content.length - 1] = { ...(content.at(-1) as ContentBlock), cache_control: structuredClone(marker) };
    }
    message.content = content;
  });
}

function injectNativeSystemMessages(
  messages: NativeRequestMessage[],
  injections: NativeSystemInjection[],
): NativeRequestMessage[] {
  const byAssistant = new Map<number, NativeRequestMessage[]>();
  const trailing: NativeRequestMessage[] = [];
  for (const injection of injections) {
    const message = { role: "system", content: structuredClone(injection.content) };
    if (injection.beforeAssistant === null) trailing.push(message);
    else {
      const pending = byAssistant.get(injection.beforeAssistant) ?? [];
      pending.push(message);
      byAssistant.set(injection.beforeAssistant, pending);
    }
  }

  const output: NativeRequestMessage[] = [];
  let assistantOrdinal = 0;
  for (const message of messages) {
    if (message.role === "assistant") {
      output.push(...(byAssistant.get(assistantOrdinal) ?? []));
      byAssistant.delete(assistantOrdinal);
      assistantOrdinal += 1;
    }
    output.push(message);
  }
  if (byAssistant.size > 0) throw new Error("Claude Code request lost an assistant boundary needed by system history");
  output.push(...trailing);
  return output;
}

function normalizeLeadingSystemCache(system: unknown): void {
  if (!Array.isArray(system)) return;
  for (const block of system) {
    if (block && typeof block === "object") delete (block as Record<string, unknown>).cache_control;
  }
  const last = system.at(-1);
  if (last && typeof last === "object") {
    (last as Record<string, unknown>).cache_control = { type: "ephemeral", ttl: "1h" };
  }
}

/** Index after the system messages that follow the first user message. */
function leadingSystemEnd(messages: NativeRequestMessage[]): number {
  let end = 1;
  while (messages[end]?.role === "system") end += 1;
  return end;
}

/** The text of the system messages that follow the first user message. */
function leadingSystemText(messages: NativeRequestMessage[]): string {
  return messages
    .slice(1, leadingSystemEnd(messages))
    .map((message) => contentText(message.content))
    .join("\n");
}

const DATE_REMINDER = /^Today's date is \d{4}-\d{2}-\d{2}\.$/u;

/** The text of a block that holds only Claude Code's date reminder. */
function dateReminderText(block: unknown): string | undefined {
  const text = isBlock(block) && block.type === "text" && typeof block.text === "string" ? block.text.trim() : "";
  return DATE_REMINDER.test(text) ? text : undefined;
}

/**
 * Drop later system messages that only repeat the leading ones. Claude Code
 * appends a date reminder after the newest message when it replays a history,
 * but a warm process does not have it at that position. Kept anywhere past the
 * leading block, the copy changes the request prefix between turns and the
 * prompt cache misses.
 */
function withoutRepeatedSystemMessages(messages: NativeRequestMessage[]): NativeRequestMessage[] {
  const leadingEnd = leadingSystemEnd(messages);
  const leadingText = leadingSystemText(messages);
  return messages.filter((message, index) => {
    if (index < leadingEnd || message.role !== "system") return true;
    const text = contentText(message.content);
    return !text || !leadingText.includes(text);
  });
}

/**
 * Extract Claude Code's newest date reminder past the leading block so it can
 * be placed at the very end of the request (after Pi injections and after the
 * final cache breakpoint). Extracting before `injectNativeSystemMessages` keeps
 * Pi-authored system injections distinct from Claude Code's housekeeping.
 */
function extractTrailingDateReminder(messages: NativeRequestMessage[]): {
  messages: NativeRequestMessage[];
  trailingDateReminder?: NativeRequestMessage;
} {
  const leadingEnd = leadingSystemEnd(messages);
  const dates: string[] = [];
  const output = messages.flatMap((message, index) => {
    const blocks = typeof message.content === "string" ? [{ type: "text", text: message.content }] : message.content;
    if (index < leadingEnd || message.role !== "system" || !Array.isArray(blocks)) return [message];
    const rest = blocks.filter((block) => dateReminderText(block) === undefined);
    dates.push(...blocks.map(dateReminderText).filter((date): date is string => date !== undefined));
    if (rest.length === blocks.length) return [message];
    return rest.length ? [{ ...message, content: rest }] : [];
  });
  const newest = dates.at(-1);
  if (!newest || leadingSystemText(messages).includes(newest)) return { messages: output };
  return { messages: output, trailingDateReminder: { role: "system", content: newest } };
}

export function rewriteInitialRequest(
  body: Buffer,
  frames: NativeFrame[],
  initialSystemMessages: unknown[] | undefined,
  nativeSystemInjections?: NativeSystemInjection[],
): Buffer {
  const payload = JSON.parse(body.toString("utf8")) as {
    messages?: NativeRequestMessage[];
    system?: unknown;
  };
  let messages = payload.messages;
  const first = messages?.[0];
  // Claude Code can send the first user message with plain string content —
  // e.g. when a prompt starts with a slash-like path or pasted image path (#31).
  if (first?.role !== "user" || (typeof first.content !== "string" && !Array.isArray(first.content))) {
    throw new Error("Claude Code request is missing its initial user message");
  }
  if (messages) restoreCanonicalUserContent(messages, frames);

  if (initialSystemMessages?.length && messages) {
    const systemEnd = leadingSystemEnd(messages);
    const restored = structuredClone(initialSystemMessages) as NativeRequestMessage[];
    // Historical per-turn effort requires native replay's beta; fallback only restores reminders.
    if (!nativeSystemInjections) {
      for (const message of restored) delete message.output_config;
    }
    messages.splice(1, systemEnd - 1, ...restored);
  }
  let trailingDateReminder: NativeRequestMessage | undefined;
  if (messages) {
    const extracted = extractTrailingDateReminder(withoutRepeatedSystemMessages(messages));
    messages = extracted.messages;
    trailingDateReminder = extracted.trailingDateReminder;
    payload.messages = messages;
  }

  if (nativeSystemInjections) {
    messages = injectNativeSystemMessages(messages!, nativeSystemInjections);
    payload.messages = messages;
    normalizeLeadingSystemCache(payload.system);
  }
  if (trailingDateReminder && messages) {
    messages = [...messages, trailingDateReminder];
    payload.messages = messages;
  }
  if (initialSystemMessages?.length || nativeSystemInjections) {
    setReplayCacheBreakpoints(
      messages!,
      countCacheControl(payload.system) + countCacheControl((payload as { tools?: unknown }).tools),
      trailingDateReminder ? 1 : 0,
    );
  }

  return Buffer.from(JSON.stringify(payload));
}

const CLAUDE_PROCESS_MAX_AGE_MS = 5 * 60 * 1_000;
const MAX_CACHED_CLAUDE_PROCESSES = 2;

interface ClaudeLaunchPlan {
  env: Record<string, string>;
  fingerprint: string;
  timeoutMs: number;
}

function canonicalJson(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, child]) => child !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`)
    .join(",")}}`;
}

function digest(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

interface FrameHistoryState {
  hash: ReturnType<typeof createHash>;
  lastFrame?: NativeFrame;
}

/** Request-scoped incremental history digests; frames are immutable snapshots for one request. */
export class FrameHistoryDigest {
  private readonly histories = new WeakMap<NativeFrame[], Map<number, FrameHistoryState>>();

  hash(frames: NativeFrame[], end = frames.length): string {
    return this.finish(this.state(frames, end).hash);
  }

  append(frames: NativeFrame[], prefixEnd: number, suffix: NativeFrame[]): string {
    const hash = this.state(frames, prefixEnd).hash.copy();
    for (let index = 0; index < suffix.length; index++) {
      this.update(hash, prefixEnd + index, suffix[index]!);
    }
    return this.finish(hash);
  }

  private state(frames: NativeFrame[], end: number): FrameHistoryState {
    if (!Number.isInteger(end) || end < 0 || end > frames.length) throw new RangeError("Invalid frame history prefix");
    let byLength = this.histories.get(frames);
    if (!byLength) {
      byLength = new Map();
      this.histories.set(frames, byLength);
    }
    const exact = byLength.get(end);
    if (exact && exact.lastFrame === frames[end - 1]) return exact;

    const previous = byLength.get(end - 1);
    const canAppend = previous && previous.lastFrame === frames[end - 2];
    const hash = canAppend ? previous.hash.copy() : createHash("sha256").update("[");
    const start = canAppend ? end - 1 : 0;
    for (let index = start; index < end; index++) this.update(hash, index, frames[index]!);
    const state = { hash, lastFrame: frames[end - 1] };
    byLength.set(end, state);
    return state;
  }

  private update(hash: ReturnType<typeof createHash>, index: number, frame: NativeFrame): void {
    if (index > 0) hash.update(",");
    // Allowlist: commit() builds its frame without the replay-only `model` tag.
    hash.update(
      canonicalJson({
        type: frame.type,
        message: { role: frame.message.role, content: frame.message.content },
      }),
    );
  }

  private finish(hash: ReturnType<typeof createHash>): string {
    return hash.copy().update("]").digest("hex");
  }
}

function launchPlan(input: RunClaudeInput): ClaudeLaunchPlan {
  const timeoutMs = input.timeoutMs ?? 180_000;
  const env = processEnvironment(input.env, input.extraBody);
  return {
    env,
    timeoutMs,
    fingerprint: digest({
      command: configuredCommand(env),
      cwd: resolve(input.cwd ?? process.cwd()),
      env,
      extraBody: input.extraBody,
      manifest: input.manifest,
      model: input.model,
      systemPrompt: input.systemPrompt,
      timeoutMs,
      upstreamUrl: input.upstreamUrl ?? "https://api.anthropic.com",
    }),
  };
}

const CLOSE_TIMEOUT_MS = 5_000;
const RELAY_SETTLE_GRACE_MS = 2_000;

async function settleRelay(relay: TurnRelay, signal?: AbortSignal, graceMs = RELAY_SETTLE_GRACE_MS): Promise<void> {
  const settled = relay.settled();
  let timer: NodeJS.Timeout | undefined;
  let onAbort: (() => void) | undefined;
  const bounded = new Promise<void>((resolve) => {
    const trip = () => {
      relay.abort();
      resolve();
    };
    timer = setTimeout(trip, graceMs);
    timer.unref?.();
    if (signal) {
      if (signal.aborted) {
        trip();
        return;
      }
      onAbort = trip;
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
  try {
    await Promise.race([settled, bounded]);
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && onAbort) signal.removeEventListener("abort", onAbort);
  }
}

class ClaudeProcess {
  busy = false;
  readonly createdAt = Date.now();
  lastUsed = this.createdAt;

  private tipHash?: string;
  private expiryTimer?: NodeJS.Timeout;
  private closed = false;
  private delivered = false;
  private stderr = "";
  private killTask?: Promise<void>;

  private constructor(
    readonly fingerprint: string,
    private readonly root: string,
    private readonly child: ChildProcess,
    private readonly relay: TurnRelay,
    private readonly queue: AsyncQueue<NativeOutputEvent>,
    private readonly readTask: Promise<void>,
    private readonly exitOutcome: Promise<{ code?: number; error?: Error }>,
    private readonly timeoutMs: number,
  ) {
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => (this.stderr = (this.stderr + chunk).slice(-65_536)));
  }

  static async create(input: RunClaudeInput, plan: ClaudeLaunchPlan): Promise<ClaudeProcess> {
    input.signal?.throwIfAborted();
    const command = await readyClaudeCommand({ ...process.env, ...input.env }, input.signal);

    const root = await mkdtemp(join(tmpdir(), "pi-claude-code-"));
    const toolsPath = join(root, "tools.json");
    const settingsPath = join(root, "settings.json");
    const systemPath = join(root, "system.md");
    const inertMcpPath = fileURLToPath(new URL("./inert-mcp.mjs", import.meta.url));
    let child: ChildProcess | undefined;
    let relay: TurnRelay | undefined;

    try {
      await Promise.all([
        writeFile(toolsPath, JSON.stringify(input.manifest), "utf8"),
        writeFile(settingsPath, JSON.stringify({ env: { CLAUDE_CODE_EXTRA_BODY: JSON.stringify(input.extraBody) } }), "utf8"),
        writeFile(systemPath, input.systemPrompt, "utf8"),
      ]);

      relay = new TurnRelay(input.upstreamUrl ?? "https://api.anthropic.com", plan.timeoutMs);
      const env = { ...plan.env, ANTHROPIC_BASE_URL: await relay.start() };
      const mcp = {
        mcpServers: {
          // Standalone Pi is a Bun-compiled binary, so process.execPath is `pi`
          // itself rather than a JS runtime. BUN_BE_BUN makes it run the script
          // as Bun; Node ignores it.
          pi: { command: process.execPath, args: [inertMcpPath, toolsPath], env: { BUN_BE_BUN: "1" } },
        },
      };
      const args = [
        "-p",
        "--model",
        input.model,
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--tools",
        "",
        "--system-prompt-file",
        systemPath,
        "--settings",
        settingsPath,
        "--setting-sources",
        "",
        "--strict-mcp-config",
        "--disable-slash-commands",
        "--max-turns",
        "1",
        "--permission-mode",
        "dontAsk",
        "--no-session-persistence",
        "--mcp-config",
        JSON.stringify(mcp),
      ];

      input.signal?.throwIfAborted();
      child = trackChild(
        spawnCommand(command, args, {
          // Claude Code tells the model its process cwd. Keep transport files
          // private while exposing Pi's real working directory to the model.
          cwd: input.cwd ?? process.cwd(),
          env,
          detached: process.platform !== "win32",
          windowsHide: true,
          stdio: ["pipe", "pipe", "pipe"],
        }),
      );
      child.stdin?.on("error", () => undefined);
      const queue = new AsyncQueue<NativeOutputEvent>();
      const reader = createInterface({ input: child.stdout!, crlfDelay: Infinity });
      const readTask = (async () => {
        try {
          for await (const line of reader) {
            if (!line.trim()) continue;
            try {
              queue.push(JSON.parse(line) as NativeOutputEvent);
            } catch (error) {
              throw new Error(`Invalid Claude Code stream-json output: ${line.slice(0, 300)}`, { cause: error });
            }
          }
          queue.end();
        } catch (error) {
          queue.end(error instanceof Error ? error : new Error(String(error)));
        }
      })();
      const exitOutcome = childExit(child).then(
        (code) => ({ code }),
        (error: unknown) => ({ error: error instanceof Error ? error : new Error(String(error)) }),
      );
      return new ClaudeProcess(plan.fingerprint, root, child, relay, queue, readTask, exitOutcome, plan.timeoutMs);
    } catch (error) {
      relay?.abort();
      if (child) await killProcessTree(child);
      await relay?.close();
      await rm(root, { recursive: true, force: true });
      throw error;
    }
  }

  isAlive(): boolean {
    return !this.closed && this.child.exitCode === null && !!this.child.stdin?.writable;
  }

  isExpired(now = Date.now()): boolean {
    return now - this.createdAt >= CLAUDE_PROCESS_MAX_AGE_MS;
  }

  canContinue(input: RunClaudeInput, history: FrameHistoryDigest): boolean {
    if (!this.tipHash || input.frames.length === 0) return false;
    return history.hash(input.frames, input.frames.length - 1) === this.tipHash;
  }

  clearExpiryTimer(): void {
    if (this.expiryTimer) clearTimeout(this.expiryTimer);
    this.expiryTimer = undefined;
  }

  /** Mark the worker idle and schedule its close for the end of its lifetime. */
  armExpiryTimer(expire: () => void): void {
    this.clearExpiryTimer();
    this.lastUsed = Date.now();
    const remainingLifetime = CLAUDE_PROCESS_MAX_AGE_MS - (this.lastUsed - this.createdAt);
    this.expiryTimer = setTimeout(expire, Math.max(0, remainingLifetime));
    this.expiryTimer.unref?.();
  }

  commit(input: RunClaudeInput, message: NativeMessage, history: FrameHistoryDigest): boolean {
    // Claude Code executes MCP calls internally before emitting its max-turns
    // result. Our inert MCP response is therefore part of its hidden history,
    // while Pi will append the real tool result. That state is not a faithful
    // continuation and must be discarded; the next request replays from Pi.
    if (message.content.some((block) => block.type === "tool_use")) {
      this.tipHash = undefined;
      return false;
    }
    const assistant: NativeFrame = {
      type: "assistant",
      message: { role: "assistant", content: message.content },
    };
    const prefixEnd = Math.max(0, input.frames.length - 1);
    const lastFrame = input.frames.at(-1);
    this.tipHash = history.append(input.frames, prefixEnd, lastFrame ? [lastFrame, assistant] : [assistant]);
    return true;
  }

  /** True once the current turn streamed output or reached the upstream API. */
  get startedOutput(): boolean {
    return this.delivered || this.relay.used;
  }

  async run(input: RunClaudeInput, continuation: boolean): Promise<RunClaudeOutput> {
    if (!this.isAlive()) throw new Error("Claude Code process is no longer available");
    input.signal?.throwIfAborted();

    let sawMessageStop = false;
    let notifiedResponse = false;
    this.delivered = false;
    const notifyResponseOnce = async (info: TurnRelayResponseInfo): Promise<void> => {
      if (notifiedResponse) return;
      notifiedResponse = true;
      await input.onResponse?.(info);
    };
    const deliver = (event: AnthropicStreamEvent) => {
      this.delivered = true;
      if (event.type === "message_stop") sawMessageStop = true;
      input.onEvent?.(event);
    };
    this.relay.beginTurn(
      deliver,
      (body) => rewriteInitialRequest(body, input.frames, input.initialSystemMessages, input.nativeSystemInjections),
      input.betas,
      notifyResponseOnce,
    );

    const abort = () => {
      this.relay.abort();
      this.closeNow();
    };
    input.signal?.addEventListener("abort", abort, { once: true });
    const assistants: NativeMessage[] = [];
    let result: NativeResult | undefined;
    let nativeError: string | undefined;
    let turnUuid: string | undefined;
    let rateLimit: RateLimitInfo | undefined;
    let overageRateLimit: RateLimitInfo | undefined;
    let refusal: NativeRefusalEvent | undefined;

    try {
      await input.onStart?.();
      input.signal?.throwIfAborted();
      const frames = continuation ? input.frames.slice(-1) : input.frames;
      for (const frame of frames) {
        const uuid = await writeFrame(this.child, frame, input.signal);
        if (frame.shouldQuery === false) {
          for (;;) {
            const event = await this.queue.next(input.signal, this.timeoutMs);
            if (!event) throw await this.exitError("Claude Code exited before acknowledging history replay");
            if (event.type === "result") {
              if (event.num_turns !== 0 || event.is_error) {
                throw new Error("Claude Code rejected zero-turn history replay");
              }
              break;
            }
          }
        } else {
          turnUuid = uuid;
        }
      }

      for (;;) {
        const event = await this.queue.next(input.signal, this.timeoutMs);
        if (!event) throw await this.exitError("Claude Code exited before completing its response");
        if (event.type === "assistant") {
          const error = nativeErrorText(event);
          if (error !== undefined) nativeError = error;
          else assistants.push(event.message);
        } else if (event.type === "result") {
          // A late result from an earlier turn may still sit in the queue.
          if (turnUuid && resultIsForAnotherMessage(event, turnUuid)) continue;
          result = event;
          break;
        } else if (event.type === "rate_limit_event") {
          if (event.rate_limit_info && typeof event.rate_limit_info === "object") {
            rateLimit = event.rate_limit_info;
            if (isUsingUsageCredits(event.rate_limit_info)) overageRateLimit = event.rate_limit_info;
          }
        } else if (
          event.type === "system" &&
          (event.subtype === "model_refusal_no_fallback" || event.subtype === "model_refusal_fallback")
        ) {
          refusal = event;
        } else if (event.type === "stream_event" && !this.relay.used) {
          if (!notifiedResponse) await notifyResponseOnce({ status: 0, headers: {} });
          deliver(event.event);
        }
      }
      await settleRelay(this.relay, input.signal);
      input.signal?.throwIfAborted();
      if (!this.relay.used && !notifiedResponse) {
        await notifyResponseOnce({ status: 0, headers: {} });
      }

      // Enforce the usage-credit billing guard before classifying any stream or
      // server error as retryable, so Pi never retries a turn that already drew
      // from pay-as-you-go usage credits.
      const chargedOverage = overageRateLimit ?? (isUsingUsageCredits(rateLimit) ? rateLimit : undefined);
      if (chargedOverage && !usageCreditsAllowed({ ...process.env, ...input.env })) {
        throw usageCreditsChargeError(chargedOverage);
      }

      let message: NativeMessage | undefined;
      if (this.relay.used) {
        if (this.relay.status !== 200 || !this.relay.capture.complete || !this.relay.capture.message) {
          let detail = `status ${this.relay.status ?? "unknown"}, capture ${this.relay.capture.complete ? "complete" : "incomplete"}`;
          if (this.relay.failure) detail += `, relay failure ${this.relay.failure}`;
          if (this.relay.denied) detail += `, native retries denied ${this.relay.denied}`;
          const upstreamError = this.relay.errorText();
          if (upstreamError) detail += `, upstream said: ${upstreamError.slice(0, 500)}`;
          // A rejected plan limit lifts at a known time; say when so retry tooling waits for it.
          const resetIn =
            rateLimit?.status === "rejected" && typeof rateLimit.resetsAt === "number"
              ? Math.ceil(rateLimit.resetsAt - Date.now() / 1000)
              : 0;
          if (resetIn > 0) detail += `, retry after ${resetIn}s`;
          // Claude Code's native retries are off, so Pi's retry classifier is the
          // only retry left. Word transient failures so it recognizes them.
          if (this.relay.status === 200 && !this.relay.capture.complete && !upstreamError) {
            // A dropped stream with no upstream error is a transport failure.
            const failure = this.relay.capture.incompleteToolCall
              ? "upstream request failed with an incomplete tool call after message_stop"
              : "upstream stream ended before message_stop";
            throw new Error(`Claude Code ${failure} (${detail})`);
          }
          if (this.relay.status === undefined && this.relay.upstreamFailed) {
            // The connection to Anthropic failed before any response status.
            throw new Error(`Claude Code upstream connection lost before a response (${detail})`);
          }
          const streamErrorType = this.relay.capture.errorType;
          if (
            (this.relay.status !== undefined && this.relay.status >= 500) ||
            (streamErrorType !== undefined && SERVER_STREAM_ERROR_TYPES.has(streamErrorType))
          ) {
            // 5xx such as 529 (overloaded) are transient regardless of the body, and so
            // is the same failure reported as an error event in a 200 stream.
            throw new Error(`Claude Code upstream server error (${detail})`);
          }
          throw new Error(`Incomplete Claude Code upstream response (${detail})`);
        }
        message = this.relay.capture.message;
        sawMessageStop = true;
      } else {
        message = assistants.at(-1);
      }

      // Native error assistants are not collected; report their text instead of "Incomplete".
      if (!message && nativeError) throw new Error(`Claude Code API error: ${nativeError}`);
      if (!message || !sawMessageStop || !result) {
        throw new Error(
          `Incomplete Claude Code response: assistant, message_stop and one result required${this.stderr ? ` (${this.stderr.trim().slice(-500)})` : ""}`,
        );
      }

      const nativeFailureHandled = this.relay.denied > 0 || message.stop_reason === "refusal";
      if (nativeError && !nativeFailureHandled) throw new Error(`Claude Code API error: ${nativeError}`);
      const hasTools = message.content.some((block) => block.type === "tool_use");
      const maxTurnsBoundary = hasTools && result.subtype === "error_max_turns";
      if (!maxTurnsBoundary && !nativeFailureHandled && (result.is_error || result.subtype !== "success")) {
        throw new Error(`Claude Code request failed: ${result.subtype ?? "unknown result"}`);
      }

      const usage = message.usage ?? result.usage;
      if (!usage || typeof usage.input_tokens !== "number" || typeof usage.output_tokens !== "number") {
        throw new Error("Claude Code response did not include complete token usage");
      }

      // The response is already charged at this point, but stopping here keeps
      // Pi's agent loop from issuing more requests against usage credits.
      if (isUsingUsageCredits(rateLimit) && !usageCreditsAllowed({ ...process.env, ...input.env })) {
        throw usageCreditsChargeError(rateLimit!);
      }

      return {
        message,
        result,
        usage,
        exitCode: this.child.exitCode ?? 0,
        relay: {
          upstreamRequests: Number(this.relay.used),
          blockedRequests: this.relay.denied,
          requestId: this.relay.requestId,
        },
        initialSystemMessages:
          input.initialSystemMessages ?? deriveInitialSystemMessages(this.relay.originalRequestBody),
        rateLimit,
        refusal,
      };
    } finally {
      input.signal?.removeEventListener("abort", abort);
      this.queue.disarm();
      this.relay.finishTurn();
    }
  }

  async close(): Promise<void> {
    this.closeNow();
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, CLOSE_TIMEOUT_MS);
      timer.unref?.();
    });
    try {
      await Promise.race([
        Promise.allSettled([this.killTask, this.readTask, this.exitOutcome, this.relay.close()]),
        deadline,
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
    try {
      await rm(this.root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // Best-effort temp cleanup. On Windows a just-killed child can still hold a file (EBUSY/EPERM); close() is
      // reached from fire-and-forget paths (idle expiry, session cleanup) where a rejection would end pi.
    }
  }

  private closeNow(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearExpiryTimer();
    this.relay.abort();
    if (this.child.exitCode === null || process.platform === "win32") {
      this.killTask = killProcessTree(this.child);
    } else {
      destroyChildStdio(this.child);
    }
  }

  private async exitError(fallback: string): Promise<Error> {
    const outcome = await this.exitOutcome;
    if (outcome.error) return outcome.error;
    const detail = this.stderr.trim().slice(-500);
    return new Error(`${fallback} (exit ${outcome.code ?? "unknown"}${detail ? `: ${detail}` : ""})`);
  }
}

interface AcquiredProcess {
  worker: ClaudeProcess;
  retained: boolean;
  continuation: boolean;
  sessionId?: string;
}

interface ProcessReservation {
  cancelled: boolean;
  worker?: ClaudeProcess;
  settled: Promise<void>;
  complete(worker?: ClaudeProcess): void;
}

function createProcessReservation(): ProcessReservation {
  let settle!: () => void;
  const settled = new Promise<void>((resolve) => (settle = resolve));
  const reservation: ProcessReservation = {
    cancelled: false,
    settled,
    complete: (worker) => {
      reservation.worker = worker;
      settle();
    },
  };
  return reservation;
}

const processCache = new Map<string, ClaudeProcess>();
const processReservations = new Map<string, ProcessReservation>();
let managerTail: Promise<void> = Promise.resolve();

async function withManagerLock<T>(operation: () => Promise<T> | T): Promise<T> {
  const previous = managerTail;
  let release!: () => void;
  managerTail = new Promise<void>((resolve) => (release = resolve));
  await previous;
  try {
    return await operation();
  } finally {
    release();
  }
}

async function expireProcess(sessionId: string, worker: ClaudeProcess): Promise<void> {
  const expired = await withManagerLock(() => {
    if (processCache.get(sessionId) !== worker || worker.busy || !worker.isExpired()) return false;
    processCache.delete(sessionId);
    return true;
  });
  if (expired) await worker.close();
}

/** Drop a worker from the warm cache (if it is still there) and close it. */
async function discardProcess(acquired: AcquiredProcess): Promise<void> {
  const { sessionId, worker } = acquired;
  if (sessionId && processCache.get(sessionId) === worker) {
    await withManagerLock(() => {
      if (processCache.get(sessionId) === worker) processCache.delete(sessionId);
    });
  }
  await worker.close();
}

function takeIdleCacheVictim(): ClaudeProcess | undefined {
  const victim = [...processCache.entries()]
    .filter(([, worker]) => !worker.busy)
    .sort((left, right) => left[1].lastUsed - right[1].lastUsed)[0];
  if (victim) processCache.delete(victim[0]);
  return victim?.[1];
}

async function acquireProcess(
  input: RunClaudeInput,
  plan: ClaudeLaunchPlan,
  history: FrameHistoryDigest,
): Promise<AcquiredProcess> {
  const sessionId = input.sessionId;
  let reservation: ProcessReservation | undefined;
  let retain = false;
  const staleWorkers: ClaudeProcess[] = [];

  const existing = await withManagerLock(() => {
    const cached = sessionId ? processCache.get(sessionId) : undefined;
    if (cached && !cached.busy) {
      cached.clearExpiryTimer();
      if (
        cached.isAlive() &&
        !cached.isExpired() &&
        cached.fingerprint === plan.fingerprint &&
        cached.canContinue(input, history)
      ) {
        cached.busy = true;
        return { worker: cached, retained: true, continuation: true, sessionId };
      }
      processCache.delete(sessionId!);
      staleWorkers.push(cached);
    }

    // Reserve cache ownership before any await. A concurrent request for the
    // same session gets a one-shot worker and cannot mutate this conversation.
    retain = !!sessionId && !cached?.busy && !processReservations.has(sessionId);
    if (retain) {
      reservation = createProcessReservation();
      processReservations.set(sessionId!, reservation);
    }
    return undefined;
  });
  if (existing) return existing;

  let worker: ClaudeProcess;
  try {
    await Promise.all(staleWorkers.map((worker) => worker.close()));
    // Authentication, temporary files, relay startup and process creation are
    // deliberately outside the global manager mutex.
    worker = await ClaudeProcess.create(input, plan);
  } catch (error) {
    if (sessionId && reservation) {
      await withManagerLock(() => {
        if (processReservations.get(sessionId) === reservation) processReservations.delete(sessionId);
      });
      reservation.complete();
    }
    throw error;
  }

  worker.busy = true;
  let cancelled = false;
  const evictedWorkers: ClaudeProcess[] = [];
  const retained = await withManagerLock(() => {
    if (reservation?.cancelled) {
      cancelled = true;
      if (sessionId && processReservations.get(sessionId) === reservation) processReservations.delete(sessionId);
      return false;
    }
    const ownsReservation =
      !!sessionId &&
      !!reservation &&
      !reservation.cancelled &&
      processReservations.get(sessionId) === reservation;
    if (sessionId && ownsReservation) processReservations.delete(sessionId);
    if (!retain || !ownsReservation) return false;

    while (processCache.size >= MAX_CACHED_CLAUDE_PROCESSES) {
      const victim = takeIdleCacheVictim();
      if (!victim) break;
      evictedWorkers.push(victim);
    }
    if (processCache.size >= MAX_CACHED_CLAUDE_PROCESSES) return false;
    processCache.set(sessionId!, worker);
    return true;
  });
  if (cancelled) {
    reservation?.complete(worker);
    await worker.close();
    throw input.signal?.aborted
      ? (input.signal.reason ?? new DOMException("Claude Code request aborted", "AbortError"))
      : new Error("Claude Code process closed during startup");
  }
  reservation?.complete(worker);
  try {
    await Promise.all(evictedWorkers.map((worker) => worker.close()));
  } catch (error) {
    await Promise.allSettled([discardProcess({ worker, retained, continuation: false, sessionId })]);
    throw error;
  }
  return { worker, retained, continuation: false, sessionId };
}

/** Close warm Claude processes for one Pi session, or all sessions. */
export async function closeClaudeProcesses(sessionId?: string): Promise<void> {
  const { workers, reservations } = await withManagerLock(() => {
    const reservations = sessionId
      ? [processReservations.get(sessionId)].filter((value): value is ProcessReservation => !!value)
      : [...processReservations.values()];
    for (const reservation of reservations) reservation.cancelled = true;
    if (sessionId) {
      const worker = processCache.get(sessionId);
      processCache.delete(sessionId);
      processReservations.delete(sessionId);
      return { workers: worker ? [worker] : [], reservations };
    }
    const workers = [...processCache.values()];
    processCache.clear();
    processReservations.clear();
    return { workers, reservations };
  });
  await Promise.allSettled([
    ...workers.map((worker) => worker.close()),
    ...reservations.map(async (reservation) => {
      await reservation.settled;
      await reservation.worker?.close();
    }),
  ]);
  if (!sessionId) {
    await Promise.allSettled([...activeChildren].map((child) => killProcessTree(child)));
    syncExitHandler();
  }
}

/** Test/debug visibility without exposing child processes themselves. */
export function cachedClaudeProcessCount(): number {
  return processCache.size;
}

let unregisterSessionCleanup: (() => void) | undefined;

/**
 * Register Pi's per-session resource cleanup callback and return an idempotent
 * disposer. Re-registering replaces any prior registration from this module so
 * `/reload` never accumulates leaked global callbacks.
 */
export function registerClaudeProcessCleanup(): () => void {
  unregisterSessionCleanup?.();
  const unregister = registerSessionResourceCleanup((sessionId) => {
    void closeClaudeProcesses(sessionId);
  });
  unregisterSessionCleanup = unregister;
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    unregister();
    if (unregisterSessionCleanup === unregister) unregisterSessionCleanup = undefined;
    syncExitHandler();
  };
}

export async function runClaudeRequest(input: RunClaudeInput): Promise<RunClaudeOutput> {
  input.signal?.throwIfAborted();
  const plan = launchPlan(input);
  const history = new FrameHistoryDigest();
  const acquired = await acquireProcess(input, plan, history);
  try {
    const output = await acquired.worker.run(input, acquired.continuation);
    const stable = acquired.worker.commit(input, output.message, history);
    if (
      stable &&
      acquired.retained &&
      acquired.sessionId &&
      processCache.get(acquired.sessionId) === acquired.worker
    ) {
      acquired.worker.busy = false;
      acquired.worker.armExpiryTimer(() => {
        void expireProcess(acquired.sessionId!, acquired.worker);
      });
    } else {
      await discardProcess(acquired);
    }
    return output;
  } catch (error) {
    await discardProcess(acquired);
    // A warm process can hold stale hidden state. If it failed before streaming
    // or reaching the API, nothing was shown or charged, so replay once on a fresh process.
    if (acquired.continuation && !acquired.worker.startedOutput && !input.signal?.aborted) {
      return runClaudeRequest(input);
    }
    throw error;
  }
}
