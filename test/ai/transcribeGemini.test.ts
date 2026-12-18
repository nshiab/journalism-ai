import { cacheHit } from "./helpers/cacheHit.ts";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { transcribeGemini } from "../../src/index.ts";

const recording = "interview.WAV";
const model = "gemini-transcribe-1";
const options = { model, apiKey: "test-key" };

// Shortened from a synthetic French interview recorded with Vertex AI.
const parts = [
  {
    text: "Bonjour,",
    audioTranscription: {
      text: "Bonjour,",
      words: [{ word: "Bonjour,", startOffset: "0.120s", endOffset: "0.840s" }],
      languageCode: "fr",
    },
  },
  {
    text: "nous sommes à Montréal",
    audioTranscription: {
      text: "nous sommes à Montréal",
      words: [
        { word: "nous", startOffset: "0.840s", endOffset: "1.040s" },
        { word: "sommes", startOffset: "1.040s", endOffset: "1.320s" },
        { word: "à", startOffset: "1.320s", endOffset: "1.440s" },
        { word: "Montréal", startOffset: "1.440s", endOffset: "2s" },
      ],
      languageCode: "fr",
    },
  },
];
const response = {
  candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
  usageMetadata: {
    promptTokenCount: 933,
    candidatesTokenCount: 119,
    totalTokenCount: 1052,
    promptTokensDetails: [
      { modality: "TEXT", tokenCount: 60 },
      { modality: "AUDIO", tokenCount: 873 },
    ],
  },
};
const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json(response));

beforeEach(() => {
  writeFileSync(recording, "hello");
  vi.stubGlobal("fetch", fetch.mockReset());
  vi.stubEnv("AI_TRANSCRIPTION_MODEL", model);
  vi.stubEnv("AI_KEY", "test-key");
  vi.stubEnv("AI_PROJECT", undefined);
  vi.stubEnv("AI_LOCATION", undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("requests verbatim words, combines all parts once and preserves metadata on cache hits", async () => {
  const beforeRequest = vi.fn();
  const result = await transcribeGemini(recording, { beforeRequest });
  expect(result.durationMs).toBeGreaterThanOrEqual(0);
  expect(result.estimatedCost).toBeCloseTo(0.00198375, 10);
  expect(result).toEqual({
    text: "Bonjour, nous sommes à Montréal",
    words: [
      { text: "Bonjour,", start: 0.12, end: 0.84 },
      { text: "nous", start: 0.84, end: 1.04 },
      { text: "sommes", start: 1.04, end: 1.32 },
      { text: "à", start: 1.32, end: 1.44 },
      { text: "Montréal", start: 1.44, end: 2 },
    ],
    model,
    fromCache: false,
    cacheDurationMs: null,
    durationMs: result.durationMs,
    promptTokenCount: 933,
    outputTokenCount: 119,
    totalTokens: 1052,
    estimatedCost: result.estimatedCost,
  });
  const [url, init] = fetch.mock.calls[0];
  expect(url).toContain("/v1beta/models/gemini-transcribe-1:generateContent");
  if (typeof init.body !== "string") throw new Error("Expected JSON body");
  expect(JSON.parse(init.body)).toEqual({
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType: "audio/wav", data: Buffer.from("hello").toString("base64") } },
        ],
      },
    ],
    generationConfig: {
      audioTranscriptionConfig: { mode: "VERBATIM", wordTimestamp: true, diarization: false },
    },
  });
  writeFileSync("copy.wav", "hello");
  expect(await transcribeGemini("copy.wav", { beforeRequest })).toEqual({
    ...result,
    ...cacheHit,
  });
  expect(beforeRequest).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  await transcribeGemini(recording, { cache: false, beforeRequest });
  expect(beforeRequest).toHaveBeenCalledTimes(2);
  await transcribeGemini(recording, { ...options, vertex: true });
  await transcribeGemini(recording, { ...options, model: "different" });
  writeFileSync("interview.mp3", "hello");
  await transcribeGemini("interview.mp3");
  writeFileSync(recording, "changed");
  await transcribeGemini(recording);
  expect(fetch).toHaveBeenCalledTimes(6);
});

