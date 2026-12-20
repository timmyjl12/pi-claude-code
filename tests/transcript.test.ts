import assert from "node:assert/strict";
import test from "node:test";
import type { AssistantMessage, Message, Model, Tool } from "@earendil-works/pi-ai";
import { modelFromDiscovery } from "../src/model-catalog.ts";
import {
  buildExtraBody,
  getInitialSystemMessages,
  makeReplayDiagnostic,
  normalizeInputSchema,
  prepareFrames,
  prepareMessages,
  prepareNativeTranscript,
  prepareTools,
  nativeToolName,
  nativeToolNameMap,
  nativeToolSuffix,
  TOOL_PREFIX,
} from "../src/transcript.ts";

const usage = {
  input: 1,
  output: 1,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 2,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

test("prepares replay frames and groups tool results", () => {
  const assistant: AssistantMessage = {
    role: "assistant",
    api: "test",
    provider: "claude-code",
    model: "sonnet",
    content: [
      { type: "thinking", thinking: "private", thinkingSignature: "signed" },
      { type: "text", text: "checking" },
      { type: "toolCall", id: "t1", name: "read", arguments: { path: "a" } },
      { type: "toolCall", id: "t2", name: "read", arguments: { path: "b" } },
    ],
    usage,
    stopReason: "toolUse",
    timestamp: 1,
  };
  const messages: Message[] = [
    { role: "system", content: "system", timestamp: 0 },
    { role: "user", content: "inspect", timestamp: 1 },
    assistant,
    {
      role: "toolResult",
      toolCallId: "t1",
      toolName: "read",
      content: [{ type: "text", text: "A" }],
      isError: false,
      timestamp: 2,
    },
    {
      role: "toolResult",
      toolCallId: "t2",
      toolName: "read",
      content: [{ type: "text", text: "B" }],
      isError: false,
      timestamp: 2,
    },
  ];

  const frames = prepareFrames(messages);
  assert.equal(frames.length, 3);
  assert.equal(frames[0]?.shouldQuery, false);
  assert.equal(frames[1]?.type, "assistant");
  assert.equal((frames[1]?.message.content[2] as { name: string }).name, `${TOOL_PREFIX}read`);
  assert.equal(frames[2]?.message.content.length, 2);
  assert.equal(frames[2]?.shouldQuery, undefined);
});

test("replays native signed blocks only while the visible projection is unchanged", () => {
  const assistant: AssistantMessage = {
    role: "assistant",
    api: "test",
    provider: "claude-code",
    model: "sonnet",
    content: [
      { type: "thinking", thinking: "private", thinkingSignature: "signed" },
      { type: "text", text: "visible" },
    ],
    usage,
    stopReason: "stop",
    timestamp: 1,
  };
  const native = {
    id: "m1",
    role: "assistant" as const,
    content: [
      { type: "thinking" as const, thinking: "private", signature: "signed", extra: "preserved" },
      { type: "text" as const, text: "visible" },
    ],
    stop_reason: "end_turn",
  };
  const nativeSystems = [{ role: "system", content: [{ type: "text", text: "environment" }] }];
  assistant.diagnostics = [makeReplayDiagnostic(native, assistant, nativeSystems) as never];

  assert.deepEqual(getInitialSystemMessages([assistant]), nativeSystems);
  const original = prepareFrames([
    { role: "user", content: "go", timestamp: 0 },
    assistant,
    { role: "user", content: "again", timestamp: 2 },
  ]);
  assert.equal((original[1]?.message.content[0] as { extra?: string }).extra, "preserved");

  assistant.content[1] = { type: "text", text: "edited" };
  const edited = prepareFrames([
    { role: "user", content: "go", timestamp: 0 },
    assistant,
    { role: "user", content: "again", timestamp: 2 },
  ]);
  assert.deepEqual(edited[1]?.message.content, [{ type: "text", text: "edited" }]);
});

test("builds cache-stable native tool declarations and chronological system changes", () => {
  const alpha = {
    name: "alpha",
    description: "alpha",
    parameters: { type: "object", properties: {} },
  } as unknown as Tool;
  const beta = {
    name: "beta",
    description: "beta",
    parameters: { type: "object", properties: {} },
  } as unknown as Tool;
  const assistant: AssistantMessage = {
    role: "assistant",
    api: "test",
    provider: "claude-code",
    model: "opus",
    content: [{ type: "text", text: "one" }],
    usage,
    stopReason: "stop",
    timestamp: 3,
  };
  const messages: Message[] = [
    { role: "system", content: "base", toolsAdded: [alpha], timestamp: 0 },
    { role: "user", content: "first", timestamp: 1 },
    { role: "system", content: "beta is available", toolsAdded: [beta], timestamp: 2 },
    assistant,
    { role: "system", content: "alpha is gone", toolsRemoved: [{ name: "alpha" }], timestamp: 4 },
    { role: "user", content: "second", timestamp: 5 },
  ];

  const plan = prepareNativeTranscript(messages, true)!;
  assert.deepEqual(
    plan.requestTools.map((tool) => [tool.name, tool.defer_loading ?? false]),
    [
      [`${TOOL_PREFIX}alpha`, false],
      ["__pi_deferred_placeholder__", true],
      [`${TOOL_PREFIX}beta`, true],
    ],
  );
  assert.deepEqual(plan.requestTools[0]?.cache_control, { type: "ephemeral", ttl: "1h" });
  assert.equal(plan.systemInjections[0]?.beforeAssistant, 0);
  assert.deepEqual(plan.systemInjections[0]?.content, [
    { type: "text", text: "beta is available" },
    { type: "tool_addition", tool: { type: "tool_reference", name: `${TOOL_PREFIX}beta` } },
  ]);
  assert.equal(plan.systemInjections[1]?.beforeAssistant, null);
  assert.deepEqual(plan.systemInjections[1]?.content, [
    { type: "text", text: "alpha is gone" },
    { type: "tool_removal", tool: { type: "tool_reference", name: `${TOOL_PREFIX}alpha` } },
  ]);

  assert.equal(prepareNativeTranscript(messages, false), undefined);
  assert.equal(
    prepareNativeTranscript(
      [
        { role: "system", content: "base", timestamp: 0 },
        { role: "system", content: "late", toolsAdded: [alpha], timestamp: 1 },
        { role: "user", content: "go", timestamp: 2 },
      ],
      true,
    ),
    undefined,
  );
  assert.equal(
    prepareNativeTranscript(
      [
        ...messages,
        { role: "system", content: "", toolsAdded: [{ ...alpha, description: "changed" }], timestamp: 6 },
      ],
      true,
    ),
    undefined,
  );
});

test("normalizes tool schemas and builds native generation fields", () => {
  const tools = [
    {
      name: "probe",
      description: "probe",
      parameters: {
        type: "object",
        properties: { value: { anyOf: [{ type: "string" }, { type: "null" }] } },
        required: ["value"],
      },
    },
  ] as unknown as Tool[];
  const prepared = prepareTools(tools);
  assert.equal(prepared.manifest[0]?.name, "probe");
  assert.equal(prepared.nativeTools[0]?.name, `${TOOL_PREFIX}probe`);
  assert.deepEqual(
    normalizeInputSchema({ oneOf: [{ type: "object" }, { type: "string" }] }),
    { type: "object", properties: {} },
  );
  assert.deepEqual(buildExtraBody("claude-sonnet-5", prepared.nativeTools, { reasoning: "minimal" }), {
    tools: prepared.nativeTools,
    thinking: { type: "adaptive", display: "summarized" },
    output_config: { effort: "low" },
  });
  assert.deepEqual(buildExtraBody("claude-haiku-4-5-20251001", [], {}), {
    tools: [],
    thinking: { type: "disabled" },
    context_management: { edits: [] },
  });
  assert.deepEqual(buildExtraBody("claude-sonnet-5", [], {}), {
    tools: [],
    thinking: { type: "disabled" },
    context_management: { edits: [] },
  });
  assert.throws(
    () => buildExtraBody("claude-haiku-4-5-20251001", [], { reasoning: "high" }),
    /does not support adaptive reasoning/,
  );
  modelFromDiscovery({
    value: "claude-opus-4-6",
    resolvedModel: "claude-opus-4-6",
    displayName: "Opus 4.6",
    description: "Best for everyday, complex tasks",
    supportsEffort: true,
    supportedEffortLevels: ["low", "medium", "high", "max"],
    supportsAdaptiveThinking: true,
    supportsThinkingOff: true,
  });
  assert.throws(
    () => buildExtraBody("claude-opus-4-6", [], { reasoning: "xhigh" }),
    /does not support xhigh effort/,
  );
  modelFromDiscovery({
    value: "claude-high-only-1",
    resolvedModel: "claude-high-only-1",
    displayName: "High only",
    description: "Default effort test",
    supportsEffort: true,
    supportedEffortLevels: ["high", "max"],
    supportsAdaptiveThinking: true,
    supportsThinkingOff: false,
  });
  assert.deepEqual(buildExtraBody("claude-high-only-1", [], {}), {
    tools: [],
    thinking: { type: "adaptive" },
    output_config: { effort: "high" },
  });
  assert.throws(
    () => buildExtraBody("claude-high-only-1", [], { reasoning: "minimal" }),
    /does not support low effort/,
  );
  modelFromDiscovery({
    value: "claude-no-effort-1",
    resolvedModel: "claude-no-effort-1",
    displayName: "No effort",
    description: "Adaptive model without effort support",
    supportsEffort: false,
    supportsAdaptiveThinking: true,
    supportsThinkingOff: true,
  });
  assert.throws(
    () => buildExtraBody("claude-no-effort-1", [], { reasoning: "high" }),
    /does not support high effort/,
  );
  // Opus 5.5 rejects `thinking.type: disabled` (issue #2).
  for (const id of ["claude-opus-5-5", "default", "claude-fable-5-1", "claude-fable-5-2"]) {
    assert.deepEqual(buildExtraBody(id, [], {}), {
      tools: [],
      thinking: { type: "adaptive" },
      output_config: { effort: "low" },
    });
  }
  // A model that can neither disable thinking nor think adaptively gets no thinking field.
  modelFromDiscovery({
    value: "claude-nomode-1",
    resolvedModel: "claude-nomode-1",
    displayName: "No mode",
    description: "Test model",
    supportsAdaptiveThinking: false,
    supportsThinkingOff: false,
  });
  assert.deepEqual(buildExtraBody("claude-nomode-1", [], {}), { tools: [] });
});

test("keeps native replay only for the same model without changing the source history", () => {
  const model = { id: "sonnet", api: "claude-code-stream-json", provider: "claude-code", input: ["text", "image"] } as unknown as Model<any>;
  const assistant: AssistantMessage = {
    role: "assistant",
    api: model.api,
    provider: model.provider,
    model: model.id,
    content: [
      { type: "thinking", thinking: "[Reasoning redacted]", thinkingSignature: "opaque", redacted: true },
      { type: "text", text: "visible" },
    ],
    usage,
    stopReason: "stop",
    timestamp: 1,
  };
  const native = {
    role: "assistant" as const,
    content: [
      { type: "redacted_thinking" as const, data: "opaque" },
      { type: "text" as const, text: "visible" },
    ],
  };
  assistant.diagnostics = [makeReplayDiagnostic(native, assistant) as never];
  const messages: Message[] = [
    { role: "user", content: "go", timestamp: 0 },
    assistant,
    { role: "user", content: "again", timestamp: 2 },
  ];
  const original = structuredClone(messages);

  const sameModel = prepareFrames(prepareMessages(messages, model));
  assert.deepEqual(sameModel[1]?.message.content, native.content);
  const otherModel = prepareFrames(prepareMessages(messages, { ...model, id: "opus" }));
  assert.deepEqual(otherModel[1]?.message.content, [{ type: "text", text: "visible" }]);
  assert.deepEqual(messages, original);
});

test("normalizes foreign tool call ids and drops foreign reasoning before replay", () => {
  const id = "call_abc|fc_" + "x".repeat(400);
  const assistant: AssistantMessage = {
    role: "assistant",
    api: "openai-responses",
    provider: "openai",
    model: "gpt-5",
    content: [
      { type: "thinking", thinking: "", thinkingSignature: "encrypted" },
      { type: "thinking", thinking: "inspect the file", thinkingSignature: "foreign-thinking" },
      { type: "text", text: "checking", textSignature: "foreign-text" },
      { type: "toolCall", id, name: "read", arguments: { path: "a" }, thoughtSignature: "foreign-tool" },
    ],
    usage,
    stopReason: "toolUse",
    timestamp: 1,
  };
  const model = { id: "sonnet", api: "claude-code", provider: "claude-code", input: ["text", "image"] } as unknown as Model<any>;
  const messages: Message[] = [
    { role: "user", content: "go", timestamp: 0 },
    assistant,
    { role: "toolResult", toolCallId: id, toolName: "read", content: [{ type: "text", text: "A" }], isError: false, timestamp: 2 },
  ];
  const original = structuredClone(messages);
  const prepared = prepareMessages(messages, model);
  const content = (prepared[1] as AssistantMessage).content;
  assert.deepEqual(content[0], { type: "text", text: "checking" });
  assert.equal("thoughtSignature" in content[1]!, false);
  const frames = prepareFrames(prepared);

  const toolUse = frames[1]?.message.content as Array<{ type: string; id: string }>;
  assert.deepEqual(toolUse.map((block) => block.type), ["text", "tool_use"]);
  assert.match(toolUse[1]!.id, /^[a-zA-Z0-9_-]{1,64}$/u);
  assert.equal((frames[2]?.message.content[0] as { tool_use_id: string }).tool_use_id, toolUse[1]!.id);
  assert.deepEqual(messages, original);
});

test("flattens image-bearing error tool results to text while keeping images on success", () => {
  const assistant: AssistantMessage = {
    role: "assistant",
    api: "test",
    provider: "claude-code",
    model: "opus",
    content: [
      { type: "toolCall", id: "t_ok", name: "codemode", arguments: {} },
      { type: "toolCall", id: "t_err", name: "codemode", arguments: {} },
      { type: "toolCall", id: "t_img_only", name: "codemode", arguments: {} },
    ],
    usage,
    stopReason: "toolUse",
    timestamp: 1,
  };
  const png = { type: "image" as const, data: "AAAA", mimeType: "image/png" };
  const frames = prepareFrames([
    { role: "user", content: "run", timestamp: 0 },
    assistant,
    {
      role: "toolResult",
      toolCallId: "t_ok",
      toolName: "codemode",
      content: [{ type: "text", text: "ok" }, png],
      isError: false,
      timestamp: 2,
    },
    {
      role: "toolResult",
      toolCallId: "t_err",
      toolName: "codemode",
      content: [
        { type: "text", text: "Script failed" },
        { type: "text", text: "[Image saved]" },
        png,
        { type: "text", text: "ENOENT" },
      ],
      isError: true,
      timestamp: 2,
    },
    {
      role: "toolResult",
      toolCallId: "t_img_only",
      toolName: "codemode",
      content: [png],
      isError: true,
      timestamp: 2,
    },
  ]);

  const results = frames[2]?.message.content as Array<{
    type: string;
    tool_use_id: string;
    content: unknown;
    is_error: boolean;
  }>;
  assert.deepEqual(results[0], {
    type: "tool_result",
    tool_use_id: "t_ok",
    content: [
      { type: "text", text: "ok" },
      { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } },
    ],
    is_error: false,
  });
  assert.deepEqual(results[1], {
    type: "tool_result",
    tool_use_id: "t_err",
    content: "Script failed\n[Image saved]\nENOENT",
    is_error: true,
  });
  assert.deepEqual(results[2], {
    type: "tool_result",
    tool_use_id: "t_img_only",
    content: "",
    is_error: true,
  });
});

