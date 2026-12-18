import { dispatchRequest } from "./helpers/cache.ts";
import ollama from "ollama";
import { getEmbeddingIdentity } from "./getEmbeddingIdentity.ts";
import { requestEmbedding } from "./helpers/embeddingCache.ts";

/**
 * Gets one embedding for text or a local file using Ollama.
 *
 * Set `file.type` to read a local file. Text is read as UTF-8. Other files
 * are sent to Ollama without conversion. Supported formats depend on your
 * model and Ollama version.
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
 * const result = await getOllamaEmbedding("Local reporting matters.", {
 *   model: "nomic-embed-text",
 *   contextWindow: 8192,
 * });
 * const { embedding, ...details } = result;
 * console.log({ ...details, dimensions: embedding.length });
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
    file?: { type: "text" | "image" | "audio" | "video" | "pdf"; videoMetadata?: never };
    /** Custom Ollama client. Defaults to the local Ollama server. */
    ollama?: {
      /** Non-secret endpoint required for custom adapters outside the Ollama SDK. */
      embeddingEndpoint?: string;
      embed(request: {
        model: string;
        input:
          | string
          | string[]
          | { image: string }
          | { audio: string }
          | { video: string }
          | { pdf: string };
        options?: { num_ctx?: number };
      }): Promise<{ embeddings: number[][]; prompt_eval_count?: number; total_duration?: number }>;
    };
    /** Number of tokens in the context window. Defaults to Ollama's setting. */
    contextWindow?: number;
    /** Cache results locally. Defaults to true. */
    cache?: boolean;
    /** Awaited before each uncached request. Throwing prevents dispatch. */
    beforeRequest?: () => Promise<void> | void;
  } = {},
): Promise<{
  embedding: number[];
  model: string;
  fromCache: boolean;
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
      input: mediaInput(file?.type, content),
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

function mediaInput(
  type: "text" | "image" | "audio" | "video" | "pdf" | undefined,
  content: string,
) {
  switch (type) {
    case undefined:
    case "text":
      return content;
    case "image":
      return { image: content };
    case "audio":
      return { audio: content };
    case "video":
      return { video: content };
    case "pdf":
      return { pdf: content };
  }
}
