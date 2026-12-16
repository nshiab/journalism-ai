import process from "node:process";

const EMBEDDING_IDENTITY_SCHEMA_VERSION = 2;

/**
 * Provider-specific settings for embedding requests. Omit the provider to use
 * environment variables, or select the Gemini API, Vertex AI or Ollama.
 * @inline
 */
export type EmbeddingProviderOptions =
  | {
      /** Omit the provider to use environment variables. */
      provider?: never;
      vertex?: never;
      apiKey?: never;
      credentials?: never;
      project?: never;
      location?: never;
      ollama?: never;
      contextWindow?: never;
    }
  | {
      provider: "gemini";
      vertex?: false;
      /** Gemini API key. Defaults to `AI_KEY`. */
      apiKey?: string;
      credentials?: never;
      project?: never;
      location?: never;
      ollama?: never;
      contextWindow?: never;
    }
  | {
      provider: "gemini";
      vertex: true;
      /** Vertex Express Mode API key. */
      apiKey?: string;
      /** Service-account JSON path or credentials. Use without an API key. */
      credentials?: { email: string; privateKey: string } | string;
      /** Defaults to `AI_PROJECT`. */
      project?: string;
      /** Defaults to `AI_LOCATION`. */
      location?: string;
      ollama?: never;
      contextWindow?: never;
    }
  | {
      provider: "ollama";
      /** Custom Ollama client. */
      ollama?: {
        /** Non-secret endpoint for custom adapters. */
        embeddingEndpoint?: string;
        /** For media, adapters receive base64 in `input.image` or `input.audio`. */
        embed(request: {
          model: string;
          input: string;
          options?: { num_ctx?: number };
        }): Promise<{ embeddings: number[][] }>;
      };
      /** Context-window size sent to Ollama. */
      contextWindow?: number;
      apiKey?: never;
      credentials?: never;
      vertex?: never;
      project?: never;
      location?: never;
    };

export type GetEmbeddingOptions = NonNullable<Parameters<typeof getEmbeddingIdentity>[0]>;
export type GeminiEmbeddingOptions = Extract<
  GetEmbeddingOptions,
  { provider: "gemini"; vertex?: false }
>;
export type VertexEmbeddingOptions = Extract<GetEmbeddingOptions, { vertex: true }>;
export type EmbeddingProvider = NonNullable<GetEmbeddingOptions["provider"]>;
type EmbeddingEnvironment = Record<string, string | undefined>;
type EmbeddingIdentity = ReturnType<typeof getEmbeddingIdentity>;

/** Minimal Ollama client contract used for embedding requests.
 * @inline
 */
export interface OllamaEmbeddingClient<Input = string> {
  /**
   * Non-secret deployment endpoint for custom adapters that are not instances
   * of the Ollama SDK client.
   */
  embeddingEndpoint?: string;
  /** Sends an embedding request to Ollama. */
  embed(request: {
    model: string;
    input: Input;
    options?: { num_ctx?: number };
  }): Promise<{ embeddings: number[][] }>;
}

type RuntimeEmbeddingOptions = {
  model?: string;
  provider?: EmbeddingProvider;
  apiKey?: string;
  credentials?: VertexEmbeddingOptions["credentials"];
  vertex?: boolean;
  project?: string;
  location?: string;
  ollama?: boolean | OllamaEmbeddingClient;
  contextWindow?: number;
};

export interface ResolvedEmbeddingRequest {
  /** Canonical non-secret identity. */
  identity: EmbeddingIdentity;
  /** Resolved Gemini or Vertex API key. */
  apiKey?: string;
  /** Resolved Vertex project. */
  project?: string;
  /** Resolved Vertex location. */
  location?: string;
  /** Custom Ollama client, when provided. */
  ollama?: OllamaEmbeddingClient;
}

function isOllamaEmbeddingClient(value: unknown): value is OllamaEmbeddingClient {
  return (
    typeof value === "object" &&
    value !== null &&
    "embed" in value &&
    typeof value.embed === "function"
  );
}

function resolveProvider(
  options: RuntimeEmbeddingOptions,
  environment: EmbeddingEnvironment,
): EmbeddingProvider {
  if (options.provider) {
    return options.provider;
  }

  // Runtime support for the pre-provider API. The public option type requires
  // an explicit provider whenever the Ollama-specific field is used.
  if (options.ollama === true || isOllamaEmbeddingClient(options.ollama)) {
    return "ollama";
  }
  if (options.ollama === false) {
    return "gemini";
  }

  const environmentProvider = environment.AI_EMBEDDINGS_PROVIDER;
  if (environmentProvider) {
    if (environmentProvider !== "gemini" && environmentProvider !== "ollama") {
      throw new Error('AI_EMBEDDINGS_PROVIDER must be either "gemini" or "ollama".');
    }
    return environmentProvider;
  }

  return environment.OLLAMA ? "ollama" : "gemini";
}

