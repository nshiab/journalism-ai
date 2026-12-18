import { afterEach, expect, expectTypeOf, test, vi } from "vite-plus/test";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { Ollama } from "ollama";
import { z } from "zod";
import {
  askGemini,
  askGeminiPool,
  askOllama,
  getGeminiEmbedding,
  getOllamaEmbedding,
} from "../../src/index.ts";

const geminiOptions = { apiKey: "test-key", model: "gemini-3.5-flash", cache: false };
const geminiPayload = {
  candidates: [
    {
      content: {
        role: "model",
        parts: [{ text: "reason", thought: true }, { text: '{"value":7}' }],
      },
    },
  ],
  usageMetadata: {
    promptTokenCount: 10,
    candidatesTokenCount: 20,
    thoughtsTokenCount: 30,
    totalTokenCount: 60,
  },
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mockGemini(payload: unknown = geminiPayload, status = 200) {
  const requests: unknown[] = [];
  vi.stubGlobal("fetch", (_input: unknown, init?: RequestInit) => {
    if (typeof init?.body !== "string") throw new Error("Expected JSON provider request");
    const body: unknown = JSON.parse(init.body);
    requests.push(body);
    return Promise.resolve(Response.json(payload, { status }));
  });
  return requests;
}

function fakeOllama(content: string | (() => string), requests: unknown[], doneReason = "stop") {
  return new Ollama({
    host: "http://offline.example:11434",
    fetch: (_input, init) => {
      if (typeof init?.body !== "string") throw new Error("Expected JSON provider request");
      const body: unknown = JSON.parse(init.body);
      requests.push(body);
      return Promise.resolve(
        Response.json({
          message: {
            role: "assistant",
            content: typeof content === "string" ? content : content(),
            thinking: "thought",
          },
          done_reason: doneReason,
          prompt_eval_count: 2,
          eval_count: 3,
        }),
      );
    },
  });
}

test("Gemini generation and embeddings default to API v1", async () => {
  vi.stubEnv("GOOGLE_GENAI_USE_ENTERPRISE", undefined);
  vi.stubEnv("GOOGLE_GENAI_USE_VERTEXAI", undefined);
  vi.stubEnv("GOOGLE_GENAI_API_VERSION", undefined);
  const paths: string[] = [];
  vi.stubGlobal("fetch", (input: string | URL | Request) => {
    const path = new URL(input instanceof Request ? input.url : input).pathname;
    paths.push(path);
    const payload = path.endsWith(":batchEmbedContents")
      ? { embeddings: [{ values: [1, 2] }] }
      : geminiPayload;
    return Promise.resolve(Response.json(payload));
  });

  await askGemini("generate", geminiOptions);
  await getGeminiEmbedding("embed", {
    apiKey: "test-key",
    model: "gemini-embedding-001",
    cache: false,
  });

  expect(paths).toEqual([
    "/v1/models/gemini-3.5-flash:generateContent",
    "/v1/models/gemini-embedding-001:batchEmbedContents",
  ]);
});

test("Gemini defaults to low thinking for Hydrogen and caches the selected level", async () => {
  const requests = mockGemini();
  const options = { ...geminiOptions, model: "gemini-4-hydrogen", cache: true };
  const result = await askGemini("hydrogen default", options);
  const cached = await askGemini("hydrogen default", options);

  expect(result.thinkingLevel).toBe("low");
  expect(cached).toMatchObject({ thinkingLevel: "low", fromCache: true });
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    generationConfig: { thinkingConfig: { thinkingLevel: "LOW", includeThoughts: false } },
  });
  expect(requests[0]).not.toHaveProperty("generationConfig.thinkingConfig.thinkingBudget");
});

test.each([0, -1, 1024])(
  "Gemini sends an explicit thinking budget of %i",
  async (thinkingBudget) => {
    const requests = mockGemini();
    const result = await askGemini("question", { ...geminiOptions, thinkingBudget });

    expect(result.thinkingLevel).toBeNull();
    expect(requests[0]).toMatchObject({
      generationConfig: {
        thinkingConfig: { thinkingBudget, includeThoughts: thinkingBudget !== 0 },
      },
    });
    expect(requests[0]).not.toHaveProperty("generationConfig.thinkingConfig.thinkingLevel");
  },
);