// Regression: a 51-char Onshape MCP tool name failed every request with
// "Claude Code tool names must be unique ASCII identifiers of at most 50 characters".
const LONG_ONSHAPE = "mcp__onshape_fs__search_featurescript_documentation";
const LONG_RADIUS = "mcp__radius__billing_membershipPaymentMethodSessions_create";

function tool(name: string): Tool {
  return { name, description: name, parameters: { type: "object", properties: {} } } as unknown as Tool;
}

test("aliases tool names that exceed Claude's 64-character native limit", () => {
  const max = "a".repeat(64 - TOOL_PREFIX.length);
  assert.equal(nativeToolSuffix("read"), "read");
  assert.equal(nativeToolSuffix(LONG_ONSHAPE), LONG_ONSHAPE, "51 chars fits once the 50-char cap is gone");
  assert.equal(nativeToolSuffix(max), max, "55 chars is the largest pass-through");

  for (const name of [`${max}b`, LONG_RADIUS, "name with spaces", "ünïcode"]) {
    const native = nativeToolName(name);
    assert.match(native, /^[A-Za-z0-9_-]{1,64}$/u, name);
    assert.equal(native, nativeToolName(name), "deterministic across turns");
  }
  assert.notEqual(nativeToolSuffix(`${max}b`), nativeToolSuffix(`${max}c`), "shared heads still differ");
  assert.equal(nativeToolNameMap([tool(LONG_RADIUS)]).get(nativeToolName(LONG_RADIUS)), LONG_RADIUS);
});

