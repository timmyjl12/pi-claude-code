import type { Model } from "@earendil-works/pi-ai";
import { getBuiltinModels } from "@earendil-works/pi-ai/providers/all";

export const PROVIDER_ID = "claude-code";
export const API_ID = "claude-code-stream-json";

export type ClaudeCodeModel = Model<typeof API_ID>;
type AdaptiveEffort = "low" | "medium" | "high" | "xhigh" | "max";

export interface DiscoveredClaudeModel {
  value: string;
  resolvedModel?: string;
  displayName: string;
  description: string;
  supportsEffort?: boolean;
  supportedEffortLevels?: Array<"low" | "medium" | "high" | "xhigh" | "max">;
  supportsAdaptiveThinking?: boolean;
  supportsFastMode?: boolean;
  supportsAutoMode?: boolean;
  /** Reported by newer Claude Code versions: whether `thinking: { type: "disabled" }` is accepted. */
  supportsThinkingOff?: boolean;
  /** Exact route for a static fallback row whose display value is a moving alias. */
  nativeRoute?: string;
}

// Pi exposes providers/all to extensions, but not individual generated model files.
const BUILTIN_ANTHROPIC_MODELS: Record<string, Model<"anthropic-messages">> = Object.fromEntries(
  getBuiltinModels("anthropic").map((model) => [model.id, model]),
);
const NATIVE_ROUTE_BY_ID = new Map<string, string>();
const EFFORT_LEVELS_BY_ID = new Map<string, AdaptiveEffort[]>();
const NATIVE_TOOL_CHANGES_BY_ID = new Map<string, boolean>();
const ADAPTIVE_THINKING_BY_ID = new Map<string, boolean>();
const DISABLED_THINKING_BY_ID = new Map<string, boolean>();

const FALLBACK_DISCOVERY: DiscoveredClaudeModel[] = [
  {
    value: "default",
    resolvedModel: "claude-opus-5-5",
    nativeRoute: "default",
    displayName: "Default (recommended)",
    description: "Opus 5.5 · Best for everyday, complex tasks",
    supportsEffort: true,
    supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
    supportsAdaptiveThinking: true,
    supportsFastMode: true,
    supportsAutoMode: true,
    supportsThinkingOff: false,
  },
  {
    value: "opus",
    resolvedModel: "claude-opus-5-5",
    nativeRoute: "claude-opus-5-5",
    displayName: "Opus 5.5",
    description: "For complex work and everyday tasks",
    supportsEffort: true,
    supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
    supportsAdaptiveThinking: true,
    supportsFastMode: true,
    supportsAutoMode: true,
    supportsThinkingOff: false,
  },
  {
    value: "fable",
    resolvedModel: "claude-fable-5-2",
    nativeRoute: "claude-fable-5-2",
    displayName: "Fable 5.2",
    description: "For your toughest challenges",
    supportsEffort: true,
    supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
    supportsAdaptiveThinking: true,
    supportsFastMode: true,
    supportsAutoMode: true,
    supportsThinkingOff: false,
  },
  {
    value: "claude-fable-5-1",
    resolvedModel: "claude-fable-5-1",
    displayName: "Fable 5.1",
    description: "Most capable for your hardest and longest-running tasks",
    supportsEffort: true,
    supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
    supportsAdaptiveThinking: true,
    supportsAutoMode: true,
    supportsThinkingOff: false,
  },
  {
    value: "sonnet",
    resolvedModel: "claude-sonnet-5-5",
    nativeRoute: "claude-sonnet-5-5",
    displayName: "Sonnet 5.5",
    description: "Most efficient for simpler tasks",
    supportsEffort: true,
    supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
    supportsAdaptiveThinking: true,
    supportsAutoMode: true,
    supportsThinkingOff: false,
  },
  {
    value: "haiku",
    resolvedModel: "claude-haiku-5-5",
    nativeRoute: "claude-haiku-5-5",
    displayName: "Haiku 5.5",
    description: "Fastest for quick answers",
    supportsEffort: true,
    supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
    supportsAdaptiveThinking: true,
    supportsAutoMode: true,
    supportsThinkingOff: false,
  },
  {
    value: "claude-sonnet-5",
    resolvedModel: "claude-sonnet-5",
    displayName: "Sonnet 5",
    description: "Efficient for routine tasks",
    supportsEffort: true,
    supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
    supportsAdaptiveThinking: true,
    supportsAutoMode: true,
    supportsThinkingOff: true,
  },
  {
    value: "claude-haiku-4-5-20251001",
    resolvedModel: "claude-haiku-4-5-20251001",
    displayName: "Haiku 4.5",
    description: "Fastest for quick answers",
    supportsThinkingOff: true,
  },
];

