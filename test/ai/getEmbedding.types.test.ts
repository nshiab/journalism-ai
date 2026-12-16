import { test, expectTypeOf } from "vite-plus/test";
import { getEmbedding, getEmbeddingIdentity } from "../../src/index.ts";
type GetEmbeddingOptions = NonNullable<Parameters<typeof getEmbedding>[1]>;
import { Ollama } from "ollama";

test("embedding options are provider-aware at compile time", () => {
  const validOptions: GetEmbeddingOptions[] = [
    { model: "environment-model", cache: true, verbose: false },
    { provider: "gemini", model: "gemini-model", apiKey: "key" },
    {
      provider: "gemini",
      vertex: true,
      model: "vertex-model",
      project: "project",
      location: "location",
    },
    { provider: "gemini", vertex: true, credentials: "./vertex-service-account.json" },
    {
      provider: "gemini",
      vertex: true,
      credentials: { email: "account", privateKey: "private-key" },
    },
    {
      provider: "ollama",
      model: "ollama-model",
      contextWindow: 8_192,
      ollama: new Ollama(),
    },
  ];

  expectTypeOf(validOptions).toExtend<GetEmbeddingOptions[]>();
  expectTypeOf<{ model: string; apiKey: string }>().not.toExtend<GetEmbeddingOptions>();
  expectTypeOf<{ credentials: string }>().not.toExtend<GetEmbeddingOptions>();
  expectTypeOf<{ provider: "gemini"; credentials: string }>().not.toExtend<GetEmbeddingOptions>();
  expectTypeOf<{ provider: "ollama"; credentials: string }>().not.toExtend<GetEmbeddingOptions>();
  expectTypeOf<{
    provider: "gemini";
    model: string;
    contextWindow: number;
  }>().not.toExtend<GetEmbeddingOptions>();
  expectTypeOf<{
    provider: "ollama";
    model: string;
    apiKey: string;
  }>().not.toExtend<GetEmbeddingOptions>();
  expectTypeOf<{
    provider: "gemini";
    model: string;
    project: string;
    location: string;
  }>().not.toExtend<GetEmbeddingOptions>();
  expectTypeOf<{ model: string; ollama: true }>().not.toExtend<GetEmbeddingOptions>();

  if (validOptions.length !== 6) throw new Error("Invalid type fixture");
});

test("files need an explicit type and only videos accept metadata", () => {
  expectTypeOf<{ file: true }>().not.toExtend<GetEmbeddingOptions>();
  expectTypeOf<{ file: {} }>().not.toExtend<GetEmbeddingOptions>();
  expectTypeOf<{ file: { type: "auto" } }>().not.toExtend<GetEmbeddingOptions>();
  expectTypeOf<{
    file: { type: "pdf"; videoMetadata: { fps: number } };
  }>().not.toExtend<GetEmbeddingOptions>();
  expectTypeOf<{
    file: { type: "video"; videoMetadata: { fps: number } };
  }>().toExtend<GetEmbeddingOptions>();
  expectTypeOf<{
    provider: "ollama";
    ollama: { embed(request: { input: string }): Promise<{ embeddings: number[][] }> };
  }>().toExtend<GetEmbeddingOptions>();
});

test("both public embedding functions accept the same options", () => {
  expectTypeOf<
    NonNullable<Parameters<typeof getEmbeddingIdentity>[0]>
  >().toEqualTypeOf<GetEmbeddingOptions>();
});
