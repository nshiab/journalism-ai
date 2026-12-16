import { geminiCachedResponse } from "./helpers/cachedResponse.ts";
import { readFileSync } from "node:fs";
import process from "node:process";
import {
  type ContentListUnion,
  type GenerateContentParameters,
  GoogleGenAI,
  HarmBlockThreshold,
  HarmCategory,
  type SafetySetting,
  ThinkingLevel,
} from "@google/genai";
import { initCache, readAndProcessCache, writeCache } from "./helpers/cache.ts";
import estimateGeminiCost from "./helpers/estimateGeminiCost.ts";
import { processResponse } from "./helpers/processResponse.ts";
import readVertexCredentials from "./helpers/readVertexCredentials.ts";

/** A file entry passed to {@link askGemini} via the `files` option.
 * @inline
 */
export type GeminiFile = NonNullable<AskGeminiOptions["files"]>[number];

/** The detailed response shape returned by {@link askGemini}.
 * @inline
 */
export type GeminiDetailedResponse<ResponseValue = unknown> = Awaited<
  ReturnType<typeof askGemini<ResponseValue>>
>;

/** Configuration accepted by {@link askGemini}.
 * @inline
 */
export type AskGeminiOptions<ResponseValue = unknown> = NonNullable<
  Parameters<typeof askGemini<ResponseValue>>[1]
>;

