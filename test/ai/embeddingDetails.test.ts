import { cacheHit } from "./helpers/cacheHit.ts";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { getEmbeddingIdentity, getGeminiEmbedding, getOllamaEmbedding } from "../../src/index.ts";

const model = "gemini-embedding-2";
const apiKey = "test-key";
const videoMetadata = { startOffset: "2s", endOffset: "4s", fps: 1 };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mockGoogle(...responses: unknown[]) {
  const requests: { path: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    if (typeof init?.body !== "string") throw new Error("Expected a JSON request");
    requests.push({
      path: new URL(url instanceof Request ? url.url : url).pathname,
      body: JSON.parse(init.body),
    });
    return Response.json(responses.shift());
  });
  return requests;
}

test("Vertex sends the bucket URI and clip directly and preserves the original usage on a hit", async () => {
  const response = {
    embedding: { values: [4, 5] },
    usageMetadata: {
      promptTokenCount: 152,
      totalTokenCount: 152,
      promptTokensDetails: [
        { modality: "VIDEO", tokenCount: 132 },
        { modality: "AUDIO", tokenCount: 20 },
      ],
    },
  };
  const requests = mockGoogle(response, response, response, response);
  const uri = "gs://investigation/interview.MP4";
  const beforeRequest = vi.fn();
  const options = {
    model,
    apiKey,
    vertex: true,
    beforeRequest,
    file: { type: "video", videoMetadata },
  } satisfies NonNullable<Parameters<typeof getGeminiEmbedding>[1]>;
  const first = await getGeminiEmbedding(uri, options);
  expect(first.durationMs).toBeGreaterThanOrEqual(0);
  expect(first).toMatchObject({
    embedding: [4, 5],
    model,
    fromCache: false,
    promptTokenCount: 152,
    totalTokens: 152,
    estimatedCost: (132 * 12 + 20 * 6.5) / 1_000_000,
  });
  expect(await getGeminiEmbedding(uri, options)).toEqual({ ...first, ...cacheHit });
  expect(requests).toHaveLength(1);
  expect(requests[0].path).toMatch(/:embedContent$/);
  expect(requests[0].body).toMatchObject({
    embedContentConfig: { autoTruncate: false },
    content: { parts: [{ fileData: { fileUri: uri, mimeType: "video/mp4" }, videoMetadata }] },
  });

  await getGeminiEmbedding(uri, { ...options, cache: false });
  await getGeminiEmbedding(uri, {
    ...options,
    file: { type: "video", videoMetadata: { ...videoMetadata, fps: 2 } },
  });
  await getGeminiEmbedding("gs://investigation/other.mp4", options);
  expect(beforeRequest).toHaveBeenCalledTimes(4);
  expect(requests).toHaveLength(4);
});

test.each([true, false])(
  "Developer API rejects bucket files before pacing or dispatch with cache=%s",
  async (cache) => {
    const requests = mockGoogle();
    const beforeRequest = vi.fn();
    await expect(
      getGeminiEmbedding("gs://investigation/report.pdf", {
        apiKey,
        model,
        cache,
        beforeRequest,
        file: { type: "pdf" },
      }),
    ).rejects.toThrow("Cloud Storage (gs://) files require Vertex AI");
    expect(beforeRequest).not.toHaveBeenCalled();
    expect(requests).toHaveLength(0);
  },
);

test("Developer API treats a bucket URI without a file option as text and preserves missing usage", async () => {
  const requests = mockGoogle({ embeddings: [{ values: [1] }] });
  const input = "gs://investigation/report.pdf";
  await expect(getGeminiEmbedding(input, { apiKey, model })).resolves.toMatchObject({
    embedding: [1],
    fromCache: false,
    promptTokenCount: null,
    totalTokens: null,
    estimatedCost: null,
  });
  expect(requests[0].body).toMatchObject({ requests: [{ content: { parts: [{ text: input }] } }] });
});

test("reads token counts from the Vertex predict response when usageMetadata is absent", async () => {
  const requests = mockGoogle({
    predictions: [{ embeddings: { values: [1], statistics: { token_count: 10 } } }],
  });
  const result = await getGeminiEmbedding("News", {
    apiKey,
    vertex: true,
    model: "text-embedding-005",
  });
  expect(requests[0].path).toMatch(/:predict$/);
  expect(requests[0].body).toMatchObject({ parameters: { autoTruncate: false } });
  expect(result).toMatchObject({
    promptTokenCount: 10,
    totalTokens: 10,
    estimatedCost: null,
  });
});

test.each([
  { model, response: { embedding: { values: [1] }, truncated: true } },
  {
    model: "text-embedding-005",
    response: { predictions: [{ embeddings: { values: [1], statistics: { truncated: true } } }] },
  },
])("Vertex rejects a truncated $model response before caching it", async ({ model, response }) => {
  const requests = mockGoogle(response, response);
  for (let i = 0; i < 2; i++) {
    await expect(getGeminiEmbedding("long input", { apiKey, vertex: true, model })).rejects.toThrow(
      /truncated/i,
    );
  }
  expect(requests).toHaveLength(2);
});

test("extra JavaScript options cannot enable truncation", async () => {
  const options = { model, truncate: true, autoTruncate: true, cache: false };
  const requests = mockGoogle({ embedding: { values: [1] } });
  await getGeminiEmbedding("News", { ...options, apiKey, vertex: true });
  expect(requests[0].body).toMatchObject({ embedContentConfig: { autoTruncate: false } });

  const embed = vi.fn(async () => ({ embeddings: [[1]] }));
  await getOllamaEmbedding("News", {
    ...options,
    ollama: { embeddingEndpoint: "http://offline.example", embed },
  });
  expect(embed).toHaveBeenCalledWith(expect.objectContaining({ truncate: false }));
});

