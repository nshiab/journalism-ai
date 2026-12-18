import { cacheHit } from "./helpers/cacheHit.ts";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { transcribeOllama } from "../../src/index.ts";

// Shortened from the local server response for a synthetic interview.
const response = {
  task: "transcribe",
  duration: 34.9189375,
  text: "Bonjour. Et combien coûtera le nouveau pont ?",
  segments: [
    { id: 0, start: 0, end: 17.894125, text: "Bonjour." },
    { id: 1, start: 17.894125, end: 34.9189375, text: "Et combien coûtera le nouveau pont ?" },
  ],
};
const model = "gemma4:12b-mlx";
const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json(response));
const recording = "interview.wav";

beforeEach(() => {
  writeFileSync(recording, crypto.randomUUID());
  vi.stubGlobal("fetch", fetch.mockReset());
  vi.stubEnv("AI_TRANSCRIPTION_MODEL", model);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("sends the audio unchanged as multipart and returns the server's actual segments", async () => {
  const result = await transcribeOllama(recording);
  expect(result.durationMs).toBeGreaterThanOrEqual(0);
  expect(result).toEqual({
    text: response.text,
    segments: [
      { start: 0, end: 17.894125, text: "Bonjour." },
      { start: 17.894125, end: 34.9189375, text: "Et combien coûtera le nouveau pont ?" },
    ],
    durationSeconds: response.duration,
    durationMs: result.durationMs,
    fromCache: false,
    cacheDurationMs: null,
    model,
  });
  const [url, { body, method, redirect }] = fetch.mock.calls[0];
  expect(url).toBe("http://127.0.0.1:11434/v1/audio/transcriptions");
  expect(method).toBe("POST");
  expect(redirect).toBe("error");
  if (!(body instanceof FormData)) throw new Error("Expected multipart body");
  expect([...body.keys()]).toEqual(["model", "response_format", "file"]);
  expect(body.get("model")).toBe(model);
  expect(body.get("response_format")).toBe("verbose_json");
  const file = body.get("file");
  if (!(file instanceof Blob)) throw new Error("Expected audio");
  expect(file.type).toBe("audio/wav");
  expect(await file.text()).toBe(readFileSync(recording, "utf8"));
});

test("keeps hosts, models and contents separate and runs the hook only on dispatch", async () => {
  const beforeRequest = vi.fn();
  const ollama = {
    host: "https://example.test/proxy/",
    headers: { authorization: "Bearer private-key" },
  };
  const settings = { ollama, beforeRequest };
  const first = await transcribeOllama(recording, settings);
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe("https://example.test/proxy/v1/audio/transcriptions");
  expect(new Headers(init.headers).get("authorization")).toBe("Bearer private-key");
  writeFileSync("duplicate.wav", readFileSync(recording));
  expect(await transcribeOllama("duplicate.wav", settings)).toEqual({ ...first, ...cacheHit });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(beforeRequest).toHaveBeenCalledTimes(1);
  await transcribeOllama(recording, { ...settings, cache: false });
  await transcribeOllama(recording, { ...settings, model: "another" });
  await transcribeOllama(recording, { beforeRequest });
  writeFileSync(recording, "changed");
  await transcribeOllama(recording, settings);
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(beforeRequest).toHaveBeenCalledTimes(5);
  for (const name of readdirSync(".journalism-cache")) {
    expect(readFileSync(`.journalism-cache/${name}`, "utf8")).not.toContain("private-key");
  }
});

test("rejects empty query and fragment delimiters before dispatch", async () => {
  const beforeRequest = vi.fn();
  for (const host of ["https://example.test/proxy?", "https://example.test/proxy#"]) {
    await expect(transcribeOllama(recording, { ollama: { host }, beforeRequest })).rejects.toThrow(
      /query or a fragment/,
    );
  }
  expect(beforeRequest).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

test.each([
  { suffix: ".mp3", data: "audio", mimeType: "audio/mpeg" },
  { suffix: ".MP4", data: "clip", mimeType: "video/mp4" },
  { suffix: ".unknown", data: "speech", mimeType: "application/octet-stream" },
  { suffix: ".wav", data: "", mimeType: "audio/wav" },
])(
  "lets Ollama validate recording$suffix and propagates its error",
  async ({ suffix, data, mimeType }) => {
    const path = "interview" + suffix;
    writeFileSync(path, data);
    fetch.mockResolvedValueOnce(new Response("Invalid recording", { status: 400 }));
    await expect(transcribeOllama(path)).rejects.toThrow(/400.*Invalid recording/);
    const [, { body }] = fetch.mock.calls[0];
    if (!(body instanceof FormData)) throw new Error("Expected multipart body");
    const file = body.get("file");
    if (!(file instanceof File)) throw new Error("Expected recording");
    expect(file.name).toBe("recording" + suffix);
    expect(file.type).toBe(mimeType);
    expect(await file.text()).toBe(data);
    expect((await transcribeOllama(path)).fromCache).toBe(false);
  },
);

test("keeps identical content with different upload extensions separate in the cache", async () => {
  const audio = readFileSync(recording);
  for (const path of ["speech.unknown", "speech.other"]) {
    writeFileSync(path, audio);
    expect((await transcribeOllama(path)).fromCache).toBe(false);
  }
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("fails before dispatch on missing local files, invalid settings or a rejected hook", async () => {
  const beforeRequest = vi.fn();
  await expect(transcribeOllama("gs://archive/test.wav", { beforeRequest })).rejects.toThrow(
    /local file/,
  );
  await expect(transcribeOllama("missing.mp3", { beforeRequest })).rejects.toThrow(/ENOENT/);
  await expect(
    Reflect.apply(transcribeOllama, undefined, [recording, { ollama: {}, beforeRequest }]),
  ).rejects.toThrow(/ollama.host/);
  vi.stubEnv("AI_TRANSCRIPTION_MODEL", undefined);
  await expect(transcribeOllama(recording, { beforeRequest })).rejects.toThrow(
    /AI_TRANSCRIPTION_MODEL/,
  );
  expect(beforeRequest).not.toHaveBeenCalled();
  await expect(
    transcribeOllama(recording, {
      model,
      beforeRequest: async () => {
        throw new Error("paused");
      },
    }),
  ).rejects.toThrow("paused");
  expect(fetch).not.toHaveBeenCalled();
});

test("propagates failures, rejects incomplete transcripts and retries uncached", async () => {
  fetch.mockResolvedValueOnce(
    Response.json({ error: { message: "model not loaded" } }, { status: 404 }),
  );
  await expect(transcribeOllama(recording)).rejects.toThrow(/404.*model not loaded/);
  fetch.mockResolvedValueOnce(new Response("Recording too large", { status: 413 }));
  await expect(transcribeOllama(recording)).rejects.toThrow(/413.*Recording too large/);
  for (const change of [
    { text: "" },
    { segments: [] },
    { truncated: true },
    { finish_reason: "length" },
    { segments: [{ text: "Hello", start: 2, end: 1 }] },
  ]) {
    fetch.mockResolvedValueOnce(Response.json({ ...response, ...change }));
    await expect(transcribeOllama(recording)).rejects.toThrow(/incomplete/);
  }
  const result = await transcribeOllama(recording);
  expect(result.fromCache).toBe(false);
  expect((await transcribeOllama(recording)).fromCache).toBe(true);
});

test("discarding a corrupt cache entry allows the caller to retry", async () => {
  const files = () => readdirSync(".journalism-cache");
  const options = { model: "corrupt-cache-test" };
  await transcribeOllama(recording, options);
  const entry = files().find((name) => {
    const path = ".journalism-cache/" + name;
    return readFileSync(path, "utf8").includes('"model":"corrupt-cache-test"');
  });
  if (!entry) throw new Error("Expected cached transcript");
  writeFileSync(".journalism-cache/" + entry, JSON.stringify({ text: "invalid" }));
  await expect(transcribeOllama(recording, options)).rejects.toThrow(
    "Invalid cached transcription.",
  );
  expect((await transcribeOllama(recording, options)).fromCache).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(2);
});