test("Vertex Gemini forwards request controls and retains token, thought, and cost accounting", async () => {
  const requests = mockGemini();
  const schemaJson = z.toJSONSchema(z.object({ value: z.number() }));
  const result = await askGemini("question", {
    ...geminiOptions,
    vertex: true,
    systemPrompt: "system",
    schemaJson,
    thinkingLevel: "high",
    thinkingBudget: 0,
    safetyEnabled: false,
    temperature: 0.4,
    webSearch: true,
    processResponse: (response) => z.object({ value: z.number() }).parse(response),
  });
  expectTypeOf(result.response).toEqualTypeOf<{ value: number }>();
  expect(result).toMatchObject({
    response: { value: 7 },
    thoughts: "reason",
    promptTokenCount: 10,
    outputTokenCount: 20,
    thoughtsTokenCount: 30,
    totalTokens: 60,
    fromCache: false,
    estimatedCost: 0.000465,
  });
  expect(requests).toHaveLength(1);
  const { safetySettings } = z
    .object({ safetySettings: z.array(z.object({ threshold: z.string() })) })
    .parse(requests[0]);
  expect(safetySettings).toHaveLength(5);
  expect(safetySettings.every((setting) => setting.threshold === "BLOCK_NONE")).toBe(true);
  expect(requests[0]).toMatchObject({
    systemInstruction: { parts: [{ text: "system" }] },
    generationConfig: {
      temperature: 0.4,
      responseMimeType: "application/json",
      responseJsonSchema: schemaJson,
      thinkingConfig: { thinkingLevel: "HIGH", includeThoughts: true },
    },
    tools: [{ googleSearch: {} }],
  });
  expect(requests[0]).not.toHaveProperty("generationConfig.thinkingConfig.thinkingBudget");
});

test("Gemini appends local and GCS files in input order and merges SDK overrides", async () => {
  const requests = mockGemini();
  writeFileSync("article.txt", "local article");
  writeFileSync("photo.jpg", "image bytes");
  const result = await askGemini("question", {
    ...geminiOptions,
    files: [
      { path: "article.txt", type: "text" },
      { path: "photo.jpg", type: "image" },
      { path: "gs://bucket/file.pdf", type: "pdf" },
      { path: "gs://bucket/article.txt", type: "text" },
    ],
    geminiParameters: { config: { temperature: 0.7, maxOutputTokens: 123 } },
  });
  expect(requests[0]).toMatchObject({
    contents: [
      {
        parts: [
          { text: "question" },
          { text: "local article" },
          {
            inlineData: {
              data: Buffer.from("image bytes").toString("base64"),
              mimeType: "image/jpeg",
            },
          },
          { fileData: { fileUri: "gs://bucket/file.pdf", mimeType: "application/pdf" } },
          { fileData: { fileUri: "gs://bucket/article.txt", mimeType: "text/plain" } },
        ],
      },
    ],
    generationConfig: { temperature: 0.7, maxOutputTokens: 123 },
  });
  expect(requests[0]).not.toHaveProperty("generationConfig.thinkingConfig");
  expect(result.thinkingLevel).toBeNull();
});

test("Gemini uses the file extension for MIME hints and forwards unknown formats", async () => {
  const requests = mockGemini();
  writeFileSync("screen.PNG", "image");
  writeFileSync("speech.WAV", "audio");
  writeFileSync("scan.unknown", "scan");
  await askGemini("extract", {
    ...geminiOptions,
    files: [
      { path: "screen.PNG", type: "image" },
      { path: "https://example.org/photo.webp?width=1", type: "image" },
      { path: "speech.WAV", type: "audio" },
      { path: "gs://bucket/clip.mov", type: "video" },
      { path: "scan.unknown", type: "image" },
    ],
  });
  expect(requests[0]).toMatchObject({
    contents: [
      {
        parts: [
          { text: "extract" },
          { inlineData: { mimeType: "image/png" } },
          { fileData: { mimeType: "image/webp" } },
          { inlineData: { mimeType: "audio/wav" } },
          { fileData: { mimeType: "video/quicktime" } },
          {
            inlineData: {
              mimeType: "application/octet-stream",
              data: Buffer.from("scan").toString("base64"),
            },
          },
        ],
      },
    ],
  });
});