/**
 * Interacts with Google's Gemini models to perform a wide range of tasks,
 * from answering questions to analyzing multimedia content.
 *
 * **Authentication**: set `AI_KEY` (API key) or `AI_PROJECT` + `AI_LOCATION`
 * (Vertex AI) environment variables, or pass credentials directly via options.
 * The Gemini Developer API defaults to `v1`.
 *
 * **Caching**: the original model response is saved in `.journalism-cache`
 * before `processResponse` runs. The callback also runs on cache hits. If it
 * throws or rejects, the error propagates and the original response stays cached.
 * Explicit Vertex AI service accounts use separate cache entries per account and deployment.
 * Remote files are cached by URI. Replacing an object at the same URI can return
 * an older cached result. Use `cache: false` to bypass the cache.
 *
 * **File handling**: pass files via `files: [{ path, type }]`. Attach local files,
 * `gs://` Cloud Storage URIs, or publicly accessible HTTP(S) URLs. Use
 * `type: "video"` for YouTube URLs. For YouTube URLs and other video files,
 * you can set `videoMetadata` with `startOffset`, `endOffset`, and `fps`.
 *
 * **Web Search Grounding**: set `webSearch: true` to let the model search the
 * web in real time (extra API cost).
 *
 * **Cost estimates**: `estimatedCost` uses regular global USD list rates for
 * supported models, including for reasoning tokens. Those rates apply to the
 * estimate during promotions. Cached responses retain their original estimate.
 *
 * Thinking defaults to `"low"` when neither thinking option is supplied.
 * If the call fails with a thinking configuration error, pass a supported
 * `thinkingLevel` or `thinkingBudget` for your model.
 *
 * Safety filters are on by default (`true`) but off when using Vertex AI
 * (`false`); override with `safetyEnabled`.
 *
 * @example
 * ```ts
 * const result = await askGemini("What is the capital of France?");
 * console.log(result.response); // "Paris"
 * ```
 *
 * @example
 * ```ts
 * // Pass credentials directly.
 * const response = await askGemini("What is the capital of France?", {
 *   apiKey: "your_api_key",
 *   model: "gemini-3.5-flash",
 * });
 *
 * // Vertex AI.
 * const vertexResponse = await askGemini("What is the capital of France?", {
 *   vertex: true,
 *   model: "gemini-3.5-flash",
 *   project: "your_project_id",
 *   location: "us-central1",
 *   credentials: "./vertex-service-account.json",
 * });
 * ```
 *
 * @example
 * ```ts
 * // Web search grounding.
 * const factCheck = await askGemini(
 *   `Verify: "Renewable energy now accounts for over 30% of global electricity generation."`,
 *   { webSearch: true },
 * );
 * ```
 *
 * @example
 * ```ts
 * // Structured JSON output with a Zod schema.
 * import * as z from "zod";
 * const schema = z.toJSONSchema(z.array(z.object({ name: z.string(), age: z.number() })));
 * await askGemini("Give me 10 random people.", { schemaJson: schema });
 * ```
 *
 * @example
 * ```ts
 * // Analyse a local image.
 * const info = await askGemini("Describe this image.", {
 *   files: [{ path: "./photo.jpg", type: "image" }],
 * });
 * ```
 *
 * @example
 * ```ts
 * // Analyse a file stored in Google Cloud Storage.
 * const result = await askGemini("Summarize this document.", {
 *   files: [{ path: "gs://my-bucket/report.pdf", type: "pdf" }],
 *   vertex: true,
 *   project: "my-gcp-project",
 *   location: "us-central1",
 * });
 * ```
 *
 * @example
 * ```ts
 * // Analyze the first five seconds of a public YouTube video.
 * // At 0.5 fps, Gemini samples one frame every two seconds.
 * const result = await askGemini("Describe what happens in this clip.", {
 *   files: [{
 *     path: "https://www.youtube.com/watch?v=0cBh_LwbkfE",
 *     type: "video",
 *     videoMetadata: { startOffset: "0s", endOffset: "5s", fps: 0.5 },
 *   }],
 * });
 * console.log(result.response);
 * ```
 *
 * @example
 * ```ts
 * // Access token usage and estimated cost directly from the response.
 * const result = await askGemini("What is the capital of France?");
 * console.log(result.response); // "Paris"
 * console.log(`${result.totalTokens} tokens, $${result.estimatedCost}`);
 * ```
 *
 * @example
 * ```ts
 * const result = await askGemini("Summarize these notes.", {
 *   scheduleRequest: async (send) => {
 *     await new Promise((resolve) => setTimeout(resolve, 250));
 *     return send();
 *   },
 * });
 * console.log(result.response);
 * ```
 *
 * @param prompt - The primary text prompt.
 * @param options.systemPrompt - Optional system prompt.
 * @param options.model - Model name; defaults to `AI_MODEL` env var.
 * @param options.apiKey - API key; defaults to `AI_KEY` env var.
 * @param options.vertex - Use Vertex AI authentication.
 * @param options.project - GCP project ID; defaults to `AI_PROJECT` env var.
 * @param options.location - GCP location; defaults to `AI_LOCATION` env var.
 * @param options.webSearch - Enable web search grounding (extra cost).
 * @param options.files - Files to send alongside the prompt, in order. Each entry has a `path` (local path, `gs://` URI, or HTTP(S) URL) and a `type` (`"image"`, `"video"`, `"audio"`, `"pdf"`, or `"text"`). For YouTube URLs and other video files, you can set `videoMetadata` with `startOffset`, `endOffset`, and `fps`. All files are appended as separate content parts after the prompt.
 * @param options.schemaJson - Zod JSON schema for structured output.
 * @param options.thinkingBudget - Reasoning token budget for models that accept budgets. Use `0` to disable thinking where supported, `-1` for a dynamic budget, or a positive number for a fixed budget. An explicit `thinkingLevel` takes precedence.
 * @param options.thinkingLevel - Use `"minimal"`, `"low"`, `"medium"`, or `"high"` as supported by the model. Defaults to `"low"` when no budget is supplied. Set a level explicitly to request thought summaries.
 * @param options.temperature - Sampling temperature sent to Gemini.
 * @param options.safetyEnabled - Override safety filter defaults; this library requires `true` with API-key authentication.
 * @param options.geminiParameters - Extra params merged into `generateContent` and included in the cache key. Requests with a custom fetch implementation or callable tools bypass the cache.
 *
 * @typeParam ResponseValue - The type of `result.response`. Inferred from `processResponse` when provided and defaults to `unknown`.
 * @category AI
 */
