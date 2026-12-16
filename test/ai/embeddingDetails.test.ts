import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { GoogleAuth } from "google-auth-library";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { getEmbeddingIdentity, getGeminiEmbedding, getOllamaEmbedding } from "../../src/index.ts";

const model = "gemini-embedding-2";
const apiKey = "test-key";
const videoMetadata = { startOffset: "2s", endOffset: "4s", fps: 1 };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function mockGoogle(...responses: unknown[]) {
  const requests: { path: string; body: unknown; authorization: string | null }[] = [];
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    if (typeof init?.body !== "string") throw new Error("Expected a JSON request");
    requests.push({
      path: new URL(url instanceof Request ? url.url : url).pathname,
      body: JSON.parse(init.body),
      authorization: new Headers(init.headers).get("authorization"),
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
  expect(await getGeminiEmbedding(uri, options)).toEqual({ ...first, fromCache: true });
  expect(requests).toHaveLength(1);
  expect(requests[0].path).toMatch(/:embedContent$/);
  expect(requests[0].body).toMatchObject({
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

test("Developer API registers a bucket object before embedding and skips both requests on cache hits", async () => {
  vi.stubEnv("GOOGLE_GENAI_API_VERSION", undefined);
  const auth = vi
    .spyOn(GoogleAuth.prototype, "getRequestHeaders")
    .mockResolvedValue(new Headers({ authorization: "Bearer test" }));
  const uri = "gs://investigation/photo.png";
  const registered = "https://generativelanguage.googleapis.com/v1beta/files/registered";
  const requests = mockGoogle(
    { files: [{ uri: registered }] },
    {
      embeddings: [{ values: [1, 2] }],
      usageMetadata: { promptTokenCount: 258, totalTokenCount: 258 },
    },
  );
  const beforeRequest = vi.fn();
  const options = { model, apiKey, beforeRequest, file: { type: "image" } } satisfies NonNullable<
    Parameters<typeof getGeminiEmbedding>[1]
  >;
  const first = await getGeminiEmbedding(uri, options);
  expect(first.estimatedCost).toBe((258 * 0.45) / 1_000_000);
  expect(await getGeminiEmbedding(uri, options)).toEqual({ ...first, fromCache: true });
  expect(beforeRequest).toHaveBeenCalledTimes(2);
  expect(auth).toHaveBeenCalledTimes(1);
  expect(requests).toMatchObject([
    { path: "/v1beta/files:register", body: { uris: [uri] }, authorization: "Bearer test" },
    {
      path: "/v1/models/gemini-embedding-2:batchEmbedContents",
      authorization: null,
      body: {
        requests: [
          { content: { parts: [{ fileData: { fileUri: registered, mimeType: "image/png" } }] } },
        ],
      },
    },
  ]);
});

test("registration failure prevents embedding and leaves the request retryable", async () => {
  vi.spyOn(GoogleAuth.prototype, "getRequestHeaders").mockResolvedValue(new Headers());
  const requests = mockGoogle(
    { files: [] },
    { files: [{ uri: "files/retry" }] },
    { embeddings: [{ values: [1] }] },
  );
  const embed = () =>
    getGeminiEmbedding("gs://investigation/report.pdf", { apiKey, model, file: { type: "pdf" } });
  await expect(embed()).rejects.toThrow("registered file URI");
  await expect(embed()).resolves.toMatchObject({
    fromCache: false,
    promptTokenCount: null,
    totalTokens: null,
    estimatedCost: null,
  });
  expect(requests).toHaveLength(3);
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
  expect(result).toMatchObject({
    promptTokenCount: 10,
    totalTokens: 10,
    estimatedCost: null,
  });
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
    promptTokenCount: 12,
    totalTokens: 12,
    model: "local",
    fromCache: false,
  });
  expect(await getOllamaEmbedding("News", { ollama, model: "local" })).toEqual({
    ...result,
    fromCache: true,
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
    fromCache: true,
    durationMs: null,
    promptTokenCount: null,
    totalTokens: null,
    estimatedCost: null,
  });
  expect(beforeRequest).not.toHaveBeenCalled();
});