test.each(["Gemini", "Ollama"])(
  "%s rejects token-limited answers before processing or caching",
  async (provider) => {
    const requests =
      provider === "Gemini"
        ? mockGemini({
            candidates: [{ ...geminiPayload.candidates[0], finishReason: "MAX_TOKENS" }],
          })
        : [];
    const ollama = fakeOllama('{"value":7}', requests, "length");
    const processResponse = vi.fn();
    for (let i = 0; i < 2; i++) {
      const prompt = "extract without truncation";
      const result =
        provider === "Gemini"
          ? askGemini(prompt, { ...geminiOptions, cache: true, processResponse })
          : askOllama(prompt, { model: "test", ollama, cache: true, processResponse });
      await expect(result).rejects.toThrow(/truncated/i);
    }
    expect(processResponse).not.toHaveBeenCalled();
    expect(requests).toHaveLength(2);
  },
);

test("Gemini propagates provider errors without caching a failed request", async () => {
  const requests = mockGemini(
    { error: { code: 400, message: "thinking level is unsupported", status: "INVALID_ARGUMENT" } },
    400,
  );
  await expect(askGemini("failed", { ...geminiOptions, cache: true })).rejects.toThrow(
    "thinking level is unsupported",
  );
  expect(requests).toHaveLength(1);
  expect(requests[0]).toHaveProperty("generationConfig.thinkingConfig.thinkingLevel", "LOW");
});

test("Gemini cached responses retain null rates and raw data for changed async processors", async () => {
  const requests = mockGemini();
  vi.spyOn(Date, "now").mockReturnValue(1000);
  const options = { ...geminiOptions, cache: true, schemaJson: { type: "object" } };
  await askGemini("cache metadata", options);
  const result = await askGemini("cache metadata", {
    ...options,
    processResponse: async (value) => z.object({ value: z.number() }).parse(value).value * 2,
  });
  expectTypeOf(result.response).toEqualTypeOf<number>();
  expect(result).toMatchObject({
    response: 14,
    fromCache: true,
    tokensPerSecond: null,
    thoughts: "reason",
    totalTokens: 60,
    durationMs: 0,
  });
  expect(requests).toHaveLength(1);
});

function mockGeneration(provider: string, part = { text: "answer" }) {
  const requests: unknown[] =
    provider === "Gemini"
      ? mockGemini({
          ...geminiPayload,
          candidates: [{ content: { role: "model", parts: [part] } }],
        })
      : [];
  const ollama = fakeOllama(() => part.text, requests);
  const tokens =
    provider === "Gemini"
      ? { promptTokenCount: 10, outputTokenCount: 20, estimatedCost: 0.000465 }
      : { promptTokenCount: 2, outputTokenCount: 3 };
  const ask = (
    prompt: string,
    options: {
      schemaJson?: unknown;
      processResponse?: (response: unknown) => unknown;
    } = {},
  ) =>
    provider === "Gemini"
      ? askGemini(prompt, { ...geminiOptions, cache: true, ...options })
      : askOllama(prompt, { model: "test-model", ollama, ...options });
  return { requests, ask, tokens };
}

test.each(["Gemini", "Ollama"])(
  "%s retries malformed JSON without reusing the invalid answer",
  async (provider) => {
    const part = { text: "invalid JSON" };
    const { requests, ask } = mockGeneration(provider, part);
    const schemaJson = { type: "array", items: { type: "object" } };
    const request = () => ask("malformed batch", { schemaJson });
    await expect(request()).rejects.toThrow("Failed to parse response as JSON");
    part.text = "[]";
    await expect(request()).resolves.toMatchObject({ response: [], fromCache: false });
    expect(requests).toHaveLength(2);
  },
);