const ALIASES: Record<string, string> = {
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
  "claude-haiku-4-5": "claude-haiku-4-5-20251001",
  opus: "claude-opus-5-5",
  fable: "claude-fable-5-2",
};

const ZERO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/**
 * The newest built-in model of the same family and major version that precedes `id`, for example
 * `claude-fable-5-1` for `claude-fable-5-2`. Claude Code can offer a point release before Pi's
 * catalog lists it; its predecessor is a far better capability estimate than generic defaults.
 */
function precedingBuiltin(id: string): Model<"anthropic-messages"> | undefined {
  const match = /^(claude-[a-z]+-\d+)-(\d{1,2})$/u.exec(id);
  if (!match) return undefined;
  const family = match[1]!;
  const minor = Number(match[2]);
  let best: { minor: number; model: Model<"anthropic-messages"> } | undefined;
  for (const [candidateId, model] of Object.entries(BUILTIN_ANTHROPIC_MODELS)) {
    let candidateMinor: number;
    if (candidateId === family) candidateMinor = 0;
    else {
      const candidate = /^(claude-[a-z]+-\d+)-(\d{1,2})$/u.exec(candidateId);
      if (candidate?.[1] !== family) continue;
      candidateMinor = Number(candidate[2]);
    }
    if (candidateMinor < minor && (!best || candidateMinor > best.minor)) best = { minor: candidateMinor, model };
  }
  return best?.model;
}

function withoutContextSuffix(model: string): string {
  return model.replace(/\[1m\]$/u, "");
}

function withAdvertisedContextSuffix(value: string, resolved: string): string {
  return value.endsWith("[1m]") && !resolved.endsWith("[1m]") ? `${resolved}[1m]` : resolved;
}

function canonicalModelId(info: DiscoveredClaudeModel): string {
  if (info.value === "default") return "default";
  const resolved = info.resolvedModel || ALIASES[withoutContextSuffix(info.value)] || info.value;
  return withAdvertisedContextSuffix(info.value, resolved);
}

function fallbackModel(info: DiscoveredClaudeModel, id: string): ClaudeCodeModel {
  return {
    id,
    name: `${info.displayName} (Claude Code)`,
    api: API_ID,
    provider: PROVIDER_ID,
    baseUrl: "process://claude-code",
    reasoning: info.supportsAdaptiveThinking === true || info.supportsEffort === true,
    input: ["text", "image"],
    cost: { ...ZERO_COST },
    contextWindow:
      /\b1M context\b/iu.test(info.description) || /\[1m\]$/u.test(info.value) || /\[1m\]$/u.test(info.resolvedModel ?? "")
        ? 1_000_000
        : 200_000,
    maxTokens: 64_000,
  };
}

function fromBuiltin(info: DiscoveredClaudeModel, id: string, builtin: Model<"anthropic-messages">): ClaudeCodeModel {
  const {
    api: _api,
    provider: _provider,
    baseUrl: _baseUrl,
    compat: _compat,
    ...metadata
  } = builtin;
  return {
    ...metadata,
    id,
    name: id === "default" ? `Default (${builtin.name})` : builtin.name,
    api: API_ID,
    provider: PROVIDER_ID,
    baseUrl: "process://claude-code",
  };
}

