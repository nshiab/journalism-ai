import { test, describe, expect, vi } from "vite-plus/test";
import { readdir } from "node:fs/promises";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deepStrictEqual as assertEquals, rejects } from "node:assert/strict";
import askGemini from "../../src/ai/askGemini.ts";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import * as z from "zod";
import { ThinkingLevel } from "@google/genai";

test("reports a Gemini 4 Hydrogen estimate including reasoning tokens", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      candidates: [{ content: { parts: [{ text: "response" }] } }],
      usageMetadata: {
        promptTokenCount: 20_000,
        candidatesTokenCount: 5_000,
        thoughtsTokenCount: 3_000,
        totalTokenCount: 28_000,
      },
    }),
  );

  try {
    const result = await askGemini("Summarize these notes.", {
      apiKey: "test-key",
      model: "gemini-4-hydrogen",
      thinkingLevel: "low",
      cache: false,
    });

    expect(result.estimatedCost).toBeCloseTo(0.09);
  } finally {
    fetch.mockRestore();
  }
});

function inTemporaryDirectory(run: () => Promise<void>): Promise<void> {
  const originalDirectory = process.cwd();
  const temporaryDirectory = mkdtempSync(join(tmpdir(), "journalism-ai-"));
  process.chdir(temporaryDirectory);

  return run().finally(() => {
    process.chdir(originalDirectory);
    rmSync(temporaryDirectory, { recursive: true });
  });
}

test("caches Gemini responses by default and supports opting out", async () => {
  await inTemporaryDirectory(async () => {
    const originalFetch = globalThis.fetch;
    let requests = 0;
    globalThis.fetch = () => {
      requests++;
      return Promise.resolve(
        Response.json({
          candidates: [
            {
              content: { parts: [{ text: `response-${requests}` }], role: "model" },
              finishReason: "STOP",
            },
          ],
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 1,
            totalTokenCount: 2,
          },
        }),
      );
    };

    try {
      const first = await askGemini("default cache", {
        apiKey: "test-key",
        model: "test-model",
      });
      const second = await askGemini("default cache", {
        apiKey: "test-key",
        model: "test-model",
      });
      const uncachedFirst = await askGemini("disabled cache", {
        apiKey: "test-key",
        model: "test-model",
        cache: false,
      });
      const uncachedSecond = await askGemini("disabled cache", {
        apiKey: "test-key",
        model: "test-model",
        cache: false,
      });

      assertEquals(first.fromCache, false);
      assertEquals(second.fromCache, true);
      assertEquals(second.response, first.response);
      assertEquals(uncachedFirst.fromCache, false);
      assertEquals(uncachedSecond.fromCache, false);
      assertEquals(requests, 3);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("forwards remote files and per-video metadata and preserves it on cache hits", async () => {
  await inTemporaryDirectory(async () => {
    const requestBodies: unknown[] = [];
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const body: unknown = await new Request(input, init).json();
      requestBodies.push(body);
      return Response.json({ candidates: [{ content: { parts: [{ text: "description" }] } }] });
    });

    try {
      writeFileSync("clip.mp4", "video bytes");
      writeFileSync("note.txt", "local note");
      const youtube = "https://www.youtube.com/watch?v=0cBh_LwbkfE";
      const pdf = "https://example.com/report.pdf?download=1";
      const remoteText = "http://example.com/note.txt";
      const cloudVideo = "gs://example-bucket/clip.mp4";
      const videoMetadata = { startOffset: "0s", endOffset: "5s", fps: 0.5 };
      const options = {
        apiKey: "test-key",
        model: "test-model",
        files: [
          { path: youtube, type: "video", videoMetadata },
          { path: pdf, type: "pdf" },
          { path: remoteText, type: "text" },
          { path: cloudVideo, type: "video", videoMetadata: { endOffset: "10s" } },
          { path: "clip.mp4", type: "video", videoMetadata: { fps: 2 } },
          { path: "note.txt", type: "text" },
        ],
      } satisfies NonNullable<Parameters<typeof askGemini>[1]>;

      const first = await askGemini("Describe the files.", options);
      const cached = await askGemini("Describe the files.", options);

      assertEquals(first.fromCache, false);
      assertEquals(cached.fromCache, true);
      assertEquals(cached.files, options.files);
      expect(requestBodies).toHaveLength(1);
      expect(requestBodies[0]).not.toHaveProperty("contents.0.parts.1.fileData.mimeType");
      expect(requestBodies[0]).toMatchObject({
        contents: [
          {
            parts: [
              { text: "Describe the files." },
              { fileData: { fileUri: youtube }, videoMetadata },
              { fileData: { fileUri: pdf, mimeType: "application/pdf" } },
              { fileData: { fileUri: remoteText, mimeType: "text/plain" } },
              {
                fileData: { fileUri: cloudVideo, mimeType: "video/mp4" },
                videoMetadata: { endOffset: "10s" },
              },
              {
                inlineData: {
                  data: Buffer.from("video bytes").toString("base64"),
                  mimeType: "video/mp4",
                },
                videoMetadata: { fps: 2 },
              },
              { text: "local note" },
            ],
          },
        ],
      });
    } finally {
      fetch.mockRestore();
    }
  });
});

test("schedules fresh model HTTP requests while reusing cached responses", async () => {
  await inTemporaryDirectory(async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const body: unknown = await new Request(input, init).json();
      expect(body).toMatchObject({ generationConfig: { temperature: 0.4 } });
      return Response.json({ candidates: [{ content: { parts: [{ text: "answer" }] } }] });
    });
    const scheduleRequest = vi.fn(async (send: () => Promise<Response>) => send());
    try {
      const options = { apiKey: "test-key", model: "test-model", temperature: 0.4 };
      const first = await askGemini("A cacheable prompt", { ...options, scheduleRequest });
      const cached = await askGemini("A cacheable prompt", options);

      expect(first.response).toBe("answer");
      expect(cached.fromCache).toBe(true);
      expect(scheduleRequest).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally {
      fetch.mockRestore();
    }
  });
});