test("maps speaker labels to each word and caches labeled and plain transcripts separately", async () => {
  const settings = { ...options, vertex: true, model: "speaker-test" };
  const plain = await transcribeGemini(recording, settings);
  expect(plain.words[0]).not.toHaveProperty("speaker");
  expect(await transcribeGemini(recording, { ...settings, diarization: false })).toEqual({
    ...plain,
    ...cacheHit,
  });

  const labeled = parts.map(({ audioTranscription }, index) => ({
    audioTranscription: { ...audioTranscription, speakerLabel: `spk:${index}` },
  }));
  fetch.mockResolvedValueOnce(
    Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: labeled } }],
    }),
  );
  const withSpeakers = { ...settings, diarization: true };
  const result = await transcribeGemini(recording, withSpeakers);
  expect(result.fromCache).toBe(false);
  expect(result.text).toBe(plain.text);
  expect(result.words).toEqual(
    plain.words.map((word, index) => ({
      ...word,
      speaker: index === 0 ? "spk:0" : "spk:1",
    })),
  );
  const [, init] = fetch.mock.calls[1];
  if (typeof init.body !== "string") throw new Error("Expected JSON body");
  expect(JSON.parse(init.body)).toMatchObject({
    generationConfig: {
      audioTranscriptionConfig: { mode: "VERBATIM", wordTimestamp: true, diarization: true },
    },
  });
  expect(await transcribeGemini(recording, withSpeakers)).toEqual({ ...result, ...cacheHit });
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("preserves supplied speaker labels and omits missing ones on fresh and cached words", async () => {
  const settings = { ...options, diarization: true };
  const labeled = {
    audioTranscription: { ...parts[0].audioTranscription, speakerLabel: "spk:0" },
  };
  fetch.mockResolvedValueOnce(
    Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [labeled, parts[1]] } }],
    }),
  );
  const result = await transcribeGemini(recording, settings);
  expect(result.text).toBe("Bonjour, nous sommes à Montréal");
  expect(result.words[0].speaker).toBe("spk:0");
  for (const word of result.words.slice(1)) expect(word).not.toHaveProperty("speaker");
  const cached = await transcribeGemini(recording, settings);
  expect(cached).toStrictEqual({ ...result, ...cacheHit });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("passes through explicit null and empty speaker labels", async () => {
  const labeled = parts.map(({ audioTranscription }, index) => ({
    audioTranscription: { ...audioTranscription, speakerLabel: index === 0 ? null : "" },
  }));
  fetch.mockResolvedValueOnce(
    Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: labeled } }],
    }),
  );
  const result = await transcribeGemini(recording, { ...options, diarization: true, cache: false });
  expect(result.words.map(({ speaker }) => speaker)).toEqual([null, "", "", "", ""]);
});

test.each([
  { vertex: false, variable: "GOOGLE_GEMINI_BASE_URL" },
  { vertex: true, variable: "GOOGLE_VERTEX_BASE_URL" },
])("separates cached transcripts by $variable", async ({ vertex, variable }) => {
  const settings = { ...options, vertex };
  vi.stubEnv(variable, "https://first.test");
  await transcribeGemini(recording, settings);
  vi.stubEnv(variable, "https://second.test");
  expect((await transcribeGemini(recording, settings)).fromCache).toBe(false);
  expect((await transcribeGemini(recording, settings)).fromCache).toBe(true);
  expect(fetch.mock.calls.map(([url]) => new URL(url).origin)).toEqual([
    "https://first.test",
    "https://second.test",
  ]);
});

