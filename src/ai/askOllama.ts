import getOllamaEndpoint from "./helpers/getOllamaEndpoint.ts";
import { ollamaCachedResponse } from "./helpers/cachedResponse.ts";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import process from "node:process";
import ollama, { Ollama, type ChatRequest } from "ollama";
import { fromJSONSchema, z } from "zod";
import {
  dispatchRequest,
  executeAIRequest,
  initCache,
  processGeneration,
} from "./helpers/cache.ts";
import { processResponse } from "./helpers/processResponse.ts";

function validateStructuredResponse(response: unknown, schemaJson: unknown): unknown {
  if (schemaJson === undefined) {
    return response;
  }
  const schema = fromJSONSchema(
    typeof schemaJson === "boolean"
      ? schemaJson
      : z.record(z.string(), z.unknown()).parse(schemaJson),
  );
  return schema.parse(response);
}

type AskOllamaOptions = NonNullable<Parameters<typeof askOllama>[1]>;
type OllamaDetailedResponse = Awaited<ReturnType<typeof askOllama>>;

/**
 * Interacts with a local Ollama model to perform a wide range of tasks.
 * Requests no input truncation or context shifting. Throws if Ollama reports
 * that the response reached the token limit.
 *
 * Ollama must be running on the machine. Set the `AI_MODEL` environment
 * variable or pass `model` directly.
 *
 * Pass a custom `Ollama` instance via the `ollama` option to target a
 * non-default host.
 *
 * Pass local files via `files: [{ path, type }]`. Text files become separate
 * messages. Binary files go through Ollama's `images` field. Format support
 * depends on the server and model. PDF text is not extracted locally.
 *
 * `durationMs` measures the original model request. On a cache hit,
 * `cacheDurationMs` measures reading and validating the saved response,
 * excluding `processResponse`. Fresh requests return `null` for `cacheDurationMs`.
 *
 * **Caching**: `processResponse` runs on fresh and cached answers. Only the
 * original answer is saved in `.journalism-cache` after processing succeeds.
 * If the callback throws or rejects, the entry is discarded and the next call
 * requests a fresh answer.
 * Set `cache: false` to disable caching.
 *
 * Temperature defaults to 0 for deterministic responses.
 *
 * @example
 * ```ts
 * // Assumes AI_MODEL is set in environment variables.
 * const result = await askOllama("What is the capital of France?");
 * console.log(result.response); // "Paris"
 * ```
 *
 * @example
 * ```ts
 * // Use a custom Ollama instance.
 * import { Ollama } from "ollama";
 * const client = new Ollama({ host: "http://127.0.0.1:11434" });
 * const result = await askOllama("What is the capital of France?", { ollama: client });
 * ```
 *
 * @example
 * ```ts
 * // Analyse a local image.
 * const result = await askOllama("Describe this image.", {
 *   files: [{ path: "./photo.jpg", type: "image" }],
 * });
 * ```
 *
 * @example
 * ```ts
 * // Structured JSON output.
 * import * as z from "zod";
 * const schema = z.toJSONSchema(z.object({ country: z.string(), capital: z.string() }));
 * const result = await askOllama(
 *   "What is the capital of France?",
 *   { schemaJson: schema },
 * );
 * ```
 *
 * @example
 * ```ts
 * // Enable thinking / reasoning.
 * const result = await askOllama(
 *   "What is 17 * 23?",
 *   { thinkingLevel: "low" },
 * );
 * ```
 *
 * @example
 * ```ts
 * // Access token usage directly from the response.
 * const result = await askOllama("What is the capital of France?");
 * console.log(result.response); // "Paris"
 * console.log(`${result.totalTokens} tokens in ${result.durationMs}ms`);
 * ```
 *
 * @param prompt - The primary text prompt.
 * @param options.model - Model name; defaults to `AI_MODEL` env var.
 * @param options.ollama - Custom `Ollama` instance targeting a specific host.
 * @param options.systemPrompt - Optional system prompt.
 * @param options.files - Local files to send alongside the prompt. Each entry has a `path` and a `type` (`"image"`, `"video"`, `"audio"`, `"pdf"`, or `"text"`). Omit `ollamaParameters.messages` when using `files`.
 * @param options.schemaJson - JSON schema for structured output.
 * @param options.contextWindow - Override the model's context window size.
 * @param options.thinkingLevel - Enables reasoning. Pass `true` for models that only support on/off, or `"low"`, `"medium"`, or `"high"` for granular control.
 * @param options.temperature - Sampling temperature (default 0).
 * @param options.ollamaParameters - Extra params merged into `client.chat`.
 *
 * @category AI
 */