function sanitizeEndpoint(endpoint: string): string {
  const url = new URL(endpoint);
  url.username = "";
  url.password = "";
  url.search = "";
  url.hash = "";
  const pathname = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");
  return `${url.origin}${pathname}`;
}

function getOllamaEndpoint(client?: OllamaEmbeddingClient): string {
  if (!client) return "http://127.0.0.1:11434";

  const config = "config" in client ? client.config : undefined;
  const sdkEndpoint =
    typeof config === "object" && config !== null && "host" in config ? config.host : undefined;
  const endpoint =
    client.embeddingEndpoint ?? (typeof sdkEndpoint === "string" ? sdkEndpoint : undefined);
  if (!endpoint) {
    throw new Error(
      "Custom Ollama embedding clients must provide a non-secret embeddingEndpoint for cache identity.",
    );
  }
  return sanitizeEndpoint(endpoint);
}

/**
 * Resolves the provider, backend, model, deployment, and semantic options once.
 * The returned identity never includes credentials or cache/logging controls.
 */
export function resolveEmbeddingRequest(
  typedOptions: GetEmbeddingOptions = {},
  environment: EmbeddingEnvironment = process.env,
): ResolvedEmbeddingRequest {
  const options: RuntimeEmbeddingOptions = typedOptions;
  const hasCredentials = options.credentials !== undefined;
  if (hasCredentials && (options.provider !== "gemini" || options.vertex !== true)) {
    throw new Error('Vertex AI credentials require provider: "gemini" and vertex: true.');
  }
  if (hasCredentials && options.apiKey !== undefined) {
    throw new Error("Vertex AI credentials cannot be combined with apiKey.");
  }
  const provider = resolveProvider(options, environment);
  const model = options.model ?? environment.AI_EMBEDDINGS_MODEL;
  if (!model) {
    throw new Error(
      "Model not specified. Use the AI_EMBEDDINGS_MODEL environment variable or pass it as an option.",
    );
  }

  if (provider === "ollama") {
    const customClient = isOllamaEmbeddingClient(options.ollama) ? options.ollama : undefined;
    const identity: EmbeddingIdentity = {
      schemaVersion: EMBEDDING_IDENTITY_SCHEMA_VERSION,
      provider,
      backend: "ollama",
      model,
      endpoint: getOllamaEndpoint(customClient),
      ...(options.contextWindow === undefined ? {} : { contextWindow: options.contextWindow }),
    };
    return { identity, ollama: customClient };
  }

  const explicitlySelected = options.provider === "gemini";
  const project = options.project ?? environment.AI_PROJECT;
  const location = options.location ?? environment.AI_LOCATION;
  const vertex =
    options.vertex === true || (!explicitlySelected && Boolean(project) && Boolean(location));
  const apiKey = hasCredentials ? undefined : (options.apiKey ?? environment.AI_KEY);

  if (vertex) {
    const identity: EmbeddingIdentity = {
      schemaVersion: EMBEDDING_IDENTITY_SCHEMA_VERSION,
      provider,
      backend: "vertex",
      model,
      ...(project === undefined ? {} : { project }),
      ...(location === undefined ? {} : { location }),
    };
    return { identity, apiKey, project, location };
  }

  return {
    identity: {
      schemaVersion: EMBEDDING_IDENTITY_SCHEMA_VERSION,
      provider,
      backend: "gemini-api",
      model,
    },
    apiKey,
  };
}

/**
 * Returns the canonical, non-secret identity for an embedding request.
 * Downstream persisted data can compare this value to decide whether vectors
 * are compatible with the current request.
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
 * @param options The same options as {@link getEmbedding}.
 * @param environment Environment used to resolve omitted values.
 * @returns The canonical identity used by embedding caches.
 *
 * @category AI
 */
export function getEmbeddingIdentity(
  options: {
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
  } & EmbeddingProviderOptions = {},
  environment: Record<string, string | undefined> = process.env,
):
  | { schemaVersion: 2; model: string; provider: "gemini"; backend: "gemini-api" }
  | {
      schemaVersion: 2;
      model: string;
      provider: "gemini";
      backend: "vertex";
      project?: string;
      location?: string;
    }
  | {
      schemaVersion: 2;
      model: string;
      provider: "ollama";
      backend: "ollama";
      endpoint: string;
      contextWindow?: number;
    } {
  return resolveEmbeddingRequest(options, environment).identity;
}