test("sends a Vertex Cloud Storage reference, and uses null for missing token counts and cost", async () => {
  const uri = "gs://archive/test.mp3";
  const settings = { ...options, vertex: true };
  fetch.mockResolvedValueOnce(Response.json({ candidates: response.candidates }));
  const result = await transcribeGemini(uri, settings);
  expect(result).toMatchObject({
    promptTokenCount: null,
    outputTokenCount: null,
    totalTokens: null,
    estimatedCost: null,
  });
  const [url, init] = fetch.mock.calls[0];
  expect(url).toContain("/v1/publishers/google/models/gemini-transcribe-1:generateContent");
  if (typeof init.body !== "string") throw new Error("Expected JSON body");
  expect(JSON.parse(init.body)).toMatchObject({
    contents: [{ parts: [{ fileData: { mimeType: "audio/mpeg", fileUri: uri } }] }],
  });
  expect((await transcribeGemini(uri, settings)).fromCache).toBe(true);
  expect((await transcribeGemini("gs://archive/different.mp3", settings)).fromCache).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test.each([
  { path: "video.mp4", data: "clip", mimeType: "video/mp4" },
  { path: "speech.unknown", data: "audio", mimeType: "application/octet-stream" },
  { path: "empty.wav", data: "", mimeType: "audio/wav" },
])("lets Gemini validate $path and propagates its error", async ({ path, data, mimeType }) => {
  writeFileSync(path, data);
  fetch.mockResolvedValueOnce(
    Response.json({ error: { code: 400, message: "Invalid recording" } }, { status: 400 }),
  );
  await expect(transcribeGemini(path, options)).rejects.toThrow("Invalid recording");
  const [, init] = fetch.mock.calls[0];
  if (typeof init.body !== "string") throw new Error("Expected JSON body");
  expect(JSON.parse(init.body)).toMatchObject({
    contents: [
      { parts: [{ inlineData: { data: Buffer.from(data).toString("base64"), mimeType } }] },
    ],
  });
  expect((await transcribeGemini(path, options)).fromCache).toBe(false);
});

test("passes Cloud Storage URIs to the Gemini Developer API", async () => {
  const fileUri = "gs://archive/file.wav";
  await transcribeGemini(fileUri, { ...options, vertex: false });
  const [url, init] = fetch.mock.calls[0];
  expect(url).toContain("/v1beta/models/");
  if (typeof init.body !== "string") throw new Error("Expected JSON body");
  expect(JSON.parse(init.body)).toMatchObject({
    contents: [{ parts: [{ fileData: { fileUri, mimeType: "audio/wav" } }] }],
  });
});

test("rejects invalid credentials and unreadable files before pacing and dispatch", async () => {
  const beforeRequest = vi.fn();
  const settings = { ...options, beforeRequest };
  await expect(transcribeGemini("missing.wav", settings)).rejects.toThrow(/ENOENT/);
  await expect(
    transcribeGemini(recording, { ...settings, credentials: "keys.json" }),
  ).rejects.toThrow(/cannot be combined/);
  await expect(
    transcribeGemini(recording, { credentials: "keys.json", beforeRequest }),
  ).rejects.toThrow(/project and location/);
  expect(beforeRequest).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

test("propagates upload size errors from both Gemini backends", async () => {
  for (const vertex of [false, true]) {
    fetch.mockResolvedValueOnce(
      Response.json(
        { error: { code: 413, message: "Request payload too large" } },
        { status: 413 },
      ),
    );
    await expect(transcribeGemini(recording, { ...options, vertex, cache: false })).rejects.toThrow(
      /Request payload too large/,
    );
  }
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("prevents dispatch when the request hook rejects and skips all disk caching when disabled", async () => {
  await expect(
    transcribeGemini(recording, {
      cache: false,
      beforeRequest: async () => {
        throw new Error("paused");
      },
    }),
  ).rejects.toThrow("paused");
  expect(fetch).not.toHaveBeenCalled();
  const files = () => (existsSync(".journalism-cache") ? readdirSync(".journalism-cache") : []);
  const before = files();
  await transcribeGemini(recording, { cache: false, model: "uncached" });
  expect(files()).toEqual(before);
});

test("never caches truncated, blocked, empty or partially timed transcripts", async () => {
  writeFileSync("bad.wav", "bad response");
  const audio = parts[0].audioTranscription;
  for (const candidate of [
    { finishReason: "MAX_TOKENS", content: { parts } },
    { finishReason: "SAFETY" },
    { finishReason: "STOP" },
    { content: { parts } },
    { finishReason: "STOP", content: { parts: [{ text: "" }] } },
    {
      finishReason: "STOP",
      content: { parts: [...parts, { audioTranscription: { ...audio, finished: false } }] },
    },
    {
      finishReason: "STOP",
      content: {
        parts: [
          ...parts,
          {
            audioTranscription: {
              ...audio,
              words: [{ word: "oops", startOffset: "2s", endOffset: "1s" }],
            },
          },
        ],
      },
    },
  ]) {
    fetch.mockResolvedValueOnce(Response.json({ candidates: [candidate] }));
    await expect(transcribeGemini("bad.wav", options)).rejects.toThrow(/incomplete/i);
  }
  expect((await transcribeGemini("bad.wav", options)).fromCache).toBe(false);
});

test("returns no cost estimate when the audio token count is missing or invalid", async () => {
  for (const tokenCount of [undefined, null, "873", -1, 1.5]) {
    fetch.mockResolvedValueOnce(
      Response.json({
        ...response,
        usageMetadata: {
          ...response.usageMetadata,
          promptTokensDetails: [{ modality: "AUDIO", tokenCount }],
        },
      }),
    );
    const result = await transcribeGemini(recording, { ...options, cache: false });
    expect(result.estimatedCost).toBeNull();
  }
});