test("Ollama reports nanoseconds and input tokens without Gemini pricing", async () => {
  const ollama = {
    embeddingEndpoint: "http://test.local",
    embed: async () => ({ embeddings: [[1]], prompt_eval_count: 12, total_duration: 2_500_000 }),
  };
  const result = await getOllamaEmbedding("News", { ollama, model: "local" });
  expect(result).toEqual({
    embedding: [1],
    durationMs: 2.5,
    cacheDurationMs: null,
    promptTokenCount: 12,
    totalTokens: 12,
    model: "local",
    fromCache: false,
  });
  expect(await getOllamaEmbedding("News", { ollama, model: "local" })).toEqual({
    ...result,
    ...cacheHit,
  });
  await expect(
    getOllamaEmbedding("gs://bucket/photo.png", {
      model: "local",
      ollama,
      file: { type: "image" },
    }),
  ).rejects.toThrow("local file");
});

test("a v2 vector-only cache hit needs no request and has no invented usage, timing or cost", async () => {
  const text = "./report.txt";
  const identity = getEmbeddingIdentity({ provider: "gemini", model, apiKey });
  const hash = createHash("sha256").update(JSON.stringify({ identity, text })).digest("hex");
  mkdirSync(".journalism-cache", { recursive: true });
  writeFileSync(`.journalism-cache/getEmbedding-v2-${hash}.json`, "[42]");
  const beforeRequest = vi.fn(() => {
    throw new Error("Unexpected cache miss");
  });
  expect(await getGeminiEmbedding(text, { model, apiKey, beforeRequest })).toEqual({
    embedding: [42],
    model,
    ...cacheHit,
    durationMs: null,
    promptTokenCount: null,
    totalTokens: null,
    estimatedCost: null,
  });
  expect(beforeRequest).not.toHaveBeenCalled();
});

test("Gemini logs the original request metrics on a hit and stays quiet by default", async () => {
  vi.spyOn(Date, "now").mockReturnValue(0);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const requests = mockGoogle({
    embedding: { values: [0.123, 0.456] },
    usageMetadata: { promptTokenCount: 10, totalTokenCount: 12 },
  });
  const uri = "gs://investigation/scan.png?signature=secret";
  const options = {
    model,
    apiKey,
    vertex: true,
    file: { type: "image" },
  } satisfies NonNullable<Parameters<typeof getGeminiEmbedding>[1]>;
  const first = await getGeminiEmbedding(uri, options);
  expect(log).not.toHaveBeenCalled();
  const cached = await getGeminiEmbedding(uri, { ...options, verbose: true });
  expect(cached).toEqual({ ...first, ...cacheHit });
  expect(requests).toHaveLength(1);
  expect(log.mock.calls).toEqual([
    [
      "Embedding",
      {
        provider: "gemini",
        backend: "vertex",
        model,
        inputType: "image",
        preview: "scan.png",
        dimensions: 2,
        cache: "hit",
        cacheDurationMs: Number(cached.cacheDurationMs?.toFixed(3)),
        originalRequest: {
          duration: "0 ms",
          promptTokenCount: 10,
          totalTokens: 12,
          estimatedCostUSD: 0.0000045,
        },
      },
    ],
  ]);
});

test("Gemini logs missing token counts and cost as null when caching is disabled", async () => {
  vi.spyOn(Date, "now").mockReturnValue(0);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  mockGoogle({ embeddings: [{ values: [1] }] });
  await getGeminiEmbedding("News", { apiKey, model, verbose: true, cache: false });
  expect(log).toHaveBeenCalledWith("Embedding", {
    provider: "gemini",
    backend: "gemini-api",
    model,
    inputType: "text",
    preview: "News",
    dimensions: 1,
    cache: "disabled",
    request: {
      duration: "0 ms",
      promptTokenCount: null,
      totalTokens: null,
      estimatedCostUSD: null,
    },
  });
});

test("Ollama logs a short preview and metrics for fresh and cached results", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const embed = vi.fn(async () => ({
    embeddings: [[0.123, 0.456, 0.789]],
    total_duration: 2_500_000,
    prompt_eval_count: 0,
  }));
  const options = {
    model: "local",
    ollama: { embeddingEndpoint: "http://test.local", embed },
    verbose: true,
  };
  const prefix = "A".repeat(50);
  const input = prefix + "hidden text";
  const first = await getOllamaEmbedding(input, options);
  const cached = await getOllamaEmbedding(input, options);
  expect(cached).toEqual({ ...first, ...cacheHit });
  expect(await getOllamaEmbedding(input, { ...options, verbose: false })).toEqual({
    ...cached,
    ...cacheHit,
  });
  expect(embed).toHaveBeenCalledTimes(1);
  const summary = {
    provider: "ollama",
    backend: "ollama",
    model: "local",
    inputType: "text",
    preview: prefix + "...",
    dimensions: 3,
  };
  const request = { duration: "2.5 ms", promptTokenCount: 0, totalTokens: 0 };
  expect(log.mock.calls).toEqual([
    ["Embedding", { ...summary, cache: "miss", request }],
    [
      "Embedding",
      {
        ...summary,
        cache: "hit",
        cacheDurationMs: Number(cached.cacheDurationMs?.toFixed(3)),
        originalRequest: request,
      },
    ],
  ]);
});
