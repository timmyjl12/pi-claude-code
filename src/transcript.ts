import { createHash } from "node:crypto";
import {
  getDeclaredTools,
  getInitialSystemMessage,
  hasToolRedefinitions,
  renderSystemMessageUpdate,
  type AssistantMessage,
  type ImageContent,
  type Message,
  type Model,
  type SimpleStreamOptions,
  type SystemMessage,
  type TextContent,
  type Tool,
  type ToolResultMessage,
} from "@earendil-works/pi-ai";
import {
  defaultAdaptiveEffort,
  requestedAdaptiveEffort,
  supportsAdaptiveThinking,
  supportsDisabledThinking,
} from "./model-catalog.ts";
import type { NativeContentBlock, NativeFrame, NativeMessage } from "./native-types.ts";

export const TOOL_PREFIX = "mcp__pi__";
/** Anthropic tool names must match `^[a-zA-Z0-9_-]{1,64}$`; the prefix leaves 55 for the Pi name. */
const MAX_NATIVE_TOOL_NAME = 64;
const MAX_TOOL_SUFFIX = MAX_NATIVE_TOOL_NAME - TOOL_PREFIX.length;
const TOOL_ALIAS_HASH_LENGTH = 8;

/**
 * Name Claude Code sees for a Pi tool, without the `mcp__pi__` prefix. Valid names that fit pass
 * through unchanged; longer or non-ASCII names get a deterministic `<sanitized head>_<hash>` alias, so
 * the same Pi name always maps to the same alias across turns and replayed history.
 */
export function nativeToolSuffix(name: string): string {
  if (/^[A-Za-z0-9_-]+$/u.test(name) && name.length <= MAX_TOOL_SUFFIX) return name;
  const hash = createHash("sha256").update(name, "utf8").digest("hex").slice(0, TOOL_ALIAS_HASH_LENGTH);
  const head = name.replace(/[^A-Za-z0-9_-]/gu, "_").slice(0, MAX_TOOL_SUFFIX - TOOL_ALIAS_HASH_LENGTH - 1);
  return `${head}_${hash}`;
}

export function nativeToolName(name: string): string {
  return `${TOOL_PREFIX}${nativeToolSuffix(name)}`;
}

/** Map native (prefixed) names back to Pi names for every tool the transcript declares. */
export function nativeToolNameMap(tools: readonly Tool[]): Map<string, string> {
  return new Map(tools.map((tool) => [nativeToolName(tool.name), tool.name]));
}
export const NATIVE_REPLAY_DIAGNOSTIC = "claude-code.native-assistant.v1";
export const NATIVE_TOOL_CHANGES_BETA = "mid-conversation-tool-changes-2026-07-01";

const DEFERRED_TOOL_PLACEHOLDER = {
  name: "__pi_deferred_placeholder__",
  description: "Reserved placeholder. Never available. Never call this.",
  input_schema: { type: "object", properties: {}, required: [] },
  defer_loading: true,
};

export interface NativeSystemInjection {
  /** Insert immediately before this zero-based assistant message, or at the request tail. */
  beforeAssistant: number | null;
  content: Array<Record<string, unknown>>;
}

export interface NativeTranscriptPlan {
  requestTools: Array<Record<string, unknown>>;
  systemInjections: NativeSystemInjection[];
}

interface ReplayCarrier {
  version: 1;
  message: NativeMessage;
  projection: AssistantProjection;
  initialSystemMessages?: unknown[];
}

interface AssistantProjection {
  text: string;
  toolCalls: Array<{ id: string; name: string; input: Record<string, unknown> }>;
}

function sanitizeSurrogates(text: string): string {
  return text.replace(/[\uD800-\uDFFF]/gu, "\uFFFD");
}

function nativeToolUseId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
}

/**
 * Like pi-ai's transformMessages: skip aborted or errored assistant turns and
 * their stale results, and synthesize an error result for any tool call left
 * without a result before the next non-system message or the end of history.
 */
