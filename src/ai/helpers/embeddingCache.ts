import { createHash } from "node:crypto";
import { z } from "zod";
import type { getEmbeddingIdentity } from "../getEmbeddingIdentity.ts";
import { initCache, readCache, writeCache } from "./cache.ts";
import formatDuration from "./formatDuration.ts";
import readEmbeddingFile from "./readEmbeddingFile.ts";

const vector = z.array(z.number()).min(1);
const resultSchema = z.object({
  embedding: vector,
  model: z.string(),
  fromCache: z.boolean(),
  durationMs: z.number().nonnegative().nullable(),
  promptTokenCount: z.number().nonnegative().nullable(),
  totalTokens: z.number().nonnegative().nullable(),
  estimatedCost: z.number().nonnegative().nullable().optional(),
});

export async function prepareEmbedding(
  input: string,
  identity: ReturnType<typeof getEmbeddingIdentity>,
  options: { file?: Parameters<typeof readEmbeddingFile>[1]; cache?: boolean; verbose?: boolean },
  vertexAccount?: string,
) {
  const file =
    options.file === undefined
      ? undefined
      : await readEmbeddingFile(input, options.file, identity.provider);
  if (options.verbose) {
    console.log(`\n${file ? "File" : "Text"} for ${identity.model}:`);
    console.log(input.length > 50 ? `${input.slice(0, 50)}...` : input);
  }
  if (options.cache === false) return { file };

  const key = {
    identity,
    text: file ? undefined : input,
    file: file
      ? {
          type: file.type,
          mimeType: file.mimeType,
          videoMetadata: file.videoMetadata,
          digest: file.bytes ? createHash("sha256").update(file.bytes).digest("hex") : undefined,
          uri: file.uri,
        }
      : undefined,
    vertexAccount,
  };
  const { cacheFile } = initCache(key, "getEmbedding-v3");
  const cached = readCache(cacheFile);
  let hit: z.infer<typeof resultSchema> | undefined;
  if (cached !== null) {
    const parsed = resultSchema.safeParse(cached);
    if (!parsed.success || parsed.data.model !== identity.model) {
      throw new Error("Invalid cached embedding.");
    }
    hit = { ...parsed.data, fromCache: true };
  } else if (!file?.uri) {
    // The previous cache stored just a vector. Keep those entries usable by v3 clients.
    const legacy = readCache(initCache(key, "getEmbedding-v2").cacheFile);
    if (legacy !== null) {
      const parsed = vector.safeParse(legacy);
      if (!parsed.success) throw new Error("Invalid cached embedding.");
      hit = {
        embedding: parsed.data,
        model: identity.model,
        fromCache: true,
        durationMs: null,
        promptTokenCount: null,
        totalTokens: null,
      };
    }
  }
  if (options.verbose) {
    console.log(hit ? "Returning cached embedding." : "Cache missed. Generating embedding...");
  }
  return { file, cacheFile, hit };
}

export function saveEmbedding(
  result: z.infer<typeof resultSchema>,
  cacheFile?: string,
  verbose?: boolean,
) {
  if (!resultSchema.safeParse(result).success) {
    throw new Error("Invalid response from the API. Please check your model and input.");
  }
  if (cacheFile) writeCache(cacheFile, result);
  if (verbose && result.durationMs !== null) {
    console.log("Execution time:", formatDuration(result.durationMs));
  }
}
