import { afterEach, expect, test, vi } from "vite-plus/test";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Ollama } from "ollama";
import { getEmbedding, getEmbeddingIdentity } from "../../src/index.ts";
import type { GetEmbeddingOptions } from "../../src/ai/embeddingOptions.ts";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const model = "gemini-embedding-2";
const data = Buffer.from([255, 0, 1]);
const encoded = data.toString("base64");

function recordRequests(response: unknown, status = 200) {
  const requests: unknown[] = [];
  function fetch(_url: unknown, init?: RequestInit) {
    if (typeof init?.body !== "string") throw new Error("Expected a JSON request");
    requests.push(JSON.parse(init.body));
    return Promise.resolve(Response.json(response, { status }));
  }
  return { requests, fetch };
}

test("Ollama receives literal text, UTF-8 file contents, or one structured media input", async () => {
  const { requests, fetch } = recordRequests({ embeddings: [[1, 2]] });
  const options: GetEmbeddingOptions = {
    provider: "ollama",
    model: "embeddinggemma-2:740m",
    contextWindow: 8192,
    ollama: new Ollama({ host: "http://example.test:11434", fetch }),
  };
  const path = "article.txt";
  writeFileSync(path, "Montréal");
  await getEmbedding(path, options);
  await getEmbedding(path, { ...options, file: { type: "text" } });
  writeFileSync("photo.png", data);
  writeFileSync("sound.wav", data);
  for (const [path, type] of [
    ["photo.png", "image"],
    ["sound.wav", "audio"],
  ] satisfies [string, "image" | "audio"][]) {
    expect(await getEmbedding(path, { ...options, file: { type } })).toEqual([1, 2]);
  }
  expect(requests).toEqual(
    [path, "Montréal", { image: encoded }, { audio: encoded }].map((input) => ({
      input,
      model: options.model,
      options: { num_ctx: 8192 },
    })),
  );
});

test("Ollama receives the original MP3 bytes and reports the decoder error", async () => {
  const path = "test/data/ai/tone.mp3";
  const error = "media[0]: not a PNG/JPEG/GIF/WebP or wav/ogg blob";
  const { requests, fetch } = recordRequests({ error }, 400);
  const ollama = new Ollama({ host: "http://example.test:11434", fetch });
  await expect(
    getEmbedding(path, {
      provider: "ollama",
      model: "embeddinggemma-2:740m",
      file: { type: "audio" },
      ollama,
    }),
  ).rejects.toThrow(error);
  expect(requests).toMatchObject([{ input: { audio: readFileSync(path, "base64") } }]);
});

test.each(["video", "pdf"] satisfies ("video" | "pdf")[])(
  "Ollama rejects %s before reading files, pacing or dispatch",
  async (type) => {
    const beforeRequest = vi.fn(() => {
      throw new Error("Unexpected Ollama dispatch");
    });
    const embed = vi.fn(async () => ({ embeddings: [[1]] }));
    const ollama = { embeddingEndpoint: "http://example.test", embed };
    const options: GetEmbeddingOptions = { model, file: { type }, beforeRequest };
    const error = new RegExp("Ollama.*" + type, "i");
    await expect(
      getEmbedding("missing", { ...options, provider: "ollama", ollama }),
    ).rejects.toThrow(error);
    vi.stubEnv("AI_EMBEDDINGS_PROVIDER", "ollama");
    await expect(getEmbedding("missing", options)).rejects.toThrow(error);
    expect(beforeRequest).not.toHaveBeenCalled();
    expect(embed).not.toHaveBeenCalled();
  },
);

test("file selection and read errors precede the request hook", async () => {
  const beforeRequest = vi.fn(() => {
    throw new Error("unexpected dispatch");
  });
  const options: GetEmbeddingOptions = { provider: "gemini", model, apiKey: "test", beforeRequest };
  for (const file of [
    true,
    {},
    { type: "auto" },
    { type: "audio", videoMetadata: { fps: 1 } },
    { type: "video", videoMetadata: { unknown: true } },
  ]) {
    await expect(getEmbedding("missing", Object.assign({}, options, { file }))).rejects.toThrow(
      /file|videoMetadata/i,
    );
  }
  await expect(getEmbedding("missing", { ...options, file: { type: "text" } })).rejects.toThrow(
    /ENOENT/,
  );
  await expect(getEmbedding(".", { ...options, file: { type: "text" } })).rejects.toThrow(/EISDIR/);
  await expect(getEmbedding("bad.png", { ...options, file: { type: "audio" } })).rejects.toThrow(
    /audio/,
  );
  expect(beforeRequest).not.toHaveBeenCalled();
});

