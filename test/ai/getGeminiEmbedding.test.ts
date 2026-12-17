import { cacheHit } from "./helpers/cacheHit.ts";
import { describe, expect, test } from "vite-plus/test";
import { getGeminiEmbedding } from "../../src/index.ts";

const model = process.env.AI_EMBEDDINGS_MODEL;
const hasOllamaModel =
  process.env.AI_EMBEDDINGS_PROVIDER === "ollama" ||
  (!process.env.AI_EMBEDDINGS_PROVIDER && Boolean(process.env.OLLAMA));
for (const vertex of [false, true]) {
  const hasCredentials = vertex
    ? process.env.AI_PROJECT && process.env.AI_LOCATION
    : process.env.AI_KEY;
  describe.skipIf(process.env.CI === "true" || !hasCredentials || !model || hasOllamaModel)(
    vertex ? "live Vertex embeddings" : "live Gemini API embeddings",
    () => {
      test("embeds text with the configured model and caches the result", async () => {
        const input = "What is the capital of France?";
        const result = await getGeminiEmbedding(input, { vertex, verbose: true });
        expect(result.model).toBe(model);
        expect(result.fromCache).toBe(false);
        expect(result.embedding.length).toBeGreaterThan(0);
        expect(result.embedding.every(Number.isFinite)).toBe(true);
        expect(await getGeminiEmbedding(input, { vertex })).toEqual({
          ...result,
          ...cacheHit,
        });
      });

      test.skipIf(!vertex || model !== "gemini-embedding-2")(
        "rejects oversized text instead of returning a partial vector",
        async () => {
          await expect(
            getGeminiEmbedding(" hearing".repeat(10000), { vertex, cache: false }),
          ).rejects.toThrow(/truncated|maximum number of tokens|token limit|sequence length/i);
        },
      );

      test.skipIf(!vertex || model !== "gemini-embedding-2")(
        "embeds a public Cloud Storage image directly",
        async () => {
          const result = await getGeminiEmbedding(
            "gs://cloud-samples-data/vertex-ai/llm/prompts/landmark1.png",
            {
              vertex,
              file: { type: "image" },
              cache: false,
            },
          );
          expect(result.embedding).toHaveLength(3072);
          expect(result.promptTokenCount).toBeGreaterThan(0);
          expect(result.estimatedCost).toBeGreaterThan(0);
        },
      );

      test.skipIf(model !== "gemini-embedding-2")("embeds MP3 audio", async () => {
        const result = await getGeminiEmbedding("test/data/ai/tone.mp3", {
          vertex,
          file: { type: "audio" },
          cache: false,
        });
        expect(result.embedding).toHaveLength(3072);
        expect(result.embedding.every(Number.isFinite)).toBe(true);
      });
    },
  );
}