test("prepareTools accepts long names and still rejects duplicates", () => {
  const prepared = prepareTools([tool("read"), tool(LONG_ONSHAPE), tool(LONG_RADIUS)]);
  assert.deepEqual(
    prepared.nativeTools.map((entry) => entry.name),
    [`${TOOL_PREFIX}read`, `${TOOL_PREFIX}${LONG_ONSHAPE}`, nativeToolName(LONG_RADIUS)],
  );
  assert.deepEqual(
    prepared.manifest.map((entry) => `${TOOL_PREFIX}${entry.name}`),
    prepared.nativeTools.map((entry) => entry.name),
    "the inert MCP inventory lists the same names Claude Code sends",
  );
  assert.ok(prepared.names.has(LONG_RADIUS));
  assert.throws(() => prepareTools([tool("read"), tool("read")]), /unique/);
  assert.throws(() => prepareTools([tool("")]), /non-empty/);
});

test("aliased names flow through replay frames and native tool changes", () => {
  const assistant: AssistantMessage = {
    role: "assistant",
    api: "test",
    provider: "claude-code",
    model: "opus",
    content: [{ type: "toolCall", id: "t1", name: LONG_RADIUS, arguments: {} }],
    usage,
    stopReason: "toolUse",
    timestamp: 2,
  };
  const messages: Message[] = [
    { role: "system", content: "base", toolsAdded: [tool("read")], timestamp: 0 },
    { role: "user", content: "go", timestamp: 1 },
    { role: "system", content: "", toolsAdded: [tool(LONG_RADIUS)], timestamp: 1 },
    assistant,
    { role: "toolResult", toolCallId: "t1", toolName: LONG_RADIUS, content: [], isError: false, timestamp: 3 },
  ];
  const frames = prepareFrames(messages);
  assert.equal((frames[1]?.message.content[0] as { name: string }).name, nativeToolName(LONG_RADIUS));

  const plan = prepareNativeTranscript(messages, true)!;
  assert.deepEqual(
    plan.requestTools.map((entry) => entry.name),
    [`${TOOL_PREFIX}read`, "__pi_deferred_placeholder__", nativeToolName(LONG_RADIUS)],
  );
  assert.deepEqual(plan.systemInjections[0]?.content, [
    { type: "tool_addition", tool: { type: "tool_reference", name: nativeToolName(LONG_RADIUS) } },
  ]);
});