test.each([false, true])(
  "Google sends a single content with accurate MIME types (vertex=%s)",
  async (vertex) => {
    const embedding = { values: [3, 4] };
    const { requests, fetch } = recordRequests(
      vertex ? { embedding } : { embeddings: [embedding] },
    );
    vi.stubGlobal("fetch", fetch);
    const options: GetEmbeddingOptions = {
      provider: "gemini",
      model,
      vertex,
      apiKey: "test",
      cache: false,
    };
    const videoMetadata = { startOffset: "1s", endOffset: "5s", fps: 0.5 };
    const cases: [string, NonNullable<GetEmbeddingOptions["file"]>, string][] = [
      ["photo.PNG", { type: "image" }, "image/png"],
      ["photo.jpg", { type: "image" }, "image/jpeg"],
      ["speech.mp3", { type: "audio" }, "audio/mp3"],
      ["tone.wav", { type: "audio" }, "audio/wav"],
      ["document.pdf", { type: "pdf" }, "application/pdf"],
      ["clip.mp4", { type: "video", videoMetadata }, "video/mp4"],
    ];
    for (const [path, file, mimeType] of cases) {
      writeFileSync(path, data);
      expect(await getEmbedding(path, { ...options, file })).toEqual([3, 4]);
      const part = {
        inlineData: { data: encoded, mimeType },
        ...(file.type === "video" ? { videoMetadata } : {}),
      };
      const content = { parts: [part] };
      expect(requests.at(-1)).toMatchObject(vertex ? { content } : { requests: [{ content }] });
    }
  },
);

test("file cache tracks MIME type and clip settings separately from vector identity", async () => {
  vi.stubEnv("AI_EMBEDDINGS_PROVIDER", "gemini");
  vi.stubEnv("AI_LOCATION", undefined);
  vi.stubEnv("AI_KEY", "test");
  const { requests, fetch } = recordRequests({ embeddings: [{ values: [5] }] });
  vi.stubGlobal("fetch", fetch);
  const beforeRequest = vi.fn();
  const options: GetEmbeddingOptions = {
    model,
    beforeRequest,
    file: { type: "video", videoMetadata: { fps: 1 } },
  };
  const path = "cache.mp4";
  writeFileSync(path, data);
  writeFileSync("copy.mp4", data);
  writeFileSync("copy.mpeg", data);
  expect(getEmbeddingIdentity(options)).toEqual(getEmbeddingIdentity({ model }));
  await getEmbedding(path, options);
  await getEmbedding("copy.mp4", options);
  expect(beforeRequest).toHaveBeenCalledTimes(1);
  await getEmbedding("copy.mpeg", options);
  await getEmbedding(path, { ...options, file: { type: "video", videoMetadata: { fps: 2 } } });
  await getEmbedding(path, {
    ...options,
    file: { type: "video", videoMetadata: { fps: 1, startOffset: "1s" } },
  });
  expect(requests).toHaveLength(4);
  expect(beforeRequest).toHaveBeenCalledTimes(4);
});

test("replacing a file with different bytes at the same path selects a new cache entry", async () => {
  const path = "report.txt";
  const inputs: string[] = [];
  const options: GetEmbeddingOptions = {
    provider: "ollama",
    model: "local",
    file: { type: "text" },
    ollama: {
      embeddingEndpoint: "http://example.test:11434",
      async embed({ input }) {
        inputs.push(input);
        return { embeddings: [[inputs.length]] };
      },
    },
  };

  writeFileSync(path, "first");
  expect(await getEmbedding(path, options)).toEqual([1]);
  writeFileSync(path, "other");
  expect(await getEmbedding(path, options)).toEqual([2]);
  expect(await getEmbedding(path, options)).toEqual([2]);
  writeFileSync(path, "first");
  expect(await getEmbedding(path, options)).toEqual([1]);
  expect(inputs).toEqual(["first", "other"]);
});

test("a custom Ollama adapter receives base64 media and the cache distinguishes the same bytes by type", async () => {
  const inputs: unknown[] = [];
  const options: GetEmbeddingOptions = {
    provider: "ollama",
    model: "local",
    ollama: {
      embeddingEndpoint: "http://example.test:11434",
      async embed({ input }: { input: string | { image: string } | { audio: string } }) {
        inputs.push(input);
        return { embeddings: [[inputs.length]] };
      },
    },
  };
  writeFileSync("media", data);
  expect(await getEmbedding("media", { ...options, file: { type: "image" } })).toEqual([1]);
  expect(await getEmbedding("media", { ...options, file: { type: "audio" } })).toEqual([2]);
  expect(await getEmbedding("media", { ...options, file: { type: "image" } })).toEqual([1]);
  expect(inputs).toEqual([{ image: encoded }, { audio: encoded }]);
});

test("a literal path still hits the pre-file text cache", async () => {
  const text = "./old.txt";
  const options: GetEmbeddingOptions = {
    provider: "ollama",
    model: "cached-text",
    beforeRequest: () => {
      throw new Error("Missed an existing text cache entry");
    },
  };
  const identity = getEmbeddingIdentity(options);
  const hash = createHash("sha256").update(JSON.stringify({ identity, text })).digest("hex");
  mkdirSync(".journalism-cache", { recursive: true });
  writeFileSync(`.journalism-cache/getEmbedding-v2-${hash}.json`, "[42]");
  expect(await getEmbedding(text, options)).toEqual([42]);
});
