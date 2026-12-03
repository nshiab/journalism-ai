import estimateGeminiCost from "../../../src/ai/helpers/estimateGeminiCost.ts";
import { test, describe } from "vite-plus/test";
import { ok as assert, deepStrictEqual as assertEquals } from "node:assert/strict";
import askGemini from "../../../src/ai/askGemini.ts";

const credentials = process.env.AI_KEY || (process.env.AI_PROJECT && process.env.AI_LOCATION);
describe.skipIf(process.env.CI === "true" || !credentials)("live Gemini accounting", () => {
  test("Gemini reports candidate and thought tokens separately", async () => {
    const result = await askGemini("Solve 27 * 43 step by step, then return the result.", {
      model: "gemini-3.5-flash",
      thinkingLevel: "high",
    });

    assert(result.thoughtsTokenCount > 0);
    assertEquals(
      result.totalTokens,
      result.promptTokenCount + result.outputTokenCount + result.thoughtsTokenCount,
    );
    assertEquals(
      result.estimatedCost,
      (result.promptTokenCount / 1_000_000) * 1.5 +
        ((result.outputTokenCount + result.thoughtsTokenCount) / 1_000_000) * 9.0,
    );
  });
});

test("estimates known model tiers, audio input, reasoning output, and unknown models", () => {
  assertEquals(estimateGeminiCost("gemini-3.5-flash", 1000000, 1000000, 1000000, false), 19.5);
  assertEquals(estimateGeminiCost("gemini-3.1-pro", 200000, 1000000, 0, false), 12.4);
  assertEquals(estimateGeminiCost("gemini-3.1-pro", 200001, 1000000, 0, false), 18.800004);
  assertEquals(estimateGeminiCost("gemini-3-flash-preview", 1000000, 1000000, 0, true), 4);
  assertEquals(estimateGeminiCost("unknown", 1, 2, 3, false), null);
});

test.each([
  { model: "gemini-4-carbon", input: 4, output: 20 },
  { model: "gemini-4-carbon-cyber-permissive", input: 4, output: 20 },
  { model: "gemini-4-neon", input: 3, output: 15 },
  { model: "gemini-4-neon-cyber-permissive", input: 3, output: 15 },
  { model: "gemini-4-hydrogen", input: 1.5, output: 7.5 },
  { model: "gemini-4-argon", input: 4, output: 20 },
  { model: "gemini-4-argon-cyber-permissive", input: 4, output: 20 },
  { model: "gemini-3.8-flash-cyber", input: 1.5, output: 7.5 },
  { model: "gemini-3.5-transcribe", input: 2, output: 12 },
  { model: "gemini-2.5-flash", input: 0.3, output: 2.5 },
])("uses published input and output rates for $model", ({ model, input, output }) => {
  assertEquals(estimateGeminiCost(model, 1_000_000, 0, 0, false), input);
  assertEquals(estimateGeminiCost(model, 0, 500_000, 500_000, false), output);
});

test.each([
  { model: "gemini-3.8-flash", introductoryCost: 4.5, standardCost: 9 },
  { model: "gemini-3.7-flash", introductoryCost: 4.5, standardCost: 9 },
  { model: "gemini-3.6-flash", introductoryCost: 4.5, standardCost: 9 },
  { model: "gemini-2.5-pro", introductoryCost: 4.5, standardCost: 9 },
  { model: "gemini-robotics-er-2-preview", introductoryCost: 6, standardCost: 12 },
])("$model switches to the January 2027 rate", ({ model, introductoryCost, standardCost }) => {
  const rateChange = Date.UTC(2027, 0, 1);
  assertEquals(
    estimateGeminiCost(model, 1_000_000, 500_000, 500_000, true, rateChange - 1),
    introductoryCost,
  );
  assertEquals(
    estimateGeminiCost(model, 1_000_000, 500_000, 500_000, true, rateChange),
    standardCost,
  );
});

test("uses Pro context tiers for the custom tools variant", () => {
  const model = "gemini-3.1-pro-preview-customtools";
  assertEquals(estimateGeminiCost(model, 200_000, 1_000_000, 0, false), 12.4);
  assertEquals(estimateGeminiCost(model, 200_001, 1_000_000, 0, false), 18.800004);
});

test("uses the separate audio input rate for Gemini 2.5 Flash-Lite", () => {
  assertEquals(estimateGeminiCost("gemini-2.5-flash-lite", 1_000_000, 0, 0, false), 0.1);
  assertEquals(estimateGeminiCost("gemini-2.5-flash-lite", 1_000_000, 0, 0, true), 0.3);
  assertEquals(estimateGeminiCost("gemini-2.5-flash-lite", 0, 1_000_000, 0, false), 0.4);
});
