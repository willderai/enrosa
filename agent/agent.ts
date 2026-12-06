// Eve agent definition: the Claude model that coordinates mission research, with per-session token and
// time limits.
import { anthropic } from "@ai-sdk/anthropic";
import { defineAgent } from "eve";
import { claudeModelId } from "../src/browser/rank";

export default defineAgent({
  model: anthropic(claudeModelId()),
  // Fixed window so builds and dev start offline, without the AI Gateway model-metadata lookup.
  modelContextWindowTokens: 200000,
  reasoning: "medium",
  limits: {
    maxInputTokensPerSession: 60000, maxOutputTokensPerSession: 6000, sessionTimeoutMs: 24 * 60 * 60 * 1000 },
  build: { externalDependencies: ["playwright-core"] },
});