test.each(["Gemini", "Ollama"])(
  "%s caches only the corrected batch and preserves its usage",
  async (provider) => {
    const part = { text: '[{"value":1}]' };
    const { requests, ask, tokens } = mockGeneration(provider, part);
    const rows = z.array(z.object({ value: z.number() }));
    const error = new Error("Expected two rows");
    const processResponse = vi.fn(async (response: unknown) => {
      const batch = rows.parse(response);
      if (batch.length !== 2) throw error;
      return batch.map((row) => row.value);
    });
    const schemaJson = z.toJSONSchema(rows);
    const request = () => ask("return two rows", { schemaJson, processResponse });

    await expect(request()).rejects.toBe(error);
    expect(requests).toHaveLength(1);

    part.text = '[{"value":1},{"value":2}]';
    const corrected = await request();
    expect(corrected).toMatchObject({ ...tokens, fromCache: false, response: [1, 2] });
    await expect(request()).resolves.toMatchObject({
      ...tokens,
      fromCache: true,
      response: [1, 2],
      durationMs: corrected.durationMs,
    });
    expect(processResponse).toHaveBeenCalledTimes(3);
    expect(requests).toHaveLength(2);
  },
);

test.each(["Gemini", "Ollama"])(
  "%s evicts only the answer rejected by a new callback",
  async (provider) => {
    const { requests, ask } = mockGeneration(provider);
    await ask("keep");
    await ask("discard");
    const error = new Error("Invalid cached answer");
    const processResponse = () => {
      throw error;
    };
    await expect(ask("discard", { processResponse })).rejects.toBe(error);
    expect(requests).toHaveLength(2);
    await expect(ask("keep")).resolves.toMatchObject({ fromCache: true });
    await expect(ask("discard")).resolves.toMatchObject({ fromCache: false });
    expect(requests).toHaveLength(3);
  },
);

test("Gemini pool retries a failed callback with a fresh model response", async () => {
  const requests = mockGemini();
  const processResponse = vi
    .fn((value: unknown) => String(value))
    .mockImplementationOnce(() => {
      throw new Error("Failed to process response");
    });
  const { results, errors } = await askGeminiPool(
    [{ prompt: "retry callback", options: { ...geminiOptions, cache: true }, processResponse }],
    1,
    { retry: 1 },
  );

  expect(errors).toEqual([]);
  expect(results).toMatchObject([{ result: { fromCache: false, response: '{"value":7}' } }]);
  expect(processResponse).toHaveBeenCalledTimes(2);
  expect(requests).toHaveLength(2);
});

test("raw message overrides cannot silently discard attachments", async () => {
  const files = [{ path: "report.pdf", type: "pdf" }] satisfies NonNullable<
    Parameters<typeof askOllama>[1]
  >["files"];
  const beforeRequest = vi.fn();
  await expect(
    askOllama("read", { model: "test", files, beforeRequest, ollamaParameters: { messages: [] } }),
  ).rejects.toThrow("ollamaParameters.messages");
  await expect(
    askGemini("read", {
      ...geminiOptions,
      files,
      beforeRequest,
      geminiParameters: { contents: "replacement" },
    }),
  ).rejects.toThrow("geminiParameters.contents");
  expect(beforeRequest).not.toHaveBeenCalled();
});

test("Ollama sends binary files in order and caches the complete request", async () => {
  const requests: unknown[] = [];
  const options = { model: "test-model", ollama: fakeOllama("answer", requests) };
  const files = [
    { path: "report.pdf", type: "pdf" },
    { path: "clip.mp4", type: "video" },
    { path: "audio.wav", type: "audio" },
  ] satisfies NonNullable<Parameters<typeof askOllama>[1]>["files"];
  for (const { path, type } of files) writeFileSync(path, type);
  await askOllama("read", options);
  await askOllama("read", { ...options, files });
  expect(requests[1]).toMatchObject({
    messages: [{ images: files.map(({ type }) => Buffer.from(type).toString("base64")) }],
  });
  expect(await askOllama("read", { ...options, files })).toMatchObject({ files, fromCache: true });
  writeFileSync("new-location.pdf", "pdf");
  const moved = files.map((file) =>
    file.type === "pdf" ? { ...file, path: "new-location.pdf" } : file,
  );
  expect(await askOllama("read", { ...options, files: moved })).toMatchObject({
    files: moved,
    fromCache: true,
  });
  writeFileSync("report.pdf", "edited");
  expect((await askOllama("read", { ...options, files })).fromCache).toBe(false);
  expect(requests).toHaveLength(3);
});