/** Limits and capabilities of the preceding release; pricing is not assumed to carry over. */
function fromPredecessor(
  info: DiscoveredClaudeModel,
  id: string,
  predecessor: Model<"anthropic-messages">,
): ClaudeCodeModel {
  return {
    ...fromBuiltin(info, id, predecessor),
    name: `${info.displayName} (Claude Code)`,
    cost: { ...ZERO_COST },
  };
}

const EFFORT_LEVELS: readonly AdaptiveEffort[] = ["low", "medium", "high", "xhigh", "max"];

function applyDiscoveredThinking(
  model: ClaudeCodeModel,
  info: DiscoveredClaudeModel,
  canDisableThinking: boolean,
): ClaudeCodeModel {
  const thinkingLevelMap: NonNullable<ClaudeCodeModel["thinkingLevelMap"]> = { ...model.thinkingLevelMap };
  if (canDisableThinking) delete thinkingLevelMap.off;
  else thinkingLevelMap.off = null;

  if (info.supportsAdaptiveThinking !== true || info.supportsEffort === false) {
    for (const level of ["minimal", ...EFFORT_LEVELS] as const) thinkingLevelMap[level] = null;
  } else if (info.supportedEffortLevels) {
    for (const level of EFFORT_LEVELS) {
      thinkingLevelMap[level] = info.supportedEffortLevels.includes(level) ? level : null;
    }
    if (!info.supportedEffortLevels.includes("low")) thinkingLevelMap.minimal = null;
  }
  return Object.keys(thinkingLevelMap).length > 0 ? { ...model, thinkingLevelMap } : model;
}

/** Convert a Claude Code catalog row into Pi's built-in Anthropic naming and pricing. */
export function modelFromDiscovery(info: DiscoveredClaudeModel): ClaudeCodeModel {
  const id = canonicalModelId(info);
  const builtinId = withoutContextSuffix(id === "default" ? info.resolvedModel || "" : id);
  const builtin = BUILTIN_ANTHROPIC_MODELS[builtinId];
  const predecessor = builtin ? undefined : precedingBuiltin(builtinId);
  const known = builtin ?? predecessor;
  const contextVariant =
    info.value.endsWith("[1m]") || info.resolvedModel?.endsWith("[1m]") || info.nativeRoute?.endsWith("[1m]");
  const nativeRoute = info.nativeRoute ?? (id === "default" ? "default" : info.resolvedModel ?? id);
  if (id === "default") {
    NATIVE_ROUTE_BY_ID.set(id, "default");
  } else {
    const baseId = withoutContextSuffix(id);
    const baseRoute = withoutContextSuffix(nativeRoute);
    NATIVE_ROUTE_BY_ID.set(baseId, baseRoute);
    if (contextVariant) NATIVE_ROUTE_BY_ID.set(`${baseId}[1m]`, `${baseRoute}[1m]`);
  }
  if (info.supportsAdaptiveThinking !== true || info.supportsEffort === false) EFFORT_LEVELS_BY_ID.set(id, []);
  else if (info.supportedEffortLevels) EFFORT_LEVELS_BY_ID.set(id, [...info.supportedEffortLevels]);
  else EFFORT_LEVELS_BY_ID.delete(id);
  NATIVE_TOOL_CHANGES_BY_ID.set(id, known?.compat?.supportsMidConvoToolChanges === true);
  ADAPTIVE_THINKING_BY_ID.set(id, info.supportsAdaptiveThinking === true);
  DISABLED_THINKING_BY_ID.set(
    id,
    // Pi marks models that reject `thinking.type: disabled` with `off: null`. Unknown
    // adaptive models are assumed to be newer and therefore unable to disable thinking.
    // Claude Code's own answer, when it gives one, is authoritative for the installed version.
    info.supportsThinkingOff ??
      (known ? known.thinkingLevelMap?.off !== null : info.supportsAdaptiveThinking !== true),
  );
  const model = builtin
    ? fromBuiltin(info, id, builtin)
    : predecessor
      ? fromPredecessor(info, id, predecessor)
      : fallbackModel(info, id);
  const contextualModel = contextVariant && id !== "default" ? { ...model, contextWindow: 1_000_000 } : model;
  return applyDiscoveredThinking(contextualModel, info, supportsDisabledThinking(id));
}

