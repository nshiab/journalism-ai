import { dispatchRequest } from "./helpers/cache.ts";
import ollama from "ollama";
import { getEmbeddingIdentity } from "./getEmbeddingIdentity.ts";
import { requestEmbedding } from "./helpers/embeddingCache.ts";

/**
 * Gets one embedding for text or a local file using Ollama.
 *
 * Set `file.type` to read UTF-8 text, an image or audio. Media is passed to
 * the model without conversion. Supported formats depend on your model and
 * Ollama version. PDFs and videos are rejected before sending a request.
 *
 * Automatic truncation is always disabled. Ollama rejects inputs that exceed
 * the context window. Split long documents or recordings into smaller parts
 * and embed each part separately.
 *
 * Results are cached by default in `.journalism-cache`. Local files are keyed
 * by content and type. A hit preserves the original timing and token counts.
 * Missing measurements are `null`.
 *
 * `durationMs` measures the original model request. On a cache hit,
 * `cacheDurationMs` measures reading and validating the saved embedding.
 * Fresh requests return `null` for `cacheDurationMs`.
 *
 * @example
 * ```ts
 * await getOllamaEmbedding("Local reporting matters.", {
 *   verbose: true,
 *   model: "nomic-embed-text",
 *   contextWindow: 8192,
 * });
 * ```
 * @example
 * ```ts
 * const photo = await getOllamaEmbedding("./photo.png", {
 *   model: "embeddinggemma-2:740m",
 *   file: { type: "image" },
 * });
 * console.log(photo.embedding);
 * ```
 * @param input Text or a local file path when `file` is set.
 * @param options Model, Ollama client, file and request settings.
 * @returns The vector, model, cache status, token counts and duration in milliseconds.
 * @category AI
 */
export default async function getOllamaEmbedding(
  input: string,
  options: {
    /** Defaults to `AI_EMBEDDINGS_MODEL`. */
    model?: string;
    /** Read a local file of this type. */
    file?: { type: "text" | "image" | "audio"; videoMetadata?: never };
    /** Custom Ollama client. Defaults to the local Ollama server. */
    ollama?: {
      /** Non-secret endpoint required for custom adapters outside the Ollama SDK. */
      embeddingEndpoint?: string;
      embed(request: {
        model: string;
        input: string | string[] | { image: string } | { audio: string };
        options?: { num_ctx?: number };
      }): Promise<{ embeddings: number[][]; prompt_eval_count?: number; total_duration?: number }>;
    };
    /** Number of tokens in the context window. Defaults to Ollama's setting. */
    contextWindow?: number;
    /** Cache results locally. Defaults to true. */
    cache?: boolean;
    /**
     * Logging is off by default. Set `verbose: true` to log the provider, model,
     * input type, a short text or filename preview,
     * vector dimensions, cache status, duration and token counts.
     * On a hit, `cacheDurationMs` shows the current read time and `originalRequest`
     * groups the original request's measurements.
     */
    verbose?: boolean;
    /** Awaited before each uncached request. Throwing prevents dispatch. */
    beforeRequest?: () => Promise<void> | void;
  } = {},
): Promise<{
  embedding: number[];
  model: string;
  fromCache: boolean;
  /** Milliseconds spent reading and validating this cache hit, or null for a fresh request. */
  cacheDurationMs: number | null;
  durationMs: number | null;
  promptTokenCount: number | null;
  totalTokens: number | null;
}> {
  const identity = getEmbeddingIdentity({ ...options, provider: "ollama" });
  // The SDK forwards structured media even though its current types only list strings.
  const client: NonNullable<typeof options.ollama> = options.ollama ?? ollama;
  const { contextWindow, beforeRequest } = options;
  return requestEmbedding(input, identity, options, async (file) => {
    const content = file?.bytes?.toString(file.type === "text" ? "utf8" : "base64") ?? input;
    const request = {
      model: identity.model,
      input:
        file?.type === "image"
          ? { image: content }
          : file?.type === "audio"
            ? { audio: content }
            : content,
      truncate: false,
      options: { num_ctx: contextWindow },
    };
    const { result: response, durationMs } = await dispatchRequest(beforeRequest, () =>
      client.embed(request),
    );
    const promptTokenCount = response.prompt_eval_count ?? null;
    return {
      embedding: response.embeddings?.[0] ?? [],
      model: identity.model,
      fromCache: false,
      durationMs:
        response.total_duration === undefined ? durationMs : response.total_duration / 1_000_000,
      promptTokenCount,
      totalTokens: promptTokenCount,
    };
  });
}
