import askGemini, { type AskGeminiOptions, type GeminiDetailedResponse } from "./askGemini.ts";
import sleep from "./helpers/sleep.ts";

/** @inline */
type AskGeminiPoolRequest<TResponse> = Parameters<typeof askGeminiPool<TResponse>>[0][number];
/** @inline */
type ReturnedGeminiRequest<TResponse> = Omit<AskGeminiPoolRequest<TResponse>, "options"> & {
  options?: Omit<AskGeminiOptions<TResponse>, "processResponse" | "credentials">;
};
type AskGeminiPoolOptions = NonNullable<Parameters<typeof askGeminiPool>[2]>;
type AskGeminiPoolResult<TResponse> = Awaited<ReturnType<typeof askGeminiPool<TResponse>>>;

type AskGeminiExecutor<TResponse> = (
  prompt: string,
  options: AskGeminiOptions<TResponse>,
) => Promise<GeminiDetailedResponse<TResponse>>;

function withoutCredentials<TResponse>(
  request: AskGeminiPoolRequest<TResponse>,
): ReturnedGeminiRequest<TResponse> {
  if (request.options?.credentials === undefined) return request;
  const { credentials: _credentials, ...options } = request.options;
  return { ...request, options };
}

/**
 * Processes multiple Gemini requests concurrently using a pool of workers. This function wraps {@link askGemini} and manages parallel execution, retries, progress logging, and error handling for batch operations.
 *
 * Each request in the array is processed by a worker from the pool. The pool size controls how many requests run simultaneously. Results and errors are returned separately, sorted by their original index, making it easy to match outputs back to inputs.
 *
 * With caching enabled, `processResponse` runs on both fresh and cached answers.
 * The pool caches the original answer only after processing succeeds. If the
 * callback throws or rejects, the pool discards that answer and requests a
 * fresh one on retry. Set `options.cache: false` to bypass the cache.
 * Summing the returned cost estimates excludes failed attempts, even when a retry succeeds.
 *
 * **Thinking** defaults to `"low"` for each request. To override it, set a
 * supported `thinkingLevel` or `thinkingBudget` in that request's `options`.
 * A rejected setting follows the pool's retry policy. If the request ultimately
 * fails, its error appears in `errors`.
 *
 * @example
 * ```ts
 * // Basic usage: Process a batch of prompts with a pool of 5 concurrent workers.
 * const { results, errors } = await askGeminiPool(
 *   [
 *     { prompt: "What is the capital of France?" },
 *     { prompt: "What is the capital of Germany?" },
 *     { prompt: "What is the capital of Italy?" },
 *   ],
 *   5,
 * );
 * for (const r of results) {
 *   console.log(r.result.response);
 * }
 * ```
 *
 * @example
 * ```ts
 * // Use an id to easily identify each request in the results.
 * const { results, errors } = await askGeminiPool(
 *   [
 *     { id: "france", prompt: "What is the capital of France?" },
 *     { id: "germany", prompt: "What is the capital of Germany?" },
 *   ],
 *   2,
 * );
 * for (const r of results) {
 *   console.log(r.request.id, r.result.response);
 * }
 * ```
 *
 * @example
 * ```ts
 * // Enable progress logging and retries.
 * const { results, errors } = await askGeminiPool(
 *   [
 *     { prompt: "Summarize this article.", options: { files: [{ path: "./article1.txt", type: "text" }], schemaJson: schema } },
 *     { prompt: "Summarize this article.", options: { files: [{ path: "./article2.txt", type: "text" }], schemaJson: schema } },
 *   ],
 *   3,
 *   {
 *     logProgress: true,
 *     retry: 2,
 *   },
 * );
 * console.log(`${results.length} succeeded, ${errors.length} failed`);
 * ```
 *
 * @example
 * ```ts
 * // Use retryCheck to only retry on specific errors.
 * const { results, errors } = await askGeminiPool(
 *   [
 *     { prompt: "Analyze this image.", options: { files: [{ path: "./photo.jpg", type: "image" }], schemaJson: schema } },
 *   ],
 *   1,
 *   {
 *     retry: 3,
 *     retryCheck: (error) => {
 *       // Only retry on rate limit errors
 *       return error instanceof Error && error.message.includes("429");
 *     },
 *   },
 * );
 * ```
 *
 * @example
 * ```ts
 * // Use schemaJson to enforce structured output with a specific schema.
 * import * as z from "zod";
 *
 * const schema = z.toJSONSchema(
 *   z.object({
 *     people: z.array(z.object({
 *       name: z.string(),
 *       age: z.number(),
 *       gender: z.enum(["man", "woman"]),
 *     })),
 *   }),
 * );
 *
 * const { results, errors } = await askGeminiPool(
 *   [
 *     { prompt: "Give me 5 characters from Harry Potter.", options: { schemaJson: schema } },
 *     { prompt: "Give me 5 characters from Lord of the Rings.", options: { schemaJson: schema } },
 *   ],
 *   2,
 * );
 * // Each result.response will conform to the specified schema
 * for (const r of results) {
 *   console.log(r.result.response); // { people: [{ name: "...", age: ..., gender: "..." }, ...] }
 * }
 * ```
 *
 * @param requests - An array of request objects to process.
 * @param poolSize - The number of concurrent workers processing requests.
 * @param poolOptions - Configuration for the pool execution.
 *   @param poolOptions.logProgress - If `true`, logs progress to the console after each completed or failed request. Defaults to `false`.
 *   @param poolOptions.retry - The maximum number of retry attempts for a failed request. Defaults to `0` (no retries).
 *   @param poolOptions.retryCheck - A function that receives the error and returns whether the request should be retried. If not provided, all failed requests are retried up to the `retry` limit.
 *   @param poolOptions.minRequestDurationMs - A minimum duration in milliseconds for each request. If a request completes faster, the worker will wait before picking up the next one. Useful for rate limiting.
 * @returns A Promise that resolves to an object with `results` (successful responses with their index and request) and `errors` (failed requests with their index, request, and error), both sorted by original index. Returned requests omit any service-account `credentials`.
 *
 * @category AI
 */