test("schedules each SDK retry and preserves a custom fetch", async () => {
  const attempts: string[] = [];
  const result = await askGemini("A retryable prompt", {
    apiKey: "test-key",
    model: "test-model",
    cache: false,
    scheduleRequest: (send) => {
      attempts.push("schedule");
      return send();
    },
    geminiParameters: {
      config: {
        temperature: 0.6,
        httpOptions: {
          retryOptions: { attempts: 2, initialDelay: 0.001, maxDelay: 0.001 },
          fetch: async (input, init) => {
            const body: unknown = await new Request(input, init).json();
            expect(body).toMatchObject({ generationConfig: { temperature: 0.6 } });
            attempts.push("fetch");
            if (attempts.length === 2) {
              return Response.json({ error: { message: "Unavailable" } }, { status: 503 });
            }
            return Response.json({ candidates: [{ content: { parts: [{ text: "retried" }] } }] });
          },
        },
      },
    },
  });

  expect(result.response).toBe("retried");
  expect(attempts).toEqual(["schedule", "fetch", "schedule", "fetch"]);
});

test("uses distinct cache entries for different geminiParameters overrides", async () => {
  await inTemporaryDirectory(async () => {
    let requests = 0;
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      requests++;
      return Promise.resolve(
        Response.json({
          candidates: [{ content: { parts: [{ text: `response-${requests}` }] } }],
        }),
      );
    });

    try {
      const options = { apiKey: "test-key", model: "test-model" };
      const prompt = "A cacheable prompt";
      const defaults = await askGemini(prompt, options);
      const warmerOptions = { ...options, geminiParameters: { config: { temperature: 0.5 } } };
      const warmer = await askGemini(prompt, warmerOptions);
      const hottest = await askGemini(prompt, {
        ...options,
        geminiParameters: { config: { temperature: 1 } },
      });
      const cached = await askGemini(prompt, warmerOptions);
      const emptyOverride = await askGemini(prompt, { ...options, geminiParameters: {} });
      const removedConfig = await askGemini(prompt, {
        ...options,
        geminiParameters: { config: undefined },
      });

      assertEquals(defaults.response, "response-1");
      assertEquals(warmer.response, "response-2");
      assertEquals(hottest.response, "response-3");
      assertEquals(cached.fromCache, true);
      assertEquals(cached.response, warmer.response);
      assertEquals(emptyOverride.response, defaults.response);
      assertEquals(emptyOverride.fromCache, true);
      assertEquals(removedConfig.response, "response-4");
      assertEquals(requests, 4);
    } finally {
      fetch.mockRestore();
    }
  });
});