function pairToolCalls(messages: Message[]): Message[] {
  const output: Message[] = [];
  const pending = new Map<string, string>();
  const close = () => {
    for (const [id, name] of pending) {
      output.push({
        role: "toolResult",
        toolCallId: id,
        toolName: name,
        content: [{ type: "text", text: "No result provided" }],
        isError: true,
        timestamp: Date.now(),
      });
    }
    pending.clear();
  };
  for (const message of messages) {
    if (message.role === "toolResult") {
      if (pending.delete(message.toolCallId)) output.push(message);
      continue;
    }
    if (message.role !== "system") close();
    if (message.role === "assistant") {
      if (message.stopReason === "error" || message.stopReason === "aborted") continue;
      for (const block of message.content) {
        if (block.type === "toolCall") pending.set(block.id, block.name);
      }
    }
    output.push(message);
  }
  close();
  return output;
}

export function prepareMessages(messages: Message[], model: Model<any>): Message[] {
  const toolCallIds = new Map<string, string>();
  return pairToolCalls(messages).map((message) => {
    if (message.role === "toolResult") {
      const id = toolCallIds.get(message.toolCallId);
      return id && id !== message.toolCallId ? { ...message, toolCallId: id } : message;
    }
    if (
      message.role !== "assistant" ||
      (message.provider === model.provider && message.api === model.api && message.model === model.id)
    ) {
      return message;
    }
    return {
      ...message,
      diagnostics: message.diagnostics?.filter((item) => item.type !== NATIVE_REPLAY_DIAGNOSTIC),
      content: message.content.flatMap((block): AssistantMessage["content"] => {
        // Like pi-ai, drop thinking from other models: signatures only validate
        // for their own model, and replaying it as text reads as visible reply.
        if (block.type === "thinking") return [];
        if (block.type === "text") return [{ type: "text", text: block.text }];
        const id = nativeToolUseId(block.id);
        toolCallIds.set(block.id, id);
        const { thoughtSignature, ...toolCall } = block;
        return [{ ...toolCall, id }];
      }),
    };
  });
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function assistantProjection(message: AssistantMessage): AssistantProjection {
  const text = message.content
    .filter((block): block is TextContent => block.type === "text")
    .map((block) => block.text)
    .join("")
    .trim();
  const toolCalls = message.content
    .filter((block) => block.type === "toolCall")
    .map((block) => ({ id: block.id, name: block.name, input: clone(block.arguments) as Record<string, unknown> }));
  return { text, toolCalls };
}

function isReplayCarrier(value: unknown): value is ReplayCarrier {
  if (!value || typeof value !== "object") return false;
  const carrier = value as Partial<ReplayCarrier>;
  return carrier.version === 1 && !!carrier.message && !!carrier.projection;
}

function replayCarrier(message: AssistantMessage): ReplayCarrier | undefined {
  const diagnostic = message.diagnostics?.find((item) => item.type === NATIVE_REPLAY_DIAGNOSTIC);
  const candidate = diagnostic?.details?.carrier;
  return isReplayCarrier(candidate) ? candidate : undefined;
}

export function getInitialSystemMessages(messages: Message[]): unknown[] | undefined {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.role !== "assistant") continue;
    const value = replayCarrier(message)?.initialSystemMessages;
    if (value) return clone(value);
  }
  return undefined;
}

function projectionsEqual(left: AssistantProjection, right: AssistantProjection): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function imageBlock(block: ImageContent): Record<string, unknown> {
  return {
    type: "image",
    source: { type: "base64", media_type: block.mimeType, data: block.data },
  };
}

function userContent(content: string | (TextContent | ImageContent)[]): unknown[] {
  // Claude Code drops blank text blocks from user messages, so keeping them
  // here would leave canonical blocks with no counterpart on the wire.
  if (typeof content === "string") return content.trim() ? [{ type: "text", text: sanitizeSurrogates(content) }] : [];
  return content
    .filter((block) => block.type !== "text" || block.text.trim())
    .map((block) =>
      block.type === "text" ? { type: "text", text: sanitizeSurrogates(block.text) } : imageBlock(block),
    );
}