export default function askGeminiPool<TResponse = unknown>(
  requests: {
    /** Optional identifier retained with the result. */
    id?: string;
    /** Primary text input for Gemini. */
    prompt: string;
    /** Transform or validate each answer, including cache hits. A failed callback discards that answer. */
    processResponse?: (response: unknown) => TResponse | Promise<TResponse>;
    /** Gemini options for this request. Caching defaults to true. */
    options?: Omit<AskGeminiOptions<TResponse>, "processResponse">;
  }[],
  poolSize: number,
  poolOptions?: {
    logProgress?: boolean;
    retry?: number;
    retryCheck?: (error: unknown) => Promise<boolean> | boolean;
    minRequestDurationMs?: number;
  },
): Promise<{
  results: {
    index: number;
    request: ReturnedGeminiRequest<TResponse>;
    result: GeminiDetailedResponse<TResponse>;
  }[];
  errors: {
    index: number;
    request: ReturnedGeminiRequest<TResponse>;
    error: unknown;
  }[];
}>;
export default function askGeminiPool<TResponse>(
  requests: AskGeminiPoolRequest<TResponse>[],
  poolSize: number,
  poolOptions: AskGeminiPoolOptions = {},
): Promise<AskGeminiPoolResult<TResponse>> {
  return runAskGeminiPool(requests, poolSize, poolOptions, askGemini);
}

/** Runs the Gemini worker pool with an injectable executor for deterministic testing. */
export async function runAskGeminiPool<TResponse = unknown>(
  requests: AskGeminiPoolRequest<TResponse>[],
  poolSize: number,
  poolOptions: AskGeminiPoolOptions,
  executeRequest: AskGeminiExecutor<TResponse>,
): Promise<AskGeminiPoolResult<TResponse>> {
  const maxRetries = poolOptions.retry ?? 0;
  const results: AskGeminiPoolResult<TResponse>["results"] = [];
  const errors: AskGeminiPoolResult<TResponse>["errors"] = [];
  const queue = requests.map((req, index) => ({ req, index, attempt: 0 }));
  let completed = 0;
  let activeWorkers = 0;

  // Worker function that continuously processes items from the queue
  const worker = async () => {
    while (queue.length > 0) {
      const item = queue.shift();
      if (!item) break;

      const { req, index, attempt } = item;

      activeWorkers++;
      const requestStart = Date.now();

      try {
        const result = await executeRequest(req.prompt, {
          ...req.options,
          processResponse: req.processResponse,
        });
        results.push({ index, request: withoutCredentials(req), result });
        completed++;
        activeWorkers--;

        if (poolOptions.logProgress) {
          const durationMs = Date.now() - requestStart;
          const durationSec = (durationMs / 1000).toFixed(2);
          const outstanding = requests.length - completed;
          console.log(
            `[askGeminiPool] Request ${index} processed | Duration: ${durationSec}s | Outstanding: ${outstanding} | Active: ${activeWorkers}`,
          );
        }
      } catch (error) {
        activeWorkers--;

        // Retry logic
        if (
          poolOptions.retryCheck
            ? (await poolOptions.retryCheck(error)) && attempt < maxRetries
            : attempt < maxRetries
        ) {
          // Re-queue the request with incremented attempt count
          queue.push({ req, index, attempt: attempt + 1 });

          if (poolOptions.logProgress) {
            const durationMs = Date.now() - requestStart;
            const durationSec = (durationMs / 1000).toFixed(2);
            console.log(
              `[askGeminiPool] Request ${index} failed (attempt ${
                attempt + 1
              }/${maxRetries + 1}) | Duration: ${durationSec}s | Retrying...`,
            );
          }
        } else {
          // Max retries exceeded, store the error
          errors.push({ index, request: withoutCredentials(req), error });
          completed++;

          if (poolOptions.logProgress) {
            const durationMs = Date.now() - requestStart;
            const durationSec = (durationMs / 1000).toFixed(2);
            const outstanding = requests.length - completed;
            console.log(
              `[askGeminiPool] Request ${index} failed after ${
                maxRetries + 1
              } attempts | Duration: ${durationSec}s | Outstanding: ${outstanding} | Active: ${activeWorkers}`,
            );
          }
        }
      }

      // Enforce minimum request duration if specified
      if (poolOptions.minRequestDurationMs) {
        await sleep(poolOptions.minRequestDurationMs, requestStart);
      }
    }
  };

  // Start a pool of workers
  const numWorkers = Math.min(poolSize, requests.length);
  const workers = Array.from({ length: numWorkers }, () => worker());

  // Wait for all workers to complete
  await Promise.all(workers);

  return {
    results: results.sort((a, b) => a.index - b.index),
    errors: errors.sort((a, b) => a.index - b.index),
  };
}
