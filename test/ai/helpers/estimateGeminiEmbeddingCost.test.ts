import { strictEqual as assertEquals } from "node:assert/strict";
import { test } from "vite-plus/test";
import estimateGeminiEmbeddingCost from "../../../src/ai/helpers/estimateGeminiEmbeddingCost.ts";

const model = "gemini-embedding-2";

test("uses online embedding rates for a single modality on both backends", () => {
  assertEquals(
    estimateGeminiEmbeddingCost(
      "models/gemini-embedding-001",
      "gemini-api",
      1_000_000,
      undefined,
      "text",
    ),
    0.15,
  );
  assertEquals(
    estimateGeminiEmbeddingCost("gemini-embedding-001", "vertex", 1_000_000, [], "text"),
    0.15,
  );
  assertEquals(estimateGeminiEmbeddingCost(model, "gemini-api", 1_000_000, undefined, "text"), 0.2);
  assertEquals(
    estimateGeminiEmbeddingCost(
      "publishers/google/models/" + model,
      "vertex",
      1_000_000,
      undefined,
      "image",
    ),
    0.45,
  );
  assertEquals(
    estimateGeminiEmbeddingCost(model, "gemini-api", 1_000_000, undefined, "audio"),
    6.5,
  );
  assertEquals(
    estimateGeminiEmbeddingCost("google/" + model, "vertex", 1_000_000, undefined, "text"),
    0.2,
  );
  assertEquals(estimateGeminiEmbeddingCost(model, "vertex", 0, undefined, "text"), 0);
});

test("sums the actual input modalities in a video or PDF", () => {
  const video = [
    { modality: "VIDEO", tokenCount: 132 },
    { modality: "AUDIO", tokenCount: 50 },
  ];
  const pdf = [
    { modality: "IMAGE", tokenCount: 258 },
    { modality: "TEXT", tokenCount: 42 },
  ];
  assertEquals(
    estimateGeminiEmbeddingCost(model, "vertex", 182, video, "video"),
    (132 * 12 + 50 * 6.5) / 1_000_000,
  );
  assertEquals(
    estimateGeminiEmbeddingCost(model, "gemini-api", 300, pdf, "pdf"),
    (258 * 0.45 + 42 * 0.2) / 1_000_000,
  );
});

test("returns null without a known model, token count or sufficient modality breakdown", () => {
  assertEquals(estimateGeminiEmbeddingCost("unknown", "vertex", 12, undefined, "text"), null);
  assertEquals(estimateGeminiEmbeddingCost(model, "gemini-api", null, undefined, "text"), null);
  assertEquals(estimateGeminiEmbeddingCost(model, "vertex", 12, [], "pdf"), null);
  assertEquals(estimateGeminiEmbeddingCost(model, "gemini-api", 12, undefined, "video"), null);
  for (const detail of [
    { modality: "DOCUMENT", tokenCount: 12 },
    { modality: "IMAGE", tokenCount: 11 },
    { modality: "TEXT" },
    { tokenCount: 12 },
  ]) {
    assertEquals(estimateGeminiEmbeddingCost(model, "vertex", 12, [detail], "pdf"), null);
  }
});
