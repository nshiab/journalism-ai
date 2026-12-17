import { writeFileSync } from "node:fs";
import { Ollama } from "ollama";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { askGemini, askOllama } from "../../src/index.ts";

// Mock at the SDK boundary so Vertex project tests never load local credentials.
const generateContent = vi.hoisted(() =>
  vi.fn(async () => ({ candidates: [{ content: { parts: [{ text: "answer" }] } }] })),
);

vi.mock("@google/genai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@google/genai")>()),
  GoogleGenAI: class {
    models = { generateContent };
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

const model = "test-model";
const chat = vi.fn(async () =>
  Response.json({ message: { role: "assistant", content: "answer" } }),
);

function client(host = "http://first.example:11434") {
  return new Ollama({ host, fetch: chat });
}

for (const provider of ["Gemini", "Ollama"]) {
  const dispatch = provider === "Gemini" ? generateContent : chat;
  const ask = (
    prompt: string,
    options: {
      cache?: boolean;
      verbose?: boolean;
      processResponse?: (response: unknown) => unknown;
      beforeRequest?: () => void | Promise<void>;
      files?: { type: "text"; path: string }[];
    },
  ) =>
    provider === "Gemini"
      ? askGemini(prompt, { model, apiKey: "test-key", ...options })
      : askOllama(prompt, { model, ollama: client(), ...options });

  test(`${provider} logs only the final result when verbose is enabled`, async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const prompt = "Verbose generation";
    const first = await ask(prompt, {});
    expect(log).not.toHaveBeenCalled();
    const hit = await ask(prompt, {
      verbose: true,
      processResponse: (value) => ({ processed: value }),
    });
    expect(hit.fromCache).toBe(true);
    expect(hit.response).toEqual({ processed: first.response });
    const fresh = await ask(prompt, { verbose: true, cache: false });
    expect(fresh.fromCache).toBe(false);
    await ask(prompt, { verbose: false });
    expect(log.mock.calls).toEqual([[hit], [fresh]]);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  test(`${provider} awaits beforeRequest only for uncached calls`, async () => {
    const prompt = "Await the hook";
    const beforeRequest = vi.fn(async () => {
      await Promise.resolve();
      expect(dispatch).not.toHaveBeenCalled();
    });
    const first = await ask(prompt, { beforeRequest });
    expect(first).toMatchObject({ fromCache: false, cacheDurationMs: null });
    expect(beforeRequest).toHaveBeenCalledOnce();
    const changedHook = vi.fn();
    const hit = await ask(prompt, { beforeRequest: changedHook });
    expect(hit.fromCache).toBe(true);
    expect(hit.cacheDurationMs).toBeGreaterThanOrEqual(0);
    expect(hit.durationMs).toBe(first.durationMs);
    expect(changedHook).not.toHaveBeenCalled();
    const bypass = await ask(prompt, { beforeRequest: changedHook, cache: false });
    expect(bypass).toMatchObject({ fromCache: false, cacheDurationMs: null });
    expect(changedHook).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  test(`${provider} skips dispatch when the request hook rejects`, async () => {
    const beforeRequest = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error("stopped"));
    await expect(ask("Retry after a rejection", { beforeRequest })).rejects.toThrow("stopped");
    expect(dispatch).not.toHaveBeenCalled();
    expect((await ask("Retry after a rejection", {})).fromCache).toBe(false);
    expect(dispatch).toHaveBeenCalledOnce();
  });

  test(`${provider} reads changes to local files at the same path`, async () => {
    const path = `${provider}.txt`;
    const read = () => ask("Summarize this file", { files: [{ type: "text", path }] });
    writeFileSync(path, "First edition");
    expect((await read()).fromCache).toBe(false);
    expect((await read()).fromCache).toBe(true);
    writeFileSync(path, "Second edition");
    expect((await read()).fromCache).toBe(false);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });
}

test("Ollama distinguishes request overrides and custom endpoints", async () => {
  const ask = (seed: number, host?: string) =>
    askOllama("Choose a headline", {
      model,
      ollama: client(host),
      ollamaParameters: { options: { seed } },
    });

  expect((await ask(1)).fromCache).toBe(false);
  expect((await ask(2)).fromCache).toBe(false);
  expect((await ask(2, "http://second.example:11434")).fromCache).toBe(false);
  expect((await ask(1)).fromCache).toBe(true);
  expect(chat).toHaveBeenCalledTimes(3);
});

test("Gemini distinguishes backends, projects and locations with identical generation settings", async () => {
  const ask = (options: NonNullable<Parameters<typeof askGemini>[1]>) =>
    askGemini("Compare deployments", { model, safetyEnabled: true, ...options });
  const gemini = { apiKey: "test-key" };
  const vertex = { vertex: true, project: "first", location: "us-central1" };

  expect((await ask(gemini)).fromCache).toBe(false);
  expect((await ask({ ...gemini, vertex: true })).fromCache).toBe(false);
  expect((await ask(vertex)).fromCache).toBe(false);
  expect((await ask({ ...vertex, project: "second" })).fromCache).toBe(false);
  expect((await ask({ ...vertex, location: "us-east1" })).fromCache).toBe(false);
  vi.stubEnv("AI_PROJECT", vertex.project);
  vi.stubEnv("AI_LOCATION", vertex.location);
  expect((await ask({})).fromCache).toBe(true);
  expect(generateContent).toHaveBeenCalledTimes(5);
});

test("Ollama sends the seed used for caching even if beforeRequest changes the options", async () => {
  const ollama = client();
  const send = vi.spyOn(ollama, "chat");
  const prompt = "Freeze Ollama options";
  const options = { seed: 1 };
  await askOllama(prompt, {
    model,
    ollama,
    ollamaParameters: { options },
    beforeRequest() {
      options.seed = 2;
    },
  });

  expect(options.seed).toBe(2);
  expect(send.mock.calls[0][0]).toMatchObject({ options: { seed: 1 } });
  const cached = await askOllama(prompt, {
    model,
    ollama,
    ollamaParameters: { options: { seed: 1 } },
  });
  expect(cached).toMatchObject({ fromCache: true, response: "answer" });
  expect(send).toHaveBeenCalledOnce();
});

test("Gemini sends the config used for caching even if beforeRequest changes the options", async () => {
  const prompt = "Freeze Gemini options";
  const config = { temperature: 0.2 };
  const options = { model, apiKey: "test-key" };
  await askGemini(prompt, {
    ...options,
    geminiParameters: { config },
    beforeRequest() {
      config.temperature = 0.8;
    },
  });

  expect(config.temperature).toBe(0.8);
  expect(generateContent.mock.calls).toMatchObject([[{ config: { temperature: 0.2 } }]]);
  const cached = await askGemini(prompt, {
    ...options,
    geminiParameters: { config: { temperature: 0.2 } },
  });
  expect(cached).toMatchObject({ fromCache: true, response: "answer" });
  expect(generateContent).toHaveBeenCalledOnce();
});

test("Vertex cache follows SDK deployment defaults when vertex is explicit", async () => {
  const ask = () => askGemini("SDK defaults", { model, vertex: true });
  vi.stubEnv("GOOGLE_CLOUD_PROJECT", "first-project");
  vi.stubEnv("GOOGLE_CLOUD_LOCATION", "us-central1");
  expect((await ask()).fromCache).toBe(false);
  vi.stubEnv("GOOGLE_CLOUD_PROJECT", "second-project");
  expect((await ask()).fromCache).toBe(false);
  vi.stubEnv("GOOGLE_CLOUD_LOCATION", "us-east1");
  expect((await ask()).fromCache).toBe(false);
  expect((await ask()).fromCache).toBe(true);
  expect(generateContent).toHaveBeenCalledTimes(3);
});
