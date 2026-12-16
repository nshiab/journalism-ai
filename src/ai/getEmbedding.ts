import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { GoogleGenAI } from "@google/genai";
import ollama from "ollama";
import crypto from "node:crypto";
import { type OllamaEmbeddingClient, resolveEmbeddingRequest } from "./embeddingOptions.ts";
import formatDuration from "./helpers/formatDuration.ts";
import readEmbeddingFile from "./helpers/readEmbeddingFile.ts";
import readVertexCredentials from "./helpers/readVertexCredentials.ts";

/**
 * Generates one embedding for text or the contents of a local file.
 *
 * **Files**
 *
 * Set `file.type` to `"text"`, `"image"`, `"audio"`, `"video"` or `"pdf"`.
 * Text files are read as UTF-8. Supported formats depend on the provider and model.
 * For Gemini, use the matching filename extension for images, audio and video.
 * For video, `file.videoMetadata` accepts `startOffset` and `endOffset` as
 * durations such as `"5s"`, and `fps` as frames per second.
 * Ollama accepts text, image and audio inputs. Files are sent without conversion.
 *
 * **Authentication**:
 * With no explicit provider, credentials, model information, and provider selection come from environment variables (`AI_KEY`, `AI_PROJECT`, `AI_LOCATION`, `AI_EMBEDDINGS_MODEL`, `AI_EMBEDDINGS_PROVIDER`). Providerless options intentionally contain only fields shared by every provider.
 * The Gemini Developer API defaults to `v1`.
 *
 * **Local Models**:
 * To use a local model with Ollama, pass `provider: "ollama"`, or set `AI_EMBEDDINGS_PROVIDER=ollama` (the legacy `OLLAMA` environment variable is also supported), and ensure Ollama is running. A custom `Ollama` client can be passed in the provider-specific `ollama` option.
 *
 * **Caching**:
 * Responses are cached by default in a local `.journalism-cache` directory. The cache key includes a hash of the file contents, the media type and any video settings. Explicit Vertex AI service accounts use separate cache entries per account and deployment. Set `cache` to `false` to disable caching. Remember to add `.journalism-cache` to your `.gitignore` file.
 *
 * **Options:**
 * - `provider`: Explicitly selects Gemini/Vertex or Ollama. When omitted, `AI_EMBEDDINGS_PROVIDER` is used, then the legacy `OLLAMA` fallback, then Gemini.
 * - `model`: The embedding model to use. Defaults to the `AI_EMBEDDINGS_MODEL` environment variable.
 * - `file`: Provide the type to read the input as a local file.
 * - `apiKey`: Your Gemini API or Vertex Express Mode API key. Defaults to the `AI_KEY` environment variable.
 * - `credentials`: For Vertex AI with `provider: "gemini"` and `vertex: true`, pass a service-account JSON file path or an object with `email` and `privateKey`. Requires a project and location and cannot be combined with `apiKey`.
 * - `vertex`: If `true`, explicitly selects the Vertex AI backend for the Google provider.
 * - `project`: Your Google Cloud project ID for Vertex AI. Defaults to the `AI_PROJECT` environment variable.
 * - `location`: The Google Cloud location for your Vertex AI project. Defaults to the `AI_LOCATION` environment variable.
 * - `cache`: If `true`, enables caching of the embedding response. Defaults to `true`.
 * - `ollama`: A custom Ollama client. Boolean selection remains supported at runtime for compatibility but is deprecated; use `provider: "ollama"` instead.
 * - `verbose`: If `true`, logs additional information such as execution time and the truncated input text. Defaults to `false`.
 * - `contextWindow`: An option to specify the context window size for Ollama models. By default, Ollama sets this depending on the model, which can be lower than the actual maximum context window size of the model.
 * - `beforeRequest`: Awaited immediately before each uncached provider dispatch, including when caching is disabled. Cache hits skip it. Throwing prevents dispatch and successful caching. Caller retries invoke it again; it is excluded from cache identity.
 *
 * @example
 * ```ts
 * // Environment-selected usage. Configure AI_EMBEDDINGS_PROVIDER,
 * // AI_EMBEDDINGS_MODEL, and the matching credentials first.
 * const embedding = await getEmbedding("The quick brown fox jumps over the lazy dog.");
 * console.log(embedding); // [0.012, -0.034, ..., 0.056] (example output)
 * ```
 * @example
 * ```ts
 * // Embeddings are cached by default.
 * const cachedEmbedding = await getEmbedding("Artificial intelligence is transforming industries.");
 * console.log(cachedEmbedding);
 * ```
 * @example
 * ```ts
 * // Generate an embedding using a specific model and API key.
 * const customEmbedding = await getEmbedding("Machine learning is a subset of AI.", {
 *   provider: "gemini",
 *   model: "another-embedding-model",
 *   apiKey: "your_custom_api_key"
 * });
 * console.log(customEmbedding);
 * ```
 * @example
 * ```ts
 * // Explicit Vertex AI usage with a service-account file.
 * const vertexEmbedding = await getEmbedding("Local reporting matters.", {
 *   provider: "gemini",
 *   vertex: true,
 *   model: "text-embedding-004",
 *   project: "your-project",
 *   location: "northamerica-northeast1",
 *   credentials: "./vertex-service-account.json",
 * });
 * ```
 * @example
 * ```ts
 * // Explicit Ollama usage.
 * const ollamaEmbedding = await getEmbedding("Local reporting matters.", {
 *   provider: "ollama",
 *   model: "nomic-embed-text",
 *   contextWindow: 8192,
 * });
 * ```
 * @example
 * ```ts
 * const photo = await getEmbedding("./photo.png", {
 *   provider: "ollama",
 *   model: "embeddinggemma-2:740m",
 *   file: { type: "image" },
 * });
 * ```
 * @example
 * ```ts
 * const clip = await getEmbedding("./interview.mp4", {
 *   provider: "gemini",
 *   model: "gemini-embedding-2",
 *   file: { type: "video", videoMetadata: { startOffset: "5s", endOffset: "10s" } },
 * });
 * ```
 * @example
 * ```ts
 * // Generate an embedding with verbose logging.
 * const verboseEmbedding = await getEmbedding("The quick brown fox jumps over the lazy dog.", { verbose: true });
 * console.log(verboseEmbedding);
 * ```
 * @example
 * ```ts
 * // Apply pacing only when the response is not cached.
 * const embedding = await getEmbedding("Local reporting matters.", {
 *   provider: "ollama",
 *   model: "nomic-embed-text",
 *   beforeRequest: async () => {
 *     await new Promise((resolve) => setTimeout(resolve, 100));
 *   },
 * });
 * ```
 *
 * @param text Literal text, or a local path when `options.file` is supplied.
 * @param options Configuration options for the embedding generation.
 *
 * @returns A promise that resolves to an array of numbers representing the generated embedding.
 *
 * @category AI
 */
