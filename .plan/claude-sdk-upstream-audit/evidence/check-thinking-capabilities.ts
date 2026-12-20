import { readFileSync } from "node:fs";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { modelFromDiscovery, supportsDisabledThinking } from "../../../src/model-catalog.ts";
import { buildExtraBody } from "../../../src/transcript.ts";

const rows = JSON.parse(readFileSync(".plan/claude-sdk-upstream-audit/evidence/V2-live-latest-discovery.json", "utf8"));
const result: Record<string, unknown> = {};
for (const route of ["haiku", "claude-haiku-4-5-20251001"]) {
  const row = rows.find((candidate: { value: string }) => candidate.value === route);
  const model = modelFromDiscovery(row);
  result[route] = {
    mappedId: model.id,
    liveSupportsEffort: row.supportsEffort,
    liveSupportedEffortLevels: row.supportedEffortLevels,
    liveSupportsAdaptiveThinking: row.supportsAdaptiveThinking,
    liveSupportsThinkingOff: row.supportsThinkingOff,
    supportsDisabledThinkingDirect: supportsDisabledThinking(model.id),
    piSupportedThinkingLevels: getSupportedThinkingLevels(model),
    extraBodyHigh: buildExtraBody(model.id, [], { reasoning: "high" }),
    extraBodyUnset: buildExtraBody(model.id, [], {}),
  };
}
console.log(JSON.stringify(result, null, 2));
