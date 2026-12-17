import getOllamaEndpoint from "./helpers/getOllamaEndpoint.ts";

/**
 * Returns the canonical, non-secret identity for an embedding request.
 * Downstream persisted data can compare this value to decide whether vectors
 * are compatible with the current request. Vertex AI and Ollama use version 3
 * to prevent reuse of older vectors that may represent truncated inputs.
 *
 * @example
 * ```ts
 * const identity = getEmbeddingIdentity({
 *   provider: "ollama",
 *   model: "nomic-embed-text",
 *   contextWindow: 8192,
 * });
 * ```
 *
 * @param options Use the same settings as {@link getGeminiEmbedding} or {@link getOllamaEmbedding}, plus the provider.
 * @param environment Environment used to resolve omitted values.
 * @returns The canonical identity used by embedding caches.
 *
 * @category AI
 */
export function getEmbeddingIdentity(
  options: {
    /** Defaults to AI_EMBEDDINGS_PROVIDER, then OLLAMA, then Gemini. */
    provider?: "gemini" | "ollama";
    vertex?: boolean;
    apiKey?: string;
    project?: string;
    location?: string;
    credentials?: { email: string; privateKey: string } | string;
    contextWindow?: number;
    ollama?: {
      embeddingEndpoint?: string;
      embed(request: {
        model: string;
        input: string | string[] | { image: string } | { audio: string };
        options?: { num_ctx?: number };
      }): Promise<{ embeddings: number[][]; prompt_eval_count?: number; total_duration?: number }>;
    };
    /** Defaults to `AI_EMBEDDINGS_MODEL`. */
    model?: string;
    /** File settings are accepted without reading the file. */
    file?:
      | { type: "text" | "image" | "audio" | "pdf"; videoMetadata?: never }
      | {
          type: "video";
          /** Select a clip or change the sampling rate. */
          videoMetadata?: {
            /** Start of the clip, for example `"2s"`. */
            startOffset?: string;
            /** End of the clip, for example `"5s"`. */
            endOffset?: string;
            /** Frames sampled per second. */
            fps?: number;
          };
        };
    cache?: boolean;
    verbose?: boolean;
    beforeRequest?: () => Promise<void> | void;
  } = {},
  environment: Record<string, string | undefined> = process.env,
):
  | { schemaVersion: 2; model: string; provider: "gemini"; backend: "gemini-api" }
  | {
      schemaVersion: 3;
      model: string;
      provider: "gemini";
      backend: "vertex";
      project?: string;
      location?: string;
    }
  | {
      schemaVersion: 3;
      model: string;
      provider: "ollama";
      backend: "ollama";
      endpoint: string;
      contextWindow?: number;
    } {
  const provider =
    options.provider ??
    (options.ollama
      ? "ollama"
      : environment.AI_EMBEDDINGS_PROVIDER || (environment.OLLAMA ? "ollama" : "gemini"));
  if (provider !== "gemini" && provider !== "ollama") {
    throw new Error('AI_EMBEDDINGS_PROVIDER must be either "gemini" or "ollama".');
  }
  const model = options.model ?? environment.AI_EMBEDDINGS_MODEL;
  if (!model) {
    throw new Error(
      "Model not specified. Use the AI_EMBEDDINGS_MODEL environment variable or pass it as an option.",
    );
  }
  if (provider === "ollama") {
    return {
      schemaVersion: 3,
      provider,
      backend: "ollama",
      model,
      endpoint: getOllamaEndpoint(typeof options.ollama === "object" ? options.ollama : undefined),
      ...(options.contextWindow === undefined ? {} : { contextWindow: options.contextWindow }),
    };
  }
  if (
    options.credentials !== undefined &&
    (options.apiKey !== undefined || options.vertex === false)
  ) {
    throw new Error("Vertex AI credentials cannot be combined with apiKey or vertex: false.");
  }
  const project = options.project ?? environment.AI_PROJECT;
  const location = options.location ?? environment.AI_LOCATION;
  const vertex =
    options.vertex ??
    (options.credentials !== undefined || (!options.apiKey && Boolean(project && location)));
  if (!vertex) return { schemaVersion: 2, provider, backend: "gemini-api", model };

  // An explicit Express Mode key takes precedence over an ambient deployment.
  if (options.apiKey && !options.project && !options.location) {
    return { schemaVersion: 3, provider, backend: "vertex", model };
  }
  return {
    schemaVersion: 3,
    provider,
    backend: "vertex",
    model,
    ...(project === undefined ? {} : { project }),
    ...(location === undefined ? {} : { location }),
  };
}