test("bypasses the Gemini cache for custom fetch implementations and callable tools", async () => {
  await inTemporaryDirectory(async () => {
    const providerResponse = (text: string): Promise<Response> =>
      Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text }] } }] }));
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(() => providerResponse("tool"));

    try {
      const options = { apiKey: "test-key", model: "test-model" };
      const prompt = "A prompt with executable overrides";
      const first = await askGemini(prompt, {
        ...options,
        geminiParameters: { config: { httpOptions: { fetch: () => providerResponse("first") } } },
      });
      const second = await askGemini(prompt, {
        ...options,
        geminiParameters: { config: { httpOptions: { fetch: () => providerResponse("second") } } },
      });
      const callableTool = {
        tool: () => Promise.resolve({ functionDeclarations: [{ name: "lookup" }] }),
        callTool: () => Promise.resolve([]),
      };
      const cyclicTool = Object.assign(callableTool, { state: callableTool });
      const withTool = await askGemini(prompt, {
        ...options,
        geminiParameters: { config: { tools: [cyclicTool] } },
      });

      assertEquals(first.response, "first");
      assertEquals(second.response, "second");
      assertEquals(withTool.response, "tool");
      assertEquals(existsSync(".journalism-cache"), false);
    } finally {
      fetch.mockRestore();
    }
  });
});

test.skipIf(
  process.env.CI === "true" ||
    !process.env.AI_PROJECT ||
    !process.env.AI_LOCATION ||
    !process.env.AI_MODEL,
)("analyzes a clipped YouTube video on Vertex AI", async () => {
  const schema = z.object({ description: z.string().trim().min(1) });
  const schemaJson = z.toJSONSchema(schema);
  const result = await askGemini(
    "Describe one visible detail from this video in a short sentence.",
    {
      cache: false,
      files: [
        {
          path: "https://www.youtube.com/watch?v=0cBh_LwbkfE",
          type: "video",
          videoMetadata: { startOffset: "0s", endOffset: "5s", fps: 0.5 },
        },
      ],
      schemaJson,
      processResponse: (response) => schema.parse(response),
      geminiParameters: {
        config: {
          responseMimeType: "application/json",
          responseJsonSchema: schemaJson,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          maxOutputTokens: 1024,
          httpOptions: { retryOptions: { attempts: 1 } },
        },
      },
    },
  );
  expect(result.response.description).not.toHaveLength(0);
  console.log(
    `YouTube smoke test used ${result.totalTokens} tokens. ${result.response.description}`,
  );
});