export default function askGemini<ResponseValue = unknown>(
  prompt: string,
  options?: {
    systemPrompt?: string;
    model?: string;
    apiKey?: string;
    /**
     * Selects Vertex AI using a service-account JSON file path or email and private key.
     * Requires a project and location, either in the options or in the environment.
     * Cannot be combined with `apiKey` or `vertex: false`.
     */
    credentials?: { email: string; privateKey: string } | string;
    vertex?: boolean;
    project?: string;
    location?: string;
    webSearch?: boolean;
    files?: {
      /** Local path, `gs://` Cloud Storage URI, or HTTP(S) URL to the file. */
      path: string;
      /** The file's media type. */
      type: "image" | "video" | "audio" | "pdf" | "text";
      /**
       * Clip a video or set its frame sampling rate. Only used with `type: "video"`.
       * @example
       * ```ts
       * { startOffset: "0s", endOffset: "10s", fps: 0.5 }
       * ```
       */
      videoMetadata?: {
        /** Clip start as a duration in seconds, for example `"3.5s"`. */
        startOffset?: string;
        /** Clip end as a duration in seconds, for example `"10s"`. */
        endOffset?: string;
        /** Frames sampled per second. Gemini defaults to 1 when omitted. */
        fps?: number;
      };
    }[];
    schemaJson?: unknown;
    /** Cache the original model response before calling `processResponse`. Defaults to true. */
    cache?: boolean;
    /** Transform or validate the model response on every call, including cache hits. Callback failures leave the original response cached. */
    processResponse?: (response: unknown) => ResponseValue | Promise<ResponseValue>;
    thinkingBudget?: number;
    thinkingLevel?: "minimal" | "low" | "medium" | "high";
    temperature?: number;
    safetyEnabled?: boolean;
    geminiParameters?: Partial<GenerateContentParameters>;
    /**
     * Schedules each model HTTP attempt after request preparation and authentication.
     * Call the supplied function to send the request and return its response.
     * Cache hits bypass the scheduler. The SDK's HTTP timeout includes time waiting to send.
     */
    scheduleRequest?: (send: () => Promise<Response>) => Promise<Response>;
  },
): Promise<{
  response: ResponseValue;
  fromCache: boolean;
  prompt: string;
  systemPrompt: string | null;
  webSearch: boolean;
  thinkingLevel: "minimal" | "low" | "medium" | "high" | null;
  safetyEnabled: boolean;
  files: {
    path: string;
    type: "image" | "video" | "audio" | "pdf" | "text";
    videoMetadata?: {
      startOffset?: string;
      endOffset?: string;
      fps?: number;
    };
  }[];
  promptTokenCount: number;
  outputTokenCount: number;
  totalTokens: number;
  /** Tokens per second; cached zero-duration rates are null after JSON serialization. */
  tokensPerSecond: number | null;
  estimatedCost: number | null;
  durationMs: number;
  model: string;
  thoughts: string | null;
  thoughtsTokenCount: number;
}>;
export default async function askGemini(
  prompt: string,
  options: AskGeminiOptions = {},
): Promise<GeminiDetailedResponse> {
  const start = Date.now();
  if (
    options.credentials !== undefined &&
    (options.apiKey !== undefined || options.vertex === false)
  ) {
    throw new Error("Vertex AI credentials cannot be combined with apiKey or vertex: false.");
  }
  const usesVertexAI =
    options.credentials !== undefined ||
    options.vertex === true ||
    (!options.apiKey &&
      !options.project &&
      !options.location &&
      Boolean(process.env.AI_PROJECT && process.env.AI_LOCATION));
  const safetyEnabled = options.safetyEnabled ?? !usesVertexAI;
  if (!usesVertexAI && !safetyEnabled) {
    throw new Error("Use safetyEnabled: true with Gemini API-key authentication.");
  }

  const thinkingLevel =
    options.thinkingLevel ?? (options.thinkingBudget === undefined ? "low" : null);
  const overrides = options.geminiParameters;
  const detailedData: GeminiDetailedResponse<unknown> = {
    response: undefined,
    prompt: prompt,
    systemPrompt: options.systemPrompt ?? null,
    webSearch: options.webSearch ?? false,
    thinkingLevel:
      overrides && Object.hasOwn(overrides, "config")
        ? (options.thinkingLevel ?? null)
        : thinkingLevel,
    safetyEnabled,
    files: [],
    fromCache: false,
    model: "",
    promptTokenCount: 0,
    outputTokenCount: 0,
    totalTokens: 0,
    tokensPerSecond: 0,
    estimatedCost: null,
    durationMs: 0,
    thoughts: null,
    thoughtsTokenCount: 0,
  };

  // Auth
  let client: GoogleGenAI;
  let vertexCacheScope: { account: string; project: string; location: string } | undefined;
  if (options.credentials !== undefined) {
    const project = options.project ?? process.env.AI_PROJECT;
    const location = options.location ?? process.env.AI_LOCATION;
    if (!project || !location) {
      throw new Error("Vertex AI credentials require a project and location.");
    }
    const credentials = await readVertexCredentials(options.credentials);
    client = new GoogleGenAI({
      vertexai: true,
      project,
      location,
      googleAuthOptions: { credentials },
    });
    vertexCacheScope = { account: credentials.client_email, project, location };
  } else if (options.vertex || options.apiKey || options.project || options.location) {
    client = new GoogleGenAI({
      apiKey: options.apiKey,
      vertexai: options.vertex,
      project: options.project,
      location: options.location,
    });
  } else if (process.env.AI_PROJECT && process.env.AI_LOCATION) {
    client = new GoogleGenAI({
      vertexai: true,
      project: process.env.AI_PROJECT,
      location: process.env.AI_LOCATION,
    });
  } else if (process.env.AI_KEY) {
    client = new GoogleGenAI({
      apiKey: process.env.AI_KEY,
    });
  } else {
    throw new Error(
      "No API key or project/location found. Please set AI_KEY, AI_PROJECT and AI_LOCATION in your environment variables or pass them as options.",
    );
  }

  const model = options.model ?? process.env.AI_MODEL;
  if (!model) {
    throw new Error(
      "Model not specified. Use the AI_MODEL environment variable or pass it as an option.",
    );
  }

  detailedData.model = model;

  // Build contents
  const contents: ContentListUnion = [];

  const mimeTypes: Record<GeminiFile["type"], string> = {
    image: "image/jpeg",
    audio: "audio/mp3",
    video: "video/mp4",
    pdf: "application/pdf",
    text: "text/plain",
  };

  contents.push(prompt);

  for (const { path, type, videoMetadata } of options.files ?? []) {
    const mimeType = mimeTypes[type];
    const metadata = type === "video" && videoMetadata ? { videoMetadata } : {};
    if (path.startsWith("gs://") || /^https?:\/\//i.test(path)) {
      contents.push({ fileData: { fileUri: path, mimeType }, ...metadata });
    } else if (type === "text") {
      contents.push(readFileSync(path, { encoding: "utf-8" }));
    } else {
      const data = readFileSync(path, { encoding: "base64" });
      contents.push({ inlineData: { data, mimeType }, ...metadata });
    }
  }

  detailedData.prompt = prompt;
  detailedData.systemPrompt = options.systemPrompt ?? null;
  detailedData.webSearch = options.webSearch ?? false;
  detailedData.files = options.files ?? [];

  detailedData.safetyEnabled = safetyEnabled;

  const safetySettings: SafetySetting[] | undefined =
    safetyEnabled === false
      ? [
          {
            category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
            threshold: HarmBlockThreshold.BLOCK_NONE,
          },
          {
            category: HarmCategory.HARM_CATEGORY_HARASSMENT,
            threshold: HarmBlockThreshold.BLOCK_NONE,
          },
          {
            category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
            threshold: HarmBlockThreshold.BLOCK_NONE,
          },
          {
            category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
            threshold: HarmBlockThreshold.BLOCK_NONE,
          },
          {
            category: HarmCategory.HARM_CATEGORY_UNSPECIFIED,
            threshold: HarmBlockThreshold.BLOCK_NONE,
          },
        ]
      : undefined;

  const webSearch = options.webSearch ?? false;

  const params = {
    model,
    contents,
    config: {
      systemInstruction: options.systemPrompt,
      safetySettings,
      responseMimeType: options.schemaJson ? "application/json" : undefined,
      responseJsonSchema: options.schemaJson,
      thinkingConfig: thinkingLevel
        ? {
            thinkingLevel: {
              minimal: ThinkingLevel.MINIMAL,
              low: ThinkingLevel.LOW,
              medium: ThinkingLevel.MEDIUM,
              high: ThinkingLevel.HIGH,
            }[thinkingLevel],
            includeThoughts: options.thinkingLevel !== undefined,
          }
        : {
            thinkingBudget: options.thinkingBudget,
            includeThoughts: (options.thinkingBudget ?? 0) !== 0,
          },
      temperature: options.temperature ?? 0,
      tools: webSearch ? [{ googleSearch: {} }] : undefined,
    },
  };

  // Cache check
  const hasExecutableOverrides =
    overrides?.config?.httpOptions?.fetch !== undefined ||
    overrides?.config?.tools?.some((tool) => "callTool" in tool);
  const cacheFiles =
    (options.cache ?? true) && !hasExecutableOverrides
      ? initCache({
          ...params,
          // An explicit undefined still replaces a default during the shallow merge.
          geminiParameters: overrides && Object.entries(overrides),
          vertexCacheScope,
        })
      : null;
  if (cacheFiles) {
    const hit = await readAndProcessCache(
      cacheFiles.cacheFile,
      (value): GeminiDetailedResponse => geminiCachedResponse.parse(value),
      options.processResponse,
    );
    if (hit !== null) {
      return { ...hit, fromCache: true };
    }
  }

  // API call
  const request: GenerateContentParameters = { ...params, ...overrides };
  const scheduleRequest = options.scheduleRequest;
  if (scheduleRequest) {
    const httpOptions = request.config?.httpOptions;
    const fetch = httpOptions?.fetch ?? ((input, init) => globalThis.fetch(input, init));
    request.config = {
      ...request.config,
      httpOptions: {
        ...httpOptions,
        fetch: (input, init) => scheduleRequest(() => fetch(input, init)),
      },
    };
  }
  const result = await client.models.generateContent(request);

  let thoughts: string | null = null;
  let returnedResponse = "";
  const finalUsageMetadata = result.usageMetadata ?? null;

  for (const p of result.candidates?.at(0)?.content?.parts ?? []) {
    if (!p.text) {
      continue;
    } else if (p.thought) {
      thoughts = (thoughts ?? "") + p.text;
    } else {
      returnedResponse += p.text;
    }
  }

  // Post-process
  const response = processResponse(returnedResponse, {
    parseJson: !!options.schemaJson,
  });

  detailedData.response = response;

  // Metrics and pricing
  const durationMs = Date.now() - start;
  const promptTokenCount = finalUsageMetadata?.promptTokenCount ?? 0;
  const outputTokenCount = finalUsageMetadata?.candidatesTokenCount ?? 0;
  const thoughtsTokenCount = finalUsageMetadata?.thoughtsTokenCount ?? 0;
  const totalTokens = finalUsageMetadata?.totalTokenCount ?? 0;
  const tokensPerSecond = totalTokens / (durationMs / 1000);

  detailedData.promptTokenCount = promptTokenCount;
  detailedData.outputTokenCount = outputTokenCount;
  detailedData.totalTokens = totalTokens;
  detailedData.tokensPerSecond = tokensPerSecond;
  detailedData.durationMs = durationMs;
  detailedData.thoughts = thoughts;
  detailedData.thoughtsTokenCount = thoughtsTokenCount;

  if (finalUsageMetadata) {
    const hasAudio = options.files?.some((f) => f.type === "audio") ?? false;
    detailedData.estimatedCost = estimateGeminiCost(
      model,
      promptTokenCount,
      outputTokenCount,
      thoughtsTokenCount,
      hasAudio,
    );
  }

  if (cacheFiles) {
    writeCache(cacheFiles.cacheFile, detailedData);
  }

  const processedResponse = options.processResponse
    ? await options.processResponse(detailedData.response)
    : detailedData.response;

  return { ...detailedData, response: processedResponse };
}