export default function askOllama<TResponse = unknown>(
  prompt: string,
  options?: {
    systemPrompt?: string;
    model?: string;
    ollama?: unknown;
    files?: { path: string; type: "image" | "video" | "audio" | "pdf" | "text" }[];
    schemaJson?: unknown;
    /** Cache the original model response after successful processing. Defaults to true. */
    cache?: boolean;
    /** Awaited before each uncached model request. Throwing prevents dispatch. */
    beforeRequest?: () => Promise<void> | void;
    contextWindow?: number;
    thinkingLevel?: boolean | "low" | "medium" | "high";
    temperature?: number;
    ollamaParameters?: Partial<ChatRequest>;
    /** Transform or validate the response on every call, including cache hits. A failure discards the entry. */
    processResponse?: (response: unknown) => TResponse | Promise<TResponse>;
  },
): Promise<{
  response: TResponse;
  fromCache: boolean;
  cacheDurationMs: number | null;
  prompt: string;
  systemPrompt: string | null;
  thinkingLevel: boolean | "low" | "medium" | "high" | null;
  contextWindow: number | null;
  temperature: number;
  files: { path: string; type: "image" | "video" | "audio" | "pdf" | "text" }[];
  promptTokenCount: number;
  outputTokenCount: number;
  totalTokens: number;
  /** The cached rate is null when duration is zero. */
  tokensPerSecond: number | null;
  durationMs: number;
  model: string;
  thoughts: string | null;
}>;
export default async function askOllama(
  prompt: string,
  options: AskOllamaOptions = {},
): Promise<OllamaDetailedResponse> {
  // The cache key and the request must describe the same settings after an async hook.
  options = {
    ...options,
    files: structuredClone(options.files),
    schemaJson: structuredClone(options.schemaJson),
    ollamaParameters: structuredClone(options.ollamaParameters),
  };
  if (options.files?.length && options.ollamaParameters?.messages !== undefined) {
    throw new Error(
      "Use either files or ollamaParameters.messages. The latter replaces the entire message.",
    );
  }
  const client = options.ollama instanceof Ollama ? options.ollama : ollama;

  const model = options.ollamaParameters?.model ?? options.model ?? process.env.AI_MODEL;
  if (!model) {
    throw new Error(
      "Model not specified. Use the AI_MODEL environment variable or pass it as an option.",
    );
  }

  const hasSchema = options.schemaJson !== undefined;
  const groundedPrompt = hasSchema
    ? `${prompt}\n\nReturn JSON matching this schema exactly:\n${JSON.stringify(
        options.schemaJson,
      )}`
    : prompt;

  // Build message
  const media: Buffer[] = [];
  const message: { role: string; content: string; images?: Uint8Array[] } = {
    role: "user",
    content: groundedPrompt,
  };
  const fileMessages: { role: string; content: string }[] = [];

  for (const { path, type } of options.files ?? []) {
    if (type === "text") {
      const textContent = readFileSync(path, { encoding: "utf-8" });
      fileMessages.push({
        role: "user",
        content: `Content from ${path}:\n${textContent}`,
      });
    } else {
      media.push(readFileSync(path));
    }
  }

  const format =
    typeof options.schemaJson === "boolean"
      ? options.schemaJson
        ? {}
        : { not: {} }
      : typeof options.schemaJson === "string" ||
          (typeof options.schemaJson === "object" && options.schemaJson !== null)
        ? options.schemaJson
        : undefined;

  const request = {
    model,
    messages: [
      ...(options.systemPrompt ? [{ role: "system", content: options.systemPrompt }] : []),
      message,
      ...fileMessages,
    ],
    format,
    options: { temperature: options.temperature ?? 0, num_ctx: options.contextWindow },
    think: options.thinkingLevel,
    ...options.ollamaParameters,
    truncate: false,
    shift: false,
    stream: false,
  } satisfies ChatRequest & { truncate: false; shift: false };
  const cache =
    options.cache === false
      ? undefined
      : initCache({
          provider: "ollama",
          endpoint: getOllamaEndpoint(client),
          request,
          files: options.files,
          media: media.map((bytes) => createHash("sha256").update(bytes).digest("hex")),
          schemaJson: options.schemaJson,
        });

  return executeAIRequest<Omit<OllamaDetailedResponse, "cacheDurationMs">>({
    cacheFile: cache?.cacheFile,
    decode: (value) => ollamaCachedResponse.parse(value),
    processResult(result) {
      result.response = validateStructuredResponse(result.response, options.schemaJson);
      return processGeneration(result, options.processResponse);
    },
    send: async () => {
      if (media.length) message.images = media;
      const { result, durationMs } = await dispatchRequest(options.beforeRequest, () =>
        client.chat(request),
      );

      if (result.done_reason === "length") {
        throw new Error("Ollama truncated the response at the token limit (length).");
      }

      const promptTokenCount = result.prompt_eval_count ?? 0;
      const outputTokenCount = result.eval_count ?? 0;
      const totalTokens = promptTokenCount + outputTokenCount;
      return {
        response: processResponse(result.message.content ?? "", { parseJson: hasSchema }),
        prompt,
        systemPrompt: options.systemPrompt ?? null,
        thinkingLevel: options.thinkingLevel ?? null,
        contextWindow: options.contextWindow ?? null,
        temperature: options.temperature ?? 0,
        files: options.files ?? [],
        fromCache: false,
        model,
        promptTokenCount,
        outputTokenCount,
        totalTokens,
        tokensPerSecond: totalTokens / (durationMs / 1000),
        durationMs,
        thoughts: result.message.thinking ?? null,
      };
    },
  });
}
