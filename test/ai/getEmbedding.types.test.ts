import { expect, expectTypeOf, test } from "vite-plus/test";
import * as journalismAI from "../../src/index.ts";
import type { Ollama } from "ollama";

type GeminiOptions = NonNullable<Parameters<typeof journalismAI.getGeminiEmbedding>[1]>;
type OllamaOptions = NonNullable<Parameters<typeof journalismAI.getOllamaEmbedding>[1]>;

test("the embedding function selects the provider", () => {
  expect(journalismAI).not.toHaveProperty("getEmbedding");
  expectTypeOf<GeminiOptions>().not.toHaveProperty("provider");
  expectTypeOf<OllamaOptions>().not.toHaveProperty("provider");
  expectTypeOf<GeminiOptions>().not.toHaveProperty("ollama");
  expectTypeOf<GeminiOptions>().not.toHaveProperty("contextWindow");
  expectTypeOf<OllamaOptions>().not.toHaveProperty("apiKey");
  expectTypeOf<OllamaOptions>().not.toHaveProperty("credentials");
  expectTypeOf<OllamaOptions>().not.toHaveProperty("vertex");
  expectTypeOf<{ apiKey: string }>().toExtend<GeminiOptions>();
  expectTypeOf<{ credentials: string }>().toExtend<GeminiOptions>();
  expectTypeOf<{
    vertex: true;
    credentials: { email: string; privateKey: string };
    project: string;
    location: string;
  }>().toExtend<GeminiOptions>();
  expectTypeOf<{ ollama: Ollama; contextWindow: number }>().toExtend<OllamaOptions>();
  expectTypeOf<{
    ollama: {
      embed(request: { model: string; input: string }): Promise<{ embeddings: number[][] }>;
    };
  }>().toExtend<OllamaOptions>();
  expectTypeOf<{ ollama: true }>().not.toExtend<OllamaOptions>();
});

test("embedding options do not expose truncation controls", () => {
  expectTypeOf<OllamaOptions>().not.toHaveProperty("truncate");
  expectTypeOf<GeminiOptions>().not.toHaveProperty("autoTruncate");
  type Request = Parameters<NonNullable<OllamaOptions["ollama"]>["embed"]>[0];
  expectTypeOf<Request>().not.toHaveProperty("truncate");
});

test("files need an explicit type and only Gemini videos accept metadata", () => {
  expectTypeOf<{ file: true }>().not.toExtend<GeminiOptions | OllamaOptions>();
  expectTypeOf<{ file: {} }>().not.toExtend<GeminiOptions | OllamaOptions>();
  expectTypeOf<{ file: { type: "auto" } }>().not.toExtend<GeminiOptions | OllamaOptions>();
  expectTypeOf<{
    file: { type: "pdf"; videoMetadata: { fps: number } };
  }>().not.toExtend<GeminiOptions>();
  expectTypeOf<{
    file: { type: "video"; videoMetadata: { fps: number } };
  }>().toExtend<GeminiOptions>();
  expectTypeOf<{
    file: { type: "video"; videoMetadata: { fps: number } };
  }>().not.toExtend<OllamaOptions>();
  expectTypeOf<{ file: { type: "video" } }>().toExtend<OllamaOptions>();
  expectTypeOf<{ file: { type: "pdf" } }>().toExtend<OllamaOptions>();
  expectTypeOf<{ file: { type: "audio" } }>().toExtend<OllamaOptions>();
});