test("prepareMessages drops aborted/errored turns and answers orphaned tool calls", () => {
  const model = modelFromDiscovery({
    value: "sonnet",
    resolvedModel: "claude-sonnet-5-5",
    displayName: "Sonnet 5.5",
    description: "",
  });
  const abortedAssistant: AssistantMessage = {
    role: "assistant",
    api: model.api,
    provider: model.provider,
    model: model.id,
    content: [{ type: "toolCall", id: "aborted_call", name: "read", arguments: {} }],
    usage,
    stopReason: "aborted",
    timestamp: 1,
  };
  const orphanedAssistant: AssistantMessage = {
    role: "assistant",
    api: model.api,
    provider: model.provider,
    model: model.id,
    content: [{ type: "toolCall", id: "orphan_call", name: "bash", arguments: { command: "ls" } }],
    usage,
    stopReason: "toolUse",
    timestamp: 2,
  };
  const messages: Message[] = [
    { role: "user", content: "start", timestamp: 0 },
    abortedAssistant,
    {
      role: "toolResult",
      toolCallId: "aborted_call",
      toolName: "read",
      content: [{ type: "text", text: "stale" }],
      isError: false,
      timestamp: 1,
    },
    orphanedAssistant,
    { role: "user", content: "continue", timestamp: 3 },
  ];

  const prepared = prepareMessages(messages, model);
  assert.equal(prepared.length, 4);
  assert.equal(prepared[0]?.role, "user");
  assert.equal(prepared[1]?.role, "assistant");
  assert.equal(prepared[2]?.role, "toolResult");
  if (prepared[2]?.role === "toolResult") {
    assert.equal(prepared[2].toolCallId, "orphan_call");
    assert.equal(prepared[2].isError, true);
    assert.deepEqual(prepared[2].content, [{ type: "text", text: "No result provided" }]);
  }
  assert.equal(prepared[3]?.role, "user");
});