function toolResultContent(message: ToolResultMessage): string | unknown[] {
  // Claude Code flattens `is_error: true` tool_result arrays to text and drops
  // images on the wire, so canonical frames must flatten them too to preserve
  // alignment.
  const hasImages = !message.isError && message.content.some((block) => block.type === "image");
  if (!hasImages) {
    return sanitizeSurrogates(
      message.content
        .filter((block): block is TextContent => block.type === "text")
        .map((block) => block.text)
        .join("\n"),
    );
  }
  return message.content.map((block) =>
    block.type === "text" ? { type: "text", text: sanitizeSurrogates(block.text) } : imageBlock(block),
  );
}

function canonicalAssistantContent(message: AssistantMessage): NativeContentBlock[] {
  const blocks: NativeContentBlock[] = [];
  for (const block of message.content) {
    if (block.type === "text" && block.text.trim()) {
      blocks.push({ type: "text", text: sanitizeSurrogates(block.text) });
    } else if (block.type === "thinking" && block.thinking.trim() && block.thinkingSignature) {
      if (block.redacted) {
        blocks.push({ type: "redacted_thinking", data: block.thinkingSignature });
      } else {
        blocks.push({
          type: "thinking",
          thinking: sanitizeSurrogates(block.thinking),
          signature: block.thinkingSignature,
        });
      }
    } else if (block.type === "toolCall") {
      blocks.push({
        type: "tool_use",
        id: block.id,
        name: nativeToolName(block.name),
        input: clone(block.arguments) as Record<string, unknown>,
      });
    }
  }
  return blocks;
}

/**
 * Claude Code writes a `(no content)` placeholder when a turn ends with no text
 * or thinking, then removes that placeholder turn on replay and merges adjacent
 * user messages. Treating placeholder-only assistant messages as empty keeps
 * Pi's frame boundaries aligned with Claude Code's.
 */
function isNoContentPlaceholder(blocks: readonly NativeContentBlock[]): boolean {
  return (
    blocks.length > 0 &&
    blocks.every((block) => block.type === "text" && block.text.trim() === "(no content)")
  );
}

function assistantContent(message: AssistantMessage): NativeContentBlock[] {
  const carrier = replayCarrier(message);
  let blocks: NativeContentBlock[];
  if (carrier && projectionsEqual(assistantProjection(message), carrier.projection)) {
    blocks = clone(carrier.message.content);
  } else if (carrier) {
    // A changed projection must not restore stale signed thinking. For messages
    // produced by this provider without a carrier (for example an old session),
    // canonical signed blocks are still the best available replay.
    blocks = canonicalAssistantContent({
      ...message,
      content: message.content.filter((block) => block.type !== "thinking"),
    });
  } else {
    blocks = canonicalAssistantContent(message);
  }
  return isNoContentPlaceholder(blocks) ? [] : blocks;
}

export function prepareFrames(messages: Message[]): NativeFrame[] {
  const frames: NativeFrame[] = [];

  for (const message of messages) {
    if (message.role === "system") continue;

    let role: "user" | "assistant";
    let blocks: unknown[];
    let model: string | undefined;

    if (message.role === "user") {
      role = "user";
      blocks = userContent(message.content);
    } else if (message.role === "assistant") {
      role = "assistant";
      blocks = assistantContent(message);
      // Claude Code strips signed thinking from replayed turns whose model it
      // cannot confirm. Prefer the model that answered: aliases like "default"
      // cannot be confirmed and may move.
      model = message.responseModel ?? message.model;
    } else {
      role = "user";
      blocks = [
        {
          type: "tool_result",
          tool_use_id: message.toolCallId,
          content: toolResultContent(message),
          is_error: message.isError,
        },
      ];
    }

    if (blocks.length === 0) continue;
    const previous = frames.at(-1);
    if (role === "user" && previous?.type === "user") {
      const last = previous.message.content.at(-1) as { type?: string } | undefined;
      const first = blocks[0] as { type?: string; text?: string } | undefined;
      if (last?.type === "text" && first?.type === "text" && typeof first.text === "string" && !/^\s/u.test(first.text)) {
        blocks[0] = { ...first, text: `\n\n${first.text}` };
      }
      previous.message.content.push(...blocks);
    } else {
      frames.push({ type: role, message: { role, content: blocks, ...(model ? { model } : {}) } });
    }
  }

  const final = frames.at(-1);
  if (!final || final.type !== "user" || final.message.content.length === 0) {
    throw new Error("Claude Code history must end in a non-empty user or tool-result message");
  }

  for (let index = 0; index < frames.length - 1; index++) {
    if (frames[index]?.type === "user") frames[index]!.shouldQuery = false;
  }
  return frames;
}