export const CLAUDE_CODE_MODELS: ClaudeCodeModel[] = FALLBACK_DISCOVERY.map(modelFromDiscovery);

export function nativeModel(model: string): string {
  const direct = NATIVE_ROUTE_BY_ID.get(model);
  if (direct) return direct;
  if (model === "default") return model;
  const canonical = canonicalRoute(model);
  return model.endsWith("[1m]") ? `${canonical}[1m]` : canonical;
}

function canonicalRoute(model: string): string {
  const withoutSuffix = withoutContextSuffix(model);
  return ALIASES[withoutSuffix] ?? withoutSuffix;
}

function discoveredEffortLevels(model: string): readonly AdaptiveEffort[] | undefined {
  const canonical = canonicalRoute(model);
  return EFFORT_LEVELS_BY_ID.get(model) ?? EFFORT_LEVELS_BY_ID.get(canonical);
}

export function defaultAdaptiveEffort(model: string): AdaptiveEffort | undefined {
  const levels = discoveredEffortLevels(model);
  return levels ? levels[0] : "low";
}

export function requestedAdaptiveEffort(model: string, requested: "minimal" | AdaptiveEffort): AdaptiveEffort {
  const effort = requested === "minimal" ? "low" : requested;
  const levels = discoveredEffortLevels(model);
  if (levels && !levels.includes(effort)) {
    throw new Error(`Claude Code model ${model} does not support ${effort} effort`);
  }
  return effort;
}

/** Whether Claude Code reports adaptive thinking for this model. Unknown models are assumed to support it. */
export function supportsAdaptiveThinking(model: string): boolean {
  const canonical = canonicalRoute(model);
  return ADAPTIVE_THINKING_BY_ID.get(model) ?? ADAPTIVE_THINKING_BY_ID.get(canonical) ?? true;
}

/** Whether the API accepts `thinking: { type: "disabled" }` for this model. */
export function supportsDisabledThinking(model: string): boolean {
  const canonical = canonicalRoute(model);
  const known = DISABLED_THINKING_BY_ID.get(model) ?? DISABLED_THINKING_BY_ID.get(canonical);
  if (known !== undefined) return known;
  const builtin = BUILTIN_ANTHROPIC_MODELS[canonical];
  return builtin ? builtin.thinkingLevelMap?.off !== null : !supportsAdaptiveThinking(model);
}

/** Whether Anthropic currently accepts native mid-conversation tool blocks for this route. */
export function supportsNativeToolChanges(model: string): boolean {
  const canonical = canonicalRoute(model);
  return (
    NATIVE_TOOL_CHANGES_BY_ID.get(model) ??
    NATIVE_TOOL_CHANGES_BY_ID.get(canonical) ??
    BUILTIN_ANTHROPIC_MODELS[canonical]?.compat?.supportsMidConvoToolChanges === true
  );
}

export function modelForDiscoveredRoute(route: string, label?: string): ClaudeCodeModel | undefined {
  const resolved = ALIASES[withoutContextSuffix(route)] ?? route;
  const canonical = withAdvertisedContextSuffix(route, resolved);
  const known = CLAUDE_CODE_MODELS.find((model) => model.id === canonical);
  return known ? { ...known, name: label ? `${label} (Claude Code)` : known.name } : undefined;
}
