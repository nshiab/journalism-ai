import { describe, expect, test, vi } from "vite-plus/test";
import { Ollama } from "ollama";
import { getOllamaEmbedding } from "../../src/index.ts";

test("caches by default and bypasses the cache without overwriting it", async () => {
  let requests = 0;
  const ollama = {
    embeddingEndpoint: "http://test-ollama.example:11434",
    embed: async () => ({ embeddings: [[++requests]] }),
  };
  const model = "test-model";
  const input = "Local reporting";
  const options = { model, ollama };
  const first = await getOllamaEmbedding(input, options);
  expect(first).toMatchObject({
    model,
    embedding: [1],
    fromCache: false,
    promptTokenCount: null,
    totalTokens: null,
  });
  expect(first).not.toHaveProperty("estimatedCost");
  const bypass = await getOllamaEmbedding(input, { ...options, cache: false });
  expect(bypass).toMatchObject({ embedding: [2], fromCache: false });
  expect(await getOllamaEmbedding(input, options)).toEqual({ ...first, fromCache: true });
  expect(requests).toBe(2);
});

test("dispatch uses the same client and context window as the cache key", async () => {
  const first = {
    embeddingEndpoint: "http://first.example",
    embed: vi.fn(async () => ({ embeddings: [[1]] })),
  };
  const second = {
    embeddingEndpoint: "http://second.example",
    embed: vi.fn(async () => ({ embeddings: [[2]] })),
  };
  const options = { model: "local", ollama: first, contextWindow: 2048 };
  const pending = getOllamaEmbedding("News", options);
  options.ollama = second;
  options.contextWindow = 8192;
  expect((await pending).embedding).toEqual([1]);
  expect(first.embed).toHaveBeenCalledWith({
    model: "local",
    input: "News",
    options: { num_ctx: 2048 },
  });
  expect(second.embed).not.toHaveBeenCalled();
});

test("chooses Ollama even when the environment points to Gemini", async () => {
  vi.stubEnv("AI_EMBEDDINGS_PROVIDER", "gemini");
  vi.stubEnv("AI_EMBEDDINGS_MODEL", "local-model");
  try {
    const embed = vi.fn(async () => ({ embeddings: [[1]] }));
    await getOllamaEmbedding("example", {
      ollama: { embeddingEndpoint: "http://example.test", embed },
    });
    expect(embed).toHaveBeenCalledWith(expect.objectContaining({ model: "local-model" }));
  } finally {
    vi.unstubAllEnvs();
  }
});

const model = process.env.AI_EMBEDDINGS_MODEL;
const hasOllama =
  process.env.AI_EMBEDDINGS_PROVIDER === "ollama" ||
  (!process.env.AI_EMBEDDINGS_PROVIDER && Boolean(process.env.OLLAMA));
describe.skipIf(process.env.CI === "true" || !model || !hasOllama)("live Ollama embeddings", () => {
  test("embeds text with the configured model and caches the result", async () => {
    const input = "What is the capital of France?";
    const result = await getOllamaEmbedding(input, { verbose: true });
    expect(result.model).toBe(model);
    expect(result.fromCache).toBe(false);
    expect(result.embedding.length).toBeGreaterThan(0);
    expect(result.embedding.every(Number.isFinite)).toBe(true);
    expect(await getOllamaEmbedding(input)).toEqual({ ...result, fromCache: true });
  });

  test("uses a custom client and context window", async () => {
    const result = await getOllamaEmbedding("Local reporting matters.", {
      ollama: new Ollama({ host: "http://127.0.0.1:11434" }),
      contextWindow: 8192,
    });
    expect(result.embedding.length).toBeGreaterThan(0);
    expect(result.embedding.every(Number.isFinite)).toBe(true);
  });

  test.skipIf(model !== "embeddinggemma-2:740m")(
    "surfaces Ollama's MP3 decoding error with EmbeddingGemma 2",
    async () => {
      await expect(
        getOllamaEmbedding("test/data/ai/tone.mp3", {
          file: { type: "audio" },
          cache: false,
        }),
      ).rejects.toThrow(/wav\/ogg/i);
    },
  );
});
