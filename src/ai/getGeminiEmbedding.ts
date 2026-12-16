import { GoogleGenAI, type Part } from "@google/genai";
import { GoogleAuth } from "google-auth-library";
import { getEmbeddingIdentity } from "./getEmbeddingIdentity.ts";
import { prepareEmbedding, saveEmbedding } from "./helpers/embeddingCache.ts";
import estimateGeminiEmbeddingCost from "./helpers/estimateGeminiEmbeddingCost.ts";
import readVertexCredentials from "./helpers/readVertexCredentials.ts";

/**
 * Gets one embedding for text or a file with the Gemini Developer API or
 * Google Cloud Agent Platform (Vertex AI).
 *
 * Set `AI_KEY` for the Developer API or `AI_PROJECT` and
 * `AI_LOCATION` for Vertex AI. A configured project and location select Vertex AI
 * by default. Pass `vertex: false` to select the Developer API, or `vertex: true`
 * with an explicit API key for Vertex Express Mode.
 *
 * Set `file.type` explicitly. Local text is read as UTF-8. Use a
 * matching extension for images, audio and videos. Supported formats depend on
 * the model. Vertex AI reads accessible `gs://` objects directly. The Developer
 * API first [registers the object](https://aistudio.google.com/docs/file-input-methods#registration)
 * with the Files API using Application Default Credentials. Use an API key
 * from the same project and grant its Gemini API service agent Storage Object
 * Viewer access to the bucket.
 *
 * Results are saved in `.journalism-cache` by default. Local files
 * are keyed by content, type and video settings. Remote files are cached by URI.
 * Replacing an object at the same URI can return an older cached result.
 * Use `cache: false` to bypass the cache.
 *
 * Cost estimates use standard online USD rates by model and input
 * modality. Missing measurements and unsupported estimates are `null`.
 * A cache hit preserves the original timing, token counts and estimate.
 *
 * @example
 * ```ts
 * const result = await getGeminiEmbedding("Local reporting matters.", {
 *   model: "gemini-embedding-2",
 * });
 * console.log(result.embedding, result.estimatedCost);
 * ```
 * @example
 * ```ts
 * const report = await getGeminiEmbedding("gs://investigation/report.pdf", {
 *   vertex: true,
 *   model: "gemini-embedding-2",
 *   file: { type: "pdf" },
 * });
 * console.log(report.embedding, report.fromCache);
 * ```
 * @example
 * ```ts
 * const clip = await getGeminiEmbedding("./interview.mp4", {
 *   model: "gemini-embedding-2",
 *   file: {
 *     type: "video",
 *     videoMetadata: { startOffset: "5s", endOffset: "10s", fps: 1 },
 *   },
 * });
 * console.log(clip.embedding);
 * ```
 * @param input Text, or a local path or Cloud Storage URI when `file` is set.
 * @param options Model, authentication, file and request settings.
 * @returns The vector, model, cache status, timing, token counts and estimated USD cost.
 * @category AI
 */
export default async function getGeminiEmbedding(
  input: string,
  options: {
    /** Defaults to `AI_EMBEDDINGS_MODEL`. */
    model?: string;
    /** Developer API or Vertex Express Mode key. Defaults to `AI_KEY` for API key authentication. */
    apiKey?: string;
    /** Use Vertex AI. An explicit service account implies true. */
    vertex?: boolean;
    /** Vertex AI service-account JSON path or credentials. Cannot be combined with apiKey or vertex: false. */
    credentials?: { email: string; privateKey: string } | string;
    /** Vertex AI project. Defaults to `AI_PROJECT`. */
    project?: string;
    /** Vertex AI location. Defaults to `AI_LOCATION`. */
    location?: string;
    /** Read a file of this type. */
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
    /** Cache results locally. Defaults to true. */
    cache?: boolean;
    /** Log input and timing information. */
    verbose?: boolean;
    /** Awaited before each uncached request, including file registration. Throwing prevents dispatch. */
    beforeRequest?: () => Promise<void> | void;
  } = {},
): Promise<{
  embedding: number[];
  model: string;
  fromCache: boolean;
  durationMs: number | null;
  promptTokenCount: number | null;
  totalTokens: number | null;
  estimatedCost: number | null;
}> {
  const identity = getEmbeddingIdentity({ ...options, provider: "gemini" });
  const { model } = identity;
  const vertex = identity.backend === "vertex";
  const project = vertex ? identity.project : undefined;
  const location = vertex ? identity.location : undefined;
  if (options.credentials !== undefined && !(project && location)) {
    throw new Error("Vertex AI credentials require a project and location.");
  }
  const apiKey = options.apiKey ?? (project && location ? undefined : process.env.AI_KEY);
  const { beforeRequest, verbose } = options;
  const credentials =
    options.credentials === undefined
      ? undefined
      : await readVertexCredentials(options.credentials);
  const { file, cacheFile, hit } = await prepareEmbedding(
    input,
    identity,
    options,
    credentials?.client_email,
  );
  if (hit) return { ...hit, estimatedCost: hit.estimatedCost ?? null };

  if (!apiKey && !(project && location)) {
    throw new Error(
      vertex
        ? "No Vertex credentials found. Set AI_PROJECT and AI_LOCATION or pass an API key for Vertex Express Mode."
        : "No Gemini API key found. Set AI_KEY or pass apiKey.",
    );
  }
  const client = new GoogleGenAI({
    apiKey,
    vertexai: vertex,
    project,
    location,
    ...(credentials && { googleAuthOptions: { credentials } }),
  });

  let contents: string | { parts: Part[] };
  if (file?.uri !== undefined) {
    let fileUri = file.uri;
    if (!vertex) {
      const auth = new GoogleAuth({
        scopes: [
          "https://www.googleapis.com/auth/devstorage.read_only",
          "https://www.googleapis.com/auth/cloud-platform",
        ],
      });
      await beforeRequest?.();
      const registration = await client.files.registerFiles({
        auth,
        uris: [file.uri],
        config: { httpOptions: { apiVersion: "v1beta" } },
      });
      const uri = registration.files?.[0]?.uri;
      if (!uri) throw new Error("Gemini Files API did not return a registered file URI.");
      fileUri = uri;
    }
    contents = {
      parts: [
        { fileData: { fileUri, mimeType: file.mimeType }, videoMetadata: file.videoMetadata },
      ],
    };
  } else if (file?.mimeType) {
    contents = {
      parts: [
        {
          inlineData: { data: file.bytes.toString("base64"), mimeType: file.mimeType },
          videoMetadata: file.videoMetadata,
        },
      ],
    };
  } else {
    contents = file?.bytes?.toString("utf8") ?? input;
  }

  await beforeRequest?.();
  const start = Date.now();
  const response = await client.models.embedContent({ model, contents });
  const embedding = response.embeddings?.[0];
  const usage = response.usageMetadata;
  const stats = embedding?.statistics;
  const promptTokenCount = usage?.promptTokenCount ?? stats?.tokenCount ?? null;
  const result = {
    embedding: embedding?.values ?? [],
    model,
    fromCache: false,
    durationMs: Date.now() - start,
    promptTokenCount,
    totalTokens: usage?.totalTokenCount ?? promptTokenCount,
    estimatedCost: estimateGeminiEmbeddingCost(
      model,
      vertex ? "vertex" : "gemini-api",
      promptTokenCount,
      usage?.promptTokensDetails ?? stats?.tokensDetails,
      file?.type ?? "text",
    ),
  };
  saveEmbedding(result, cacheFile, verbose);
  return result;
}
