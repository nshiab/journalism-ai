import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { z } from "zod";
import type { getEmbeddingIdentity } from "../getEmbeddingIdentity.ts";
import { executeAIRequest, initCache } from "./cache.ts";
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

type EmbeddingResult = z.infer<typeof resultSchema>;

export async function requestEmbedding(
  input: string,
  identity: ReturnType<typeof getEmbeddingIdentity>,
  options: {
    file?: Parameters<typeof readEmbeddingFile>[1];
    cache?: boolean;
    verbose?: boolean;
  },
  send: (
    file: Awaited<ReturnType<typeof readEmbeddingFile>> | undefined,
  ) => Promise<EmbeddingResult>,
  vertexAccount?: string,
) {
  const file =
    options.file === undefined
      ? undefined
      : await readEmbeddingFile(input, options.file, identity.backend);
  if (options.verbose) {
    console.log(`\n${file ? "File" : "Text"} for ${identity.model}:`);
    console.log(input.length > 50 ? `${input.slice(0, 50)}...` : input);
  }
  let cacheFile: string | undefined;
  let legacy = false;
  if (options.cache !== false) {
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
    cacheFile = initCache(key, "getEmbedding-v3").cacheFile;
    if (identity.backend === "gemini-api" && !existsSync(cacheFile)) {
      // The previous format contains only the vector. Never write to that namespace.
      const previous = initCache(key, "getEmbedding-v2").cacheFile;
      if (existsSync(previous)) {
        legacy = true;
        cacheFile = previous;
      }
    }
  }

  const result = await executeAIRequest<EmbeddingResult>({
    cacheFile,
    decode(value) {
      const parsed = resultSchema.safeParse(
        legacy
          ? {
              embedding: value,
              model: identity.model,
              fromCache: true,
              durationMs: null,
              promptTokenCount: null,
              totalTokens: null,
            }
          : value,
      );
      if (!parsed.success || parsed.data.model !== identity.model) {
        throw new Error("Invalid cached embedding.");
      }
      return parsed.data;
    },
    send: async () => {
      const response = await send(file);
      if (!resultSchema.safeParse(response).success) {
        throw new Error("Invalid response from the API. Please check your model and input.");
      }
      return response;
    },
  });
  if (options.verbose) {
    if (result.fromCache) console.log("Returning cached embedding.");
    else if (result.durationMs !== null)
      console.log("Execution time:", formatDuration(result.durationMs));
  }
  return result;
}
