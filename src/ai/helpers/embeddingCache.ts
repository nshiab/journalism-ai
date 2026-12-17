import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { basename } from "node:path";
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
    if (!file?.uri && !existsSync(cacheFile)) {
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
    const preview = file ? basename(file.uri?.split(/[?#]/, 1)[0] ?? input) : input;
    console.log("Embedding", {
      provider: identity.provider,
      backend: identity.backend,
      model: result.model,
      inputType: file?.type ?? "text",
      preview: preview.length > 50 ? `${preview.slice(0, 50)}...` : preview,
      dimensions: result.embedding.length,
      cache: result.fromCache ? "hit" : cacheFile ? "miss" : "disabled",
      ...(result.cacheDurationMs !== null && {
        cacheDurationMs: Number(result.cacheDurationMs.toFixed(3)),
      }),
      [result.fromCache ? "originalRequest" : "request"]: {
        duration: result.durationMs === null ? null : formatDuration(result.durationMs),
        promptTokenCount: result.promptTokenCount,
        totalTokens: result.totalTokens,
        ...(identity.provider === "gemini" && { estimatedCostUSD: result.estimatedCost ?? null }),
      },
    });
  }
  return result;
}