test("Ollama reports its own attachment errors and failed requests are retried", async () => {
  const fetch = vi.fn(async () =>
    Response.json({ error: "Model rejected this file" }, { status: 400 }),
  );
  const ollama = new Ollama({ host: "http://offline.example:11434", fetch });
  writeFileSync("report.pdf", "%PDF");
  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(
      askOllama("extract", { model: "test", ollama, files: [{ path: "report.pdf", type: "pdf" }] }),
    ).rejects.toThrow("Model rejected this file");
  }
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("Ollama retains file order, reasoning, context, SDK overrides, and processor inference", async () => {
  const requests: unknown[] = [];
  writeFileSync("ollama-article.txt", "article text");
  writeFileSync("ollama-photo.jpg", "photo bytes");
  const result = await askOllama("question", {
    model: "test-model",
    cache: false,
    ollama: fakeOllama('{"value":7}', requests),
    schemaJson: z.toJSONSchema(z.object({ value: z.number() })),
    systemPrompt: "system",
    thinkingLevel: "low",
    contextWindow: 8192,
    temperature: 0.3,
    files: [
      { path: "ollama-article.txt", type: "text" },
      { path: "ollama-photo.jpg", type: "image" },
    ],
    ollamaParameters: { keep_alive: "5m", stream: true },
    processResponse: async (response) => z.object({ value: z.number() }).parse(response),
  });
  expectTypeOf(result.response).toEqualTypeOf<{ value: number }>();
  expect(result).toMatchObject({
    response: { value: 7 },
    thoughts: "thought",
    promptTokenCount: 2,
    outputTokenCount: 3,
    totalTokens: 5,
  });
  expect(requests[0]).toMatchObject({
    stream: false,
    truncate: false,
    shift: false,
    think: "low",
    keep_alive: "5m",
    options: { temperature: 0.3, num_ctx: 8192 },
    messages: [
      { role: "system", content: "system" },
      { role: "user", images: [Buffer.from("photo bytes").toString("base64")] },
      { role: "user", content: "Content from ollama-article.txt:\narticle text" },
    ],
  });
});

for (const schemaJson of [true, false]) {
  test(`Ollama preserves boolean JSON schema ${schemaJson} validation`, async () => {
    const requests: unknown[] = [];
    const result = askOllama("boolean schema", {
      model: "test-model",
      cache: false,
      ollama: fakeOllama('"value"', requests),
      schemaJson,
    });
    if (schemaJson) expect((await result).response).toBe("value");
    else await expect(result).rejects.toThrow();
    expect(requests[0]).toMatchObject({ format: schemaJson ? {} : { not: {} } });
  });
}

test("Ollama preserves cached metadata and invalidates schema-rejected cached responses", async () => {
  const requests: unknown[] = [];
  const options = {
    model: "test-model",
    ollama: fakeOllama('{"value":7}', requests),
    schemaJson: z.toJSONSchema(z.object({ value: z.number() })),
  };
  vi.spyOn(Date, "now").mockReturnValue(1000);
  await askOllama("cached schema", options);
  const cached = await askOllama("cached schema", {
    ...options,
    processResponse: (response) => z.object({ value: z.number() }).parse(response).value,
  });
  expect(cached).toMatchObject({
    response: 7,
    fromCache: true,
    tokensPerSecond: null,
    totalTokens: 5,
  });
  const files = readdirSync(".journalism-cache");
  const file = files.find((name) =>
    readFileSync(`.journalism-cache/${name}`, "utf8").includes('"prompt":"cached schema"'),
  );
  if (!file) throw new Error("Cache file missing");
  const value = z
    .record(z.string(), z.unknown())
    .parse(JSON.parse(readFileSync(`.journalism-cache/${file}`, "utf8")));
  writeFileSync(
    `.journalism-cache/${file}`,
    JSON.stringify({ ...value, response: { value: "invalid" } }),
  );
  await expect(askOllama("cached schema", options)).rejects.toThrow();
  expect((await askOllama("cached schema", options)).fromCache).toBe(false);
  expect(requests).toHaveLength(2);
});

for (const embeddings of [[], [[]], [[1, "bad"]]]) {
  test(`rejects malformed Ollama embedding ${JSON.stringify(embeddings)}`, async () => {
    const client = new Ollama({
      host: "http://offline.example:11434",
      fetch: () => Promise.resolve(Response.json({ embeddings })),
    });
    await expect(
      getOllamaEmbedding("text", {
        model: "test-model",
        cache: false,
        ollama: client,
      }),
    ).rejects.toThrow("Invalid response from the API");
  });
}

test("malformed cached Gemini metadata is rejected and removed before caller retry", async () => {
  const requests = mockGemini();
  const options = { ...geminiOptions, cache: true };
  await askGemini("invalid metadata", options);
  const file = readdirSync(".journalism-cache").find((name) =>
    readFileSync(`.journalism-cache/${name}`, "utf8").includes('"prompt":"invalid metadata"'),
  );
  if (!file) throw new Error("Cache file missing");
  const cached = z
    .record(z.string(), z.unknown())
    .parse(JSON.parse(readFileSync(`.journalism-cache/${file}`, "utf8")));
  writeFileSync(`.journalism-cache/${file}`, JSON.stringify({ ...cached, totalTokens: "invalid" }));
  await expect(askGemini("invalid metadata", options)).rejects.toThrow();
  expect(requests).toHaveLength(1);
  expect((await askGemini("invalid metadata", options)).fromCache).toBe(false);
  expect(requests).toHaveLength(2);
});

test("invalid cached vector elements are rejected and evicted before retry", async () => {
  const requests: unknown[] = [];
  const options = {
    model: "invalid-cache",
    ollama: {
      embeddingEndpoint: "http://offline.example:11434",
      embed: () => {
        requests.push("embed");
        return Promise.resolve({ embeddings: [[1, 2]] });
      },
    },
  } satisfies NonNullable<Parameters<typeof getOllamaEmbedding>[1]>;
  await getOllamaEmbedding("invalid cached vector", options);
  const file = readdirSync(".journalism-cache").find((name) => name.startsWith("getEmbedding-v3-"));
  if (!file) throw new Error("Embedding cache file missing");
  const saved = z
    .record(z.string(), z.unknown())
    .parse(JSON.parse(readFileSync(`.journalism-cache/${file}`, "utf8")));
  writeFileSync(
    `.journalism-cache/${file}`,
    JSON.stringify({ ...saved, embedding: [1, "invalid"] }),
  );
  await expect(getOllamaEmbedding("invalid cached vector", options)).rejects.toThrow(
    "Invalid cached embedding",
  );
  expect(requests).toHaveLength(1);
  await expect(getOllamaEmbedding("invalid cached vector", options)).resolves.toMatchObject({
    embedding: [1, 2],
    fromCache: false,
  });
  expect(requests).toHaveLength(2);
});

for (const provider of ["gemini", "ollama"]) {
  test(`${provider} caches the original response when async processors mutate their input`, async () => {
    const requests: unknown[] = provider === "gemini" ? mockGemini() : [];
    const client = fakeOllama('{"value":7}', requests);
    const schemaJson = z.toJSONSchema(z.object({ value: z.number() }));
    let callbacks = 0;
    for (const increment of [1, 2, 3]) {
      const processResponse = async (response: unknown) => {
        await Promise.resolve();
        callbacks++;
        if (
          typeof response !== "object" ||
          response === null ||
          !("value" in response) ||
          typeof response.value !== "number"
        ) {
          throw new Error("Expected a numeric value");
        }
        response.value += increment;
        return response;
      };
      const result =
        provider === "gemini"
          ? await askGemini("mutating processor", {
              ...geminiOptions,
              cache: true,
              schemaJson,
              processResponse,
            })
          : await askOllama("mutating processor", {
              model: "test-model",
              ollama: client,
              schemaJson,
              processResponse,
            });
      expect(result.response).toEqual({ value: 7 + increment });
      expect(result.fromCache).toBe(increment !== 1);
    }
    expect(callbacks).toBe(3);
    expect(requests).toHaveLength(1);
  });
}