function withoutNullVariant(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(withoutNullVariant);
  if (!schema || typeof schema !== "object") return schema;

  const input = schema as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) output[key] = withoutNullVariant(value);

  if (Array.isArray(output.type) && output.type.includes("null")) {
    const remaining = output.type.filter((value) => value !== "null");
    output.type = remaining.length === 1 ? remaining[0] : remaining;
  }

  if (Array.isArray(output.anyOf)) {
    const nonNull = output.anyOf.filter(
      (branch) => !(branch && typeof branch === "object" && (branch as Record<string, unknown>).type === "null"),
    );
    if (nonNull.length === 1 && nonNull.length !== output.anyOf.length) {
      const replacement = nonNull[0];
      delete output.anyOf;
      if (replacement && typeof replacement === "object") Object.assign(output, replacement);
    }
  }
  return output;
}

export function normalizeInputSchema(schema: unknown): Record<string, unknown> {
  const normalized = withoutNullVariant(schema) as Record<string, unknown>;
  for (const key of ["oneOf", "allOf", "anyOf"]) delete normalized[key];
  if (!normalized.type) normalized.type = "object";
  if (normalized.type === "object" && (!normalized.properties || typeof normalized.properties !== "object")) {
    normalized.properties = {};
  }
  return normalized;
}

export interface ToolManifestEntry {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export function prepareTools(tools: Tool[]): {
  manifest: ToolManifestEntry[];
  nativeTools: Array<Record<string, unknown>>;
  names: Set<string>;
} {
  const names = new Set<string>();
  const suffixes = new Map<string, string>();
  const manifest: ToolManifestEntry[] = [];
  const nativeTools: Array<Record<string, unknown>> = [];

  for (const tool of tools) {
    if (!tool.name || names.has(tool.name)) {
      throw new Error(`Claude Code tool names must be unique and non-empty: ${JSON.stringify(tool.name)}`);
    }
    const suffix = nativeToolSuffix(tool.name);
    const clash = suffixes.get(suffix);
    if (clash !== undefined) {
      throw new Error(`Claude Code tool names ${JSON.stringify(clash)} and ${JSON.stringify(tool.name)} share native name ${suffix}`);
    }
    names.add(tool.name);
    suffixes.set(suffix, tool.name);
    const schema = normalizeInputSchema(tool.parameters);
    // The inert MCP server lists the suffix; Claude Code exposes it to the model as `mcp__pi__<suffix>`.
    manifest.push({ name: suffix, description: tool.description, inputSchema: schema });
    nativeTools.push({
      name: `${TOOL_PREFIX}${suffix}`,
      description: tool.description,
      input_schema: schema,
    });
  }
  return { manifest, nativeTools, names };
}

function nativeSystemBlocks(message: SystemMessage): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = [];
  const text = renderSystemMessageUpdate(message);
  if (text) blocks.push({ type: "text", text: sanitizeSurrogates(text) });
  for (const tool of message.toolsRemoved ?? []) {
    blocks.push({
      type: "tool_removal",
      tool: { type: "tool_reference", name: nativeToolName(tool.name) },
    });
  }
  for (const tool of message.toolsAdded ?? []) {
    blocks.push({
      type: "tool_addition",
      tool: { type: "tool_reference", name: nativeToolName(tool.name) },
    });
  }
  return blocks;
}

