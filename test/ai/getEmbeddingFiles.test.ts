import { afterEach, expect, test, vi } from "vite-plus/test";
import { readFileSync, writeFileSync } from "node:fs";
import { Ollama } from "ollama";
import { getGeminiEmbedding, getOllamaEmbedding, getEmbeddingIdentity } from "../../src/index.ts";

type GeminiOptions = NonNullable<Parameters<typeof getGeminiEmbedding>[1]>;
type OllamaOptions = NonNullable<Parameters<typeof getOllamaEmbedding>[1]>;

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
  const options: OllamaOptions = {
    model: "embeddinggemma-2:740m",
    contextWindow: 8192,
    ollama: new Ollama({ host: "http://example.test:11434", fetch }),
  };
  const path = "article.txt";
  writeFileSync(path, "Montréal");
  await getOllamaEmbedding(path, options);
  await getOllamaEmbedding(path, { ...options, file: { type: "text" } });
  writeFileSync("photo.png", data);
  writeFileSync("sound.wav", data);
  for (const [path, type] of [
    ["photo.png", "image"],
    ["sound.wav", "audio"],
  ] satisfies [string, "image" | "audio"][]) {
    expect((await getOllamaEmbedding(path, { ...options, file: { type } })).embedding).toEqual([
      1, 2,
    ]);
  }
  expect(requests).toEqual(
    [path, "Montréal", { image: encoded }, { audio: encoded }].map((input) => ({
      input,
      model: options.model,
      truncate: false,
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
    getOllamaEmbedding(path, {
      model: "embeddinggemma-2:740m",
      file: { type: "audio" },
      ollama,
    }),
  ).rejects.toThrow(error);
  expect(requests).toMatchObject([{ input: { audio: readFileSync(path, "base64") } }]);
});

test.each(["video", "pdf"] satisfies ("video" | "pdf")[])(
  "Ollama receives the %s bytes and returns its own format error",
  async (type) => {
    const path = type === "video" ? "clip.mp4" : "report.pdf";
    writeFileSync(path, data);
    const error = `Unsupported ${type} input for this model`;
    const { requests, fetch } = recordRequests({ error }, 400);
    const ollama = new Ollama({ host: "http://example.test:11434", fetch });
    await expect(getOllamaEmbedding(path, { model, file: { type }, ollama })).rejects.toThrow(
      error,
    );
    expect(requests).toMatchObject([{ input: { [type]: encoded }, truncate: false }]);
  },
);

test("file selection and read errors precede the request hook", async () => {
  const beforeRequest = vi.fn(() => {
    throw new Error("unexpected dispatch");
  });
  const options: GeminiOptions = { model, apiKey: "test", beforeRequest };
  for (const file of [
    true,
    {},
    { type: "auto" },
    { type: "audio", videoMetadata: { fps: 1 } },
    { type: "video", videoMetadata: { unknown: true } },
  ]) {
    await expect(
      getGeminiEmbedding("missing", Object.assign({}, options, { file })),
    ).rejects.toThrow(/file|videoMetadata/i);
  }
  const file = { type: "video", videoMetadata: { startOffset: "5s" } };
  await expect(
    Reflect.apply(getOllamaEmbedding, undefined, ["missing", { model, beforeRequest, file }]),
  ).rejects.toThrow(/videoMetadata/);
  await expect(
    getGeminiEmbedding("missing", { ...options, file: { type: "text" } }),
  ).rejects.toThrow(/ENOENT/);
  await expect(getGeminiEmbedding(".", { ...options, file: { type: "text" } })).rejects.toThrow(
    /EISDIR/,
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
    const options: GeminiOptions = {
      model,
      vertex,
      apiKey: "test",
      cache: false,
    };
    writeFileSync("article.txt", "Montréal");
    await getGeminiEmbedding("article.txt", { ...options, file: { type: "text" } });
    const textContent = { parts: [{ text: "Montréal" }] };
    expect(requests[0]).toMatchObject(
      vertex
        ? { content: textContent, embedContentConfig: { autoTruncate: false } }
        : { requests: [{ content: textContent }] },
    );
    const videoMetadata = { startOffset: "1s", endOffset: "5s", fps: 0.5 };
    const cases: [string, NonNullable<GeminiOptions["file"]>, string][] = [
      ["photo.PNG", { type: "image" }, "image/png"],
      ["photo.jpg", { type: "image" }, "image/jpeg"],
      ["speech.mp3", { type: "audio" }, "audio/mpeg"],
      ["recording.m4a", { type: "audio" }, "audio/mp4"],
      ["recording", { type: "audio" }, "application/octet-stream"],
      ["mismatch.png", { type: "audio" }, "image/png"],
      ["tone.wav", { type: "audio" }, "audio/wav"],
      ["document.pdf", { type: "pdf" }, "application/pdf"],
      ["clip.mp4", { type: "video", videoMetadata }, "video/mp4"],
    ];
    for (const [path, file, mimeType] of cases) {
      writeFileSync(path, data);
      expect((await getGeminiEmbedding(path, { ...options, file })).embedding).toEqual([3, 4]);
      const part = {
        inlineData: { data: encoded, mimeType },
        ...(file.type === "video" ? { videoMetadata } : {}),
      };
      const content = { parts: [part] };
      expect(requests.at(-1)).toMatchObject(
        vertex
          ? { content, embedContentConfig: { autoTruncate: false } }
          : { requests: [{ content }] },
      );
    }
  },
);

test("Vertex receives unknown file formats and invalid sampling rates and returns its own error", async () => {
  const message = "The provided video format is unsupported";
  const { requests, fetch } = recordRequests(
    { error: { code: 400, message, status: "INVALID_ARGUMENT" } },
    400,
  );
  vi.stubGlobal("fetch", fetch);
  const fileUri = "gs://bucket/video.unknown";
  const videoMetadata = { fps: 0 };
  await expect(
    getGeminiEmbedding(fileUri, {
      model,
      vertex: true,
      apiKey: "test",
      file: { type: "video", videoMetadata },
    }),
  ).rejects.toThrow(message);
  expect(requests).toMatchObject([
    {
      content: {
        parts: [{ fileData: { fileUri, mimeType: "application/octet-stream" }, videoMetadata }],
      },
    },
  ]);
});

test("file cache tracks MIME type and clip settings separately from vector identity", async () => {
  vi.stubEnv("AI_EMBEDDINGS_PROVIDER", "ollama");
  vi.stubEnv("AI_LOCATION", undefined);
  vi.stubEnv("AI_KEY", "test");
  const { requests, fetch } = recordRequests({ embeddings: [{ values: [5] }] });
  vi.stubGlobal("fetch", fetch);
  const beforeRequest = vi.fn();
  const options: GeminiOptions = {
    model,
    beforeRequest,
    file: { type: "video", videoMetadata: { fps: 1 } },
  };
  const path = "cache.mp4";
  writeFileSync(path, data);
  writeFileSync("copy.mp4", data);
  writeFileSync("copy.mpeg", data);
  expect(getEmbeddingIdentity({ ...options, provider: "gemini" })).toEqual(
    getEmbeddingIdentity({ model, provider: "gemini" }),
  );
  await getGeminiEmbedding(path, options);
  await getGeminiEmbedding("copy.mp4", options);
  expect(beforeRequest).toHaveBeenCalledTimes(1);
  await getGeminiEmbedding("copy.mpeg", options);
  await getGeminiEmbedding(path, {
    ...options,
    file: { type: "video", videoMetadata: { fps: 2 } },
  });
  await getGeminiEmbedding(path, {
    ...options,
    file: { type: "video", videoMetadata: { fps: 1, startOffset: "1s" } },
  });
  expect(requests).toHaveLength(4);
  expect(beforeRequest).toHaveBeenCalledTimes(4);
});

test("replacing a file with different bytes at the same path selects a new cache entry", async () => {
  const path = "report.txt";
  const inputs: unknown[] = [];
  const options: OllamaOptions = {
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
  expect((await getOllamaEmbedding(path, options)).embedding).toEqual([1]);
  writeFileSync(path, "other");
  expect((await getOllamaEmbedding(path, options)).embedding).toEqual([2]);
  expect((await getOllamaEmbedding(path, options)).embedding).toEqual([2]);
  writeFileSync(path, "first");
  expect((await getOllamaEmbedding(path, options)).embedding).toEqual([1]);
  expect(inputs).toEqual(["first", "other"]);
});

test("a custom Ollama adapter receives base64 media and the cache distinguishes the same bytes by type", async () => {
  const inputs: unknown[] = [];
  const options: OllamaOptions = {
    model: "local",
    ollama: {
      embeddingEndpoint: "http://example.test:11434",
      async embed({ input }) {
        inputs.push(input);
        return { embeddings: [[inputs.length]] };
      },
    },
  };
  writeFileSync("media", data);
  expect(
    (await getOllamaEmbedding("media", { ...options, file: { type: "image" } })).embedding,
  ).toEqual([1]);
  expect(
    (await getOllamaEmbedding("media", { ...options, file: { type: "audio" } })).embedding,
  ).toEqual([2]);
  expect(
    (await getOllamaEmbedding("media", { ...options, file: { type: "image" } })).embedding,
  ).toEqual([1]);
  expect(inputs).toEqual([{ image: encoded }, { audio: encoded }]);
});