export default async function getEmbedding(
  text: string,
  options: {
    /** Defaults to `AI_EMBEDDINGS_MODEL`. */
    model?: string;
    /** Read a local file of the specified type. */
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
    /** Cache embeddings locally. Defaults to true. */
    cache?: boolean;
    /** Log request and timing information. */
    verbose?: boolean;
    /** Runs before each uncached request. Throwing prevents dispatch. */
    beforeRequest?: () => Promise<void> | void;
  } & (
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
      }
  ) = {},
): Promise<number[]> {
  const start = Date.now();
  const resolved = resolveEmbeddingRequest(options);
  const { identity } = resolved;
  const model = identity.model;
  const cache = options.cache ?? true;
  const credentials = options.credentials;
  if (credentials !== undefined && !(resolved.project && resolved.location)) {
    throw new Error("Vertex AI credentials require a project and location.");
  }
  const vertexCredentials =
    credentials === undefined ? undefined : await readVertexCredentials(credentials);

  const file =
    options.file === undefined
      ? undefined
      : await readEmbeddingFile(text, options.file, identity.provider);

  if (options.verbose) {
    console.log(`\n${file ? "File" : "Text"} for ${model}:`);
    console.log(text.length > 50 ? `${text.slice(0, 50)}...` : text);
  }

  let cacheFileJSON;
  if (cache) {
    const cacheKeyInput = {
      identity,
      text: file ? undefined : text,
      file: file
        ? {
            type: file.type,
            mimeType: file.mimeType,
            videoMetadata: file.videoMetadata,
            digest: crypto.createHash("sha256").update(file.bytes).digest("hex"),
          }
        : undefined,
      vertexAccount: vertexCredentials?.client_email,
    };
    const cachePath = "./.journalism-cache";
    if (!existsSync(cachePath)) {
      mkdirSync(cachePath);
    }
    const hash = crypto.createHash("sha256").update(JSON.stringify(cacheKeyInput)).digest("hex");
    cacheFileJSON = `${cachePath}/getEmbedding-v${identity.schemaVersion}-${hash}.json`;
    if (existsSync(cacheFileJSON)) {
      const cachedResponse: unknown = JSON.parse(readFileSync(cacheFileJSON, "utf-8"));
      if (!isNumericVector(cachedResponse)) throw new Error("Invalid cached embedding.");
      if (options.verbose) {
        console.log("\nReturning cached JSON response.");
      }
      return cachedResponse;
    } else {
      if (options.verbose) {
        console.log("\nCache missed. Generating new response...");
      }
    }
  }

  const content = file ? file.bytes.toString(file.type === "text" ? "utf8" : "base64") : text;
  let rawResponse: unknown;
  if (identity.backend === "ollama") {
    // ollama-js 0.6.4 forwards structured inputs, but its declarations only
    // include strings and string arrays. Keep text adapters source-compatible.
    const client: OllamaEmbeddingClient<string | string[] | { image: string } | { audio: string }> =
      resolved.ollama ?? ollama;
    const input =
      file?.type === "image"
        ? { image: content }
        : file?.type === "audio"
          ? { audio: content }
          : content;
    await options.beforeRequest?.();
    const response = await client.embed({
      model,
      input,
      options: {
        num_ctx: identity.contextWindow,
      },
    });
    rawResponse = response.embeddings;
  } else {
    if (identity.backend === "gemini-api" && !resolved.apiKey) {
      throw new Error(
        'No Gemini API key found. Set AI_KEY or pass apiKey with provider: "gemini".',
      );
    }
    if (
      identity.backend === "vertex" &&
      !resolved.apiKey &&
      !(resolved.project && resolved.location)
    ) {
      throw new Error(
        "No Vertex credentials found. Set AI_PROJECT and AI_LOCATION, or pass an API key for Vertex Express Mode.",
      );
    }
    const client = new GoogleGenAI({
      apiKey: resolved.apiKey,
      vertexai: identity.backend === "vertex",
      project: resolved.project,
      location: resolved.location,
      ...(vertexCredentials === undefined
        ? {}
        : { googleAuthOptions: { credentials: vertexCredentials } }),
    });
    const contents = file?.mimeType
      ? {
          parts: [
            {
              inlineData: { data: content, mimeType: file.mimeType },
              videoMetadata: file.videoMetadata,
            },
          ],
        }
      : content;
    await options.beforeRequest?.();
    const response = await client.models.embedContent({
      model,
      contents,
    });
    rawResponse = response.embeddings;
  }

  if (!Array.isArray(rawResponse) || rawResponse.length === 0) {
    throw new Error("Invalid response from the API. Please check your model and input.");
  }
  const firstEmbedding: unknown = rawResponse[0];
  const returnedResponse: unknown = Array.isArray(firstEmbedding)
    ? firstEmbedding
    : typeof firstEmbedding === "object" &&
        firstEmbedding !== null &&
        "values" in firstEmbedding &&
        Array.isArray(firstEmbedding.values)
      ? firstEmbedding.values
      : undefined;
  if (!isNumericVector(returnedResponse)) {
    throw new Error("Invalid response from the API. Please check your model and input.");
  }

  if (cache && cacheFileJSON) {
    if (returnedResponse && Array.isArray(returnedResponse)) {
      writeFileSync(cacheFileJSON, JSON.stringify(returnedResponse));
      if (options.verbose) {
        console.log("Response cached as JSON.");
      }
    }
  }

  if (options.verbose) {
    console.log("Execution time:", formatDuration(Date.now() - start));
  }

  return returnedResponse;
}

function isNumericVector(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((entry: unknown) => typeof entry === "number")
  );
}