/**
 * Build Anthropic's cache-preserving native representation of transcript tool changes.
 * The placeholder keeps deferred-tool prompt scaffolding stable from the first request.
 */
export function prepareNativeTranscript(
  messages: Message[],
  supported: boolean,
): NativeTranscriptPlan | undefined {
  const initial = getInitialSystemMessage(messages);
  const initialTools = initial?.toolsAdded ?? [];
  if (!supported || initialTools.length === 0 || hasToolRedefinitions(messages)) return undefined;

  const declared = getDeclaredTools(messages);
  const prepared = prepareTools(declared);
  const nativeByName = new Map(declared.map((tool, index) => [tool.name, prepared.nativeTools[index]!]));
  const initialNames = new Set(initialTools.map((tool) => tool.name));
  const initialNative = initialTools.map((tool) => structuredClone(nativeByName.get(tool.name)!));
  initialNative.at(-1)!.cache_control = { type: "ephemeral", ttl: "1h" };
  const laterNative = declared
    .filter((tool) => !initialNames.has(tool.name))
    .map((tool) => ({ ...structuredClone(nativeByName.get(tool.name)!), defer_loading: true }));

  const systemInjections: NativeSystemInjection[] = [];
  let pending: Array<Array<Record<string, unknown>>> = [];
  let assistantOrdinal = 0;
  const flush = (beforeAssistant: number | null) => {
    for (const content of pending) systemInjections.push({ beforeAssistant, content });
    pending = [];
  };

  for (let index = 1; index < messages.length; index++) {
    const message = messages[index]!;
    if (message.role === "system") {
      const blocks = nativeSystemBlocks(message);
      if (blocks.length) pending.push(blocks);
    } else if (message.role === "assistant" && assistantContent(message).length > 0) {
      flush(assistantOrdinal);
      assistantOrdinal += 1;
    }
  }
  flush(null);

  return {
    requestTools: [...initialNative, structuredClone(DEFERRED_TOOL_PLACEHOLDER), ...laterNative],
    systemInjections,
  };
}

export function buildExtraBody(
  modelId: string,
  nativeTools: Array<Record<string, unknown>>,
  options?: SimpleStreamOptions,
): Record<string, unknown> {
  const body: Record<string, unknown> = { tools: nativeTools };
  if (options?.maxTokens !== undefined) body.max_tokens = options.maxTokens;

  if (options?.reasoning) {
    if (!supportsAdaptiveThinking(modelId)) {
      throw new Error(`Claude Code model ${modelId} does not support adaptive reasoning`);
    }
    body.thinking = { type: "adaptive", display: "summarized" };
    body.output_config = { effort: requestedAdaptiveEffort(modelId, options.reasoning) };
  } else if (!supportsDisabledThinking(modelId)) {
    // Models such as Opus 5.5 reject `disabled`; use their lowest advertised adaptive effort.
    // A model that reports neither mode gets no thinking field and keeps its own default.
    if (supportsAdaptiveThinking(modelId)) {
      body.thinking = { type: "adaptive" };
      const effort = defaultAdaptiveEffort(modelId);
      if (effort) body.output_config = { effort };
    }
  } else {
    body.thinking = { type: "disabled" };
    // Native clear-thinking edits are invalid when thinking is disabled.
    body.context_management = { edits: [] };
  }
  return body;
}

export function makeReplayDiagnostic(
  message: NativeMessage,
  output: AssistantMessage,
  initialSystemMessages?: unknown[],
) {
  return {
    type: NATIVE_REPLAY_DIAGNOSTIC,
    timestamp: Date.now(),
    details: {
      carrier: {
        version: 1,
        message: clone(message),
        projection: assistantProjection(output),
        ...(initialSystemMessages ? { initialSystemMessages: clone(initialSystemMessages) } : {}),
      },
    },
  };
}