test("prepareFrames tags replayed assistant turns with responseModel or model", () => {
  const assistant: AssistantMessage = {
    role: "assistant",
    api: "claude-code-stream-json",
    provider: "claude-code",
    model: "default",
    responseModel: "claude-opus-5-5",
    content: [
      { type: "thinking", thinking: "reason", thinkingSignature: "sig" },
      { type: "text", text: "done" },
    ],
    usage,
    stopReason: "stop",
    timestamp: 1,
  };
  const frames = prepareFrames([
    { role: "user", content: "hi", timestamp: 0 },
    assistant,
    { role: "user", content: "next", timestamp: 2 },
  ]);
  assert.equal(frames[0]?.message.model, undefined);
  assert.equal(frames[1]?.message.model, "claude-opus-5-5");
});

test("prepareFrames drops blank user text, skips (no content) assistants, and separates merged user text", () => {
  const noContentAssistant: AssistantMessage = {
    role: "assistant",
    api: "claude-code-stream-json",
    provider: "claude-code",
    model: "claude-sonnet-5-5",
    content: [{ type: "text", text: "(no content)" }],
    usage,
    stopReason: "stop",
    timestamp: 1,
  };
  const frames = prepareFrames([
    {
      role: "user",
      content: [
        { type: "text", text: "" },
        { type: "text", text: "   " },
        { type: "image", mimeType: "image/png", data: "AAAA" },
        { type: "text", text: "first prompt" },
      ],
      timestamp: 0,
    },
    noContentAssistant,
    { role: "user", content: [{ type: "text", text: "status: all clear" }], timestamp: 2 },
    { role: "user", content: [{ type: "text", text: "\nalready spaced" }], timestamp: 3 },
  ]);
  assert.equal(frames.length, 1);
  assert.deepEqual(frames[0]?.message.content, [
    { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } },
    { type: "text", text: "first prompt" },
    { type: "text", text: "\n\nstatus: all clear" },
    { type: "text", text: "\nalready spaced" },
  ]);
});
