import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import type { GoogleGenAIOptions } from "@google/genai";
import {
  askGemini,
  askGeminiPool,
  getGeminiEmbedding,
  getEmbeddingIdentity,
} from "../../src/index.ts";

const provider = vi.hoisted(() => ({
  client: vi.fn<(options: GoogleGenAIOptions) => void>(),
  generate: vi.fn(async (account?: string) => ({
    candidates: [{ content: { parts: [{ text: account ?? "default" }] } }],
    usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 3, totalTokenCount: 5 },
  })),
  embed: vi.fn(async (account?: string) => ({
    embeddings: [{ values: [account === undefined ? 0 : account.length] }],
  })),
}));

vi.mock("@google/genai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@google/genai")>();
  return {
    ...actual,
    GoogleGenAI: class {
      models;

      constructor(options: GoogleGenAIOptions) {
        provider.client(options);
        const credentials = options.googleAuthOptions?.credentials;
        const account =
          credentials && "client_email" in credentials ? credentials.client_email : undefined;
        this.models = {
          generateContent: () => provider.generate(account),
          embedContent: () => provider.embed(account),
        };
      }
    },
  };
});

const first = { email: "alpha@example.test", privateKey: "test-key-alpha" };
const second = { email: "second-account@example.test", privateKey: "test-key-second" };
const file = "vertex-service-account.json";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("AI_KEY", "ambient-api-key");
  vi.stubEnv("AI_PROJECT", "default-project");
  vi.stubEnv("AI_LOCATION", "us-central1");
  vi.stubEnv("GOOGLE_APPLICATION_CREDENTIALS", "default-service-account.json");
  writeFileSync(
    file,
    JSON.stringify({ client_email: second.email, private_key: second.privateKey }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
});

test("Gemini pool calls use different service accounts without changing the default account", async () => {
  const prompt = "Vertex generation cache scope";
  const options = { model: "gemini-3.5-flash", project: "selected-project" };
  const missingFile = "missing-service-account.json";
  const requests = [
    { id: "inline", prompt, options: { ...options, credentials: first } },
    { id: "file", prompt, options: { ...options, credentials: file } },
    { id: "missing", prompt, options: { ...options, credentials: missingFile } },
  ];
  const { results, errors } = await askGeminiPool(requests, 3);

  expect(errors).toEqual([
    {
      index: 2,
      request: { id: "missing", prompt, options },
      error: new Error("Unable to read the Vertex AI service-account JSON file."),
    },
  ]);
  expect(results.find(({ request }) => request.id === "inline")?.result.response).toBe(first.email);
  expect(results.find(({ request }) => request.id === "file")?.result.response).toBe(second.email);
  for (const { request } of results) expect(request.options).not.toHaveProperty("credentials");
  expect(requests[0].options.credentials).toEqual(first);

  for (const account of [first, second]) {
    expect(provider.client).toHaveBeenCalledWith({
      vertexai: true,
      project: "selected-project",
      location: "us-central1",
      googleAuthOptions: {
        credentials: { client_email: account.email, private_key: account.privateKey },
      },
    });
  }
  expect(process.env.GOOGLE_APPLICATION_CREDENTIALS).toBe("default-service-account.json");

  await expect(askGemini(prompt, { ...options, credentials: first })).resolves.toMatchObject({
    response: first.email,
    fromCache: true,
  });
  await expect(
    askGemini(prompt, { ...options, credentials: file, location: "us-east1" }),
  ).resolves.toMatchObject({
    response: second.email,
    fromCache: false,
  });
  await expect(
    askGemini(prompt, { ...options, vertex: true, location: "us-central1" }),
  ).resolves.toMatchObject({
    response: "default",
    fromCache: false,
  });
  expect(provider.generate).toHaveBeenCalledTimes(4);

  for (const name of readdirSync(".journalism-cache")) {
    const saved = readFileSync(`.journalism-cache/${name}`, "utf-8");
    for (const value of [first.privateKey, second.privateKey, file, missingFile]) {
      expect(saved).not.toContain(value);
    }
  }
});