const aiKey = process.env.AI_KEY || (process.env.AI_PROJECT && process.env.AI_LOCATION);
test("rejects disabled safety with an API key before making a request", async () => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = () => {
    requests++;
    throw new Error("Unexpected network request");
  };
  try {
    await rejects(
      askGemini("Paris?", {
        apiKey: "test-key",
        model: "test-model",
        safetyEnabled: false,
      }),
      { message: "Use safetyEnabled: true with Gemini API-key authentication." },
    );
    assertEquals(requests, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

describe.skipIf(process.env.CI === "true" || !aiKey || !process.env.AI_MODEL)("live Gemini", () => {
  if (existsSync("./.journalism-cache")) {
    rmSync("./.journalism-cache", { recursive: true });
  }

  test("should use a simple prompt", async () => {
    const result = await askGemini("What is the capital of France?");
    console.log(result);
    assertEquals(result.thinkingLevel, "low");
    assertEquals(result.safetyEnabled, false);
    assertEquals(true, true);
  });

  test("should specify a model directly", async () => {
    const result = await askGemini("What is the capital of France?", {
      model: "gemini-3.5-flash",
    });
    console.log(result);
    assertEquals(true, true);
  });

  test("should accumulate cost and tokens across multiple calls", async () => {
    const r1 = await askGemini("What is the capital of France?");
    const r2 = await askGemini("What is the capital of Canada?");
    const r3 = await askGemini("What is the capital of Spain?");
    const totalCost = (r1.estimatedCost ?? 0) + (r2.estimatedCost ?? 0) + (r3.estimatedCost ?? 0);
    const totalTokens = r1.totalTokens + r2.totalTokens + r3.totalTokens;
    console.log({ r1, r2, r3 });
    console.log("Total cost:", totalCost);
    console.log("Total tokens:", totalTokens);
    assertEquals(true, true);
  });

  test("should return structured JSON output", async () => {
    const schema = z.toJSONSchema(z.array(z.object({ name: z.string(), age: z.number() })));
    const result = await askGemini("Give me 3 random people.", {
      schemaJson: schema,
    });
    console.log(result);
    assertEquals(true, true);
  });

  test("should cache a response", async () => {
    const result = await askGemini("What is the capital of France?", {
      cache: true,
    });
    console.log(result);
    assertEquals(true, true);
  });

  test("should return cached response", async () => {
    const result = await askGemini("What is the capital of France?", {
      cache: true,
    });
    console.log(result);
    assertEquals(result.fromCache, true);
  });

  test("should cache structured output", async () => {
    const schema = z.toJSONSchema(
      z.array(
        z.object({
          name: z.string(),
          age: z.number(),
          gender: z.enum(["man", "woman"]),
        }),
      ),
    );
    const result = await askGemini("Give me 10 random people.", {
      schemaJson: schema,
      cache: true,
    });
    console.log(result);
    assertEquals(true, true);
  });

  test("should return cached structured output", async () => {
    const schema = z.toJSONSchema(
      z.array(
        z.object({
          name: z.string(),
          age: z.number(),
          gender: z.enum(["man", "woman"]),
        }),
      ),
    );
    const result = await askGemini("Give me 10 random people.", {
      schemaJson: schema,
      cache: true,
    });
    console.log(result);
    assertEquals(result.fromCache, true);
  });

  test("should answer without web search", async () => {
    const result = await askGemini("Who is Nael Shiab?");
    console.log(result);
    assertEquals(result.webSearch, false);
    assertEquals(true, true);
  });

  test("should answer with web search", async () => {
    const result = await askGemini("Who is Nael Shiab?", { webSearch: true });
    console.log(result);
    assertEquals(result.webSearch, true);
    assertEquals(true, true);
  });

  test("should not use cached response when web search changes", async () => {
    const withoutWebSearch = await askGemini("What is the latest public role held by Nael Shiab?", {
      cache: true,
    });
    const withWebSearch = await askGemini("What is the latest public role held by Nael Shiab?", {
      webSearch: true,
      cache: true,
    });
    console.log({ withoutWebSearch, withWebSearch });
    assertEquals(withoutWebSearch.webSearch, false);
    assertEquals(withWebSearch.webSearch, true);
    assertEquals(withWebSearch.fromCache, false);
  });

  test("should cache web search response", async () => {
    const result = await askGemini("Who is Nael Shiab?", {
      webSearch: true,
      cache: true,
    });
    console.log(result);
    assertEquals(result.webSearch, true);
    assertEquals(true, true);
  });

  test("should return cached web search response", async () => {
    const result = await askGemini("Who is Nael Shiab?", {
      webSearch: true,
      cache: true,
    });
    console.log(result);
    assertEquals(result.webSearch, true);
    assertEquals(result.fromCache, true);
  });

  test("should work with a system prompt", async () => {
    const result = await askGemini("Why is the sky blue?", {
      systemPrompt: "Always answer with rhymes.",
    });
    console.log(result);
    assertEquals(result.systemPrompt, "Always answer with rhymes.");
    assertEquals(true, true);
  });

  test("should use thinking level medium", async () => {
    const result = await askGemini(
      "Find the sum of all integer bases b > 9 for which 17b is a divisor of 97b. Return just the number.",
      { thinkingLevel: "medium" },
    );
    console.log(result);
    assertEquals(result.thinkingLevel, "medium");
    assertEquals(true, true);
  });

  test("should use thinking level high with cache", async () => {
    const result = await askGemini(
      "Find the sum of all integer bases b > 9 for which 17b is a divisor of 97b. Return just the number.",
      { thinkingLevel: "high", cache: true },
    );
    console.log(result);
    assertEquals(result.thinkingLevel, "high");
    assertEquals(true, true);
  });

  test("should not use cached response when thinking level changes", async () => {
    const withDefaultThinking = await askGemini("Find 12 * 13. Return just the number.", {
      cache: true,
    });
    const withThinking = await askGemini("Find 12 * 13. Return just the number.", {
      thinkingLevel: "medium",
      cache: true,
    });
    console.log({ withDefaultThinking, withThinking });
    assertEquals(withDefaultThinking.thinkingLevel, "low");
    assertEquals(withThinking.thinkingLevel, "medium");
    assertEquals(withThinking.fromCache, false);
  });

  test("should return cached thinking response", async () => {
    const result = await askGemini(
      "Find the sum of all integer bases b > 9 for which 17b is a divisor of 97b. Return just the number.",
      { thinkingLevel: "high", cache: true },
    );
    console.log(result);
    assertEquals(result.thinkingLevel, "high");
    assertEquals(result.fromCache, true);
  });

  test("should accept safetyEnabled false option", async () => {
    const result = await askGemini("What is the capital of France?", {
      safetyEnabled: false,
    });
    console.log(result);
    assertEquals(result.safetyEnabled, false);
    assertEquals(true, true);
  });

  test("should accept safetyEnabled true option", async () => {
    const result = await askGemini("What is the capital of France?", {
      safetyEnabled: true,
    });
    console.log(result);
    assertEquals(result.safetyEnabled, true);
    assertEquals(true, true);
  });

  test("should not use cached response when safetyEnabled changes", async () => {
    const prompt = "What color is a ripe banana? Return one word.";
    const withSafety = await askGemini(prompt, {
      safetyEnabled: true,
      cache: true,
    });
    const withoutSafety = await askGemini(prompt, {
      safetyEnabled: false,
      cache: true,
    });
    console.log({ withSafety, withoutSafety });
    assertEquals(withSafety.safetyEnabled, true);
    assertEquals(withoutSafety.safetyEnabled, false);
    assertEquals(withoutSafety.fromCache, false);
  });

  test("should use a text file", async () => {
    const result = await askGemini("What is the content of this text file?", {
      files: [{ path: "test/data/data.csv", type: "text" }],
    });
    console.log(result);
    assertEquals(true, true);
  });

  test("should analyze an audio file", async () => {
    const schema = z.toJSONSchema(z.object({ speaker: z.string(), approximateDate: z.string() }));
    const result = await askGemini(
      "Return an object with the name of the person talking and an approximate date of the speech.",
      {
        files: [{ path: "test/data/ai/speech.mp3", type: "audio" }],
        schemaJson: schema,
      },
    );
    console.log(result);
    assertEquals(true, true);
  });

  test("should analyze images", async () => {
    const images: string[] = [];
    for (const dirEntry of await readdir("test/data/ai/pictures", { withFileTypes: true })) {
      images.push(`test/data/ai/pictures/${dirEntry.name}`);
    }
    const schema = z.toJSONSchema(
      z.array(
        z.object({
          name: z.string().nullable(),
          description: z.string(),
          isPolitician: z.boolean(),
        }),
      ),
    );
    const result = await askGemini(
      "For each image return: name (person if recognizable, else null), description, isPolitician.",
      {
        files: images.map((p) => ({ path: p, type: "image" })),
        schemaJson: schema,
      },
    );
    console.log(result);
    assertEquals(true, true);
  });

  test("should analyze a video file", async () => {
    const schema = z.toJSONSchema(
      z.array(
        z.object({
          name: z.string(),
          timestamp: z.string(),
          mainEmotion: z.string(),
          transcript: z.string(),
        }),
      ),
    );
    const result = await askGemini(
      "Each time a new person talks, create a new object with name, timestamp, main emotion, transcript.",
      {
        files: [
          {
            path: "test/data/ai/The Ontario leaders' debate in 3 minutes 360.mp4",
            type: "video",
          },
        ],
        schemaJson: schema,
      },
    );
    console.log(result);
    assertEquals(true, true);
  });

  test("should analyze a pdf file", async () => {
    const schema = z.toJSONSchema(z.array(z.object({ date: z.string(), summary: z.string() })));
    const result = await askGemini(
      "Return a chronological list of important events with date and brief summary.",
      {
        files: [{ path: "test/data/ai/Piekut-en.pdf", type: "pdf" }],
        schemaJson: schema,
      },
    );
    console.log(result);
    assertEquals(true, true);
  });

  test("should use an image file from GCS", async () => {
    const result = await askGemini("What is in this image?", {
      files: [
        {
          path: "gs://nael_test_bucket/journalism-tests/cat.png",
          type: "image",
        },
      ],
    });
    console.log(result);
    assertEquals(true, true);
  });

  test("should use a video file from GCS", async () => {
    const result = await askGemini("What is happening in this video?", {
      files: [
        {
          path: "gs://nael_test_bucket/journalism-tests/debate.mp4",
          type: "video",
        },
      ],
    });
    console.log(result);
    assertEquals(true, true);
  });

  test("should use a pdf file from GCS", async () => {
    const result = await askGemini("What is this document about?", {
      files: [
        {
          path: "gs://nael_test_bucket/journalism-tests/piekut.pdf",
          type: "pdf",
        },
      ],
    });
    console.log(result);
    assertEquals(true, true);
  });

  test("should use an audio file from GCS", async () => {
    const result = await askGemini("What is this audio about?", {
      files: [
        {
          path: "gs://nael_test_bucket/journalism-tests/speech.mp3",
          type: "audio",
        },
      ],
    });
    console.log(result);
    assertEquals(true, true);
  });

  test("should use a text file from GCS", async () => {
    const result = await askGemini("What is the content of this text file?", {
      files: [
        {
          path: "gs://nael_test_bucket/journalism-tests/data.csv",
          type: "text",
        },
      ],
    });
    console.log(result);
    assertEquals(true, true);
  });
});