test("embedding requests share a vector identity and keep service-account caches separate", async () => {
  const text = "Vertex embedding cache scope";
  const options = {
    vertex: true,
    model: "gemini-embedding-001",
  } satisfies NonNullable<Parameters<typeof getGeminiEmbedding>[1]>;
  expect(getEmbeddingIdentity({ ...options, provider: "gemini", credentials: file })).toEqual(
    getEmbeddingIdentity({ ...options, provider: "gemini" }),
  );
  vi.stubEnv("AI_KEY", undefined);
  await expect(getGeminiEmbedding(text, options)).resolves.toMatchObject({
    embedding: [0],
    fromCache: false,
  });
  vi.stubEnv("AI_KEY", "ambient-api-key");
  await expect(
    Promise.all([
      getGeminiEmbedding(text, { ...options, credentials: first }),
      getGeminiEmbedding(text, { ...options, credentials: file }),
    ]),
  ).resolves.toMatchObject([
    { embedding: [first.email.length], fromCache: false },
    { embedding: [second.email.length], fromCache: false },
  ]);

  for (const account of [first, second]) {
    expect(provider.client).toHaveBeenCalledWith({
      vertexai: true,
      project: "default-project",
      location: "us-central1",
      apiKey: undefined,
      googleAuthOptions: {
        credentials: { client_email: account.email, private_key: account.privateKey },
      },
    });
  }
  await expect(getGeminiEmbedding(text, { ...options, credentials: file })).resolves.toMatchObject({
    embedding: [second.email.length],
    fromCache: true,
  });
  expect(provider.embed).toHaveBeenCalledTimes(3);
  expect(process.env.GOOGLE_APPLICATION_CREDENTIALS).toBe("default-service-account.json");
});

test("the same PDF has separate cache entries for different Vertex service accounts", async () => {
  writeFileSync("report.pdf", "PDF fixture");
  const options = {
    model: "gemini-embedding-2",
    file: { type: "pdf" },
  } satisfies NonNullable<Parameters<typeof getGeminiEmbedding>[1]>;
  for (const credentials of [first, second, first]) {
    expect(await getGeminiEmbedding("report.pdf", { ...options, credentials })).toMatchObject({
      embedding: [credentials.email.length],
    });
  }
  expect(provider.embed).toHaveBeenCalledTimes(2);
});

test("environment and explicit API-key authentication work without service-account options", async () => {
  await askGemini("environment Vertex", { model: "gemini-3.5-flash", cache: false });
  expect(provider.client).toHaveBeenLastCalledWith({
    vertexai: true,
    project: "default-project",
    location: "us-central1",
  });

  await askGemini("Developer API", {
    model: "gemini-3.5-flash",
    apiKey: "explicit-api-key",
    cache: false,
  });
  expect(provider.client).toHaveBeenLastCalledWith({
    vertexai: undefined,
    project: undefined,
    location: undefined,
    apiKey: "explicit-api-key",
  });

  await getGeminiEmbedding("environment Vertex", { model: "gemini-embedding-001", cache: false });
  expect(provider.client).toHaveBeenLastCalledWith({
    vertexai: true,
    project: "default-project",
    location: "us-central1",
    apiKey: undefined,
  });

  await getGeminiEmbedding("Developer API", {
    vertex: false,
    model: "gemini-embedding-001",
    cache: false,
  });
  expect(provider.client).toHaveBeenLastCalledWith({
    vertexai: false,
    project: undefined,
    location: undefined,
    apiKey: "ambient-api-key",
  });

  await getGeminiEmbedding("Vertex Express Mode", {
    vertex: true,
    apiKey: "express-api-key",
    model: "gemini-embedding-001",
    cache: false,
  });
  expect(provider.client).toHaveBeenLastCalledWith({
    vertexai: true,
    project: undefined,
    location: undefined,
    apiKey: "express-api-key",
  });
});

test("invalid service-account options fail before constructing a provider client", async () => {
  writeFileSync("invalid-vertex.json", JSON.stringify({ private_key: first.privateKey }));
  writeFileSync("malformed-vertex.json", first.privateKey);

  await expect(askGemini("bad credential", { credentials: "invalid-vertex.json" })).rejects.toThrow(
    new Error("Vertex AI credentials must include a service-account email and private key."),
  );
  await expect(
    askGemini("malformed JSON", { credentials: "malformed-vertex.json" }),
  ).rejects.toThrow(new Error("Unable to read the Vertex AI service-account JSON file."));
  await expect(
    askGemini("mixed modes", { credentials: file, apiKey: "explicit-api-key" }),
  ).rejects.toThrow("cannot be combined with apiKey");
  await expect(askGemini("Developer API", { credentials: file, vertex: false })).rejects.toThrow(
    "cannot be combined with apiKey or vertex: false",
  );
  await expect(
    getGeminiEmbedding("mixed modes", {
      vertex: true,
      credentials: file,
      apiKey: "explicit-api-key",
      model: "gemini-embedding-001",
    }),
  ).rejects.toThrow("cannot be combined with apiKey");

  await expect(
    getGeminiEmbedding("Developer API", {
      model: "gemini-embedding-2",
      credentials: file,
      vertex: false,
    }),
  ).rejects.toThrow("vertex: false");

  vi.stubEnv("AI_LOCATION", undefined);
  await expect(
    getGeminiEmbedding("incomplete deployment", { model: "gemini-embedding-2", credentials: file }),
  ).rejects.toThrow("Vertex AI credentials require a project and location");
  await expect(askGemini("incomplete deployment", { credentials: file })).rejects.toThrow(
    "Vertex AI credentials require a project and location",
  );
  expect(provider.client).not.toHaveBeenCalled();
});
