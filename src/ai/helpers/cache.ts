import crypto from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const CACHE_PATH = "./.journalism-cache";

/**
 * Initialises the cache directory and returns a deterministic file path
 * derived from a SHA-256 hash of the request parameters.
 */
export function initCache(hashInput: unknown, prefix = "askAI"): { cacheFile: string } {
  if (!existsSync(CACHE_PATH)) {
    mkdirSync(CACHE_PATH);
  }
  const hash = crypto.createHash("sha256").update(JSON.stringify(hashInput)).digest("hex");
  return { cacheFile: `${CACHE_PATH}/${prefix}-${hash}.json` };
}

/**
 * Serve validated hits without pacing. A rejected hit is discarded so that
 * the caller can retry. Never remove a newer response written during processing.
 */
export async function executeAIRequest<T extends { fromCache: boolean }>(options: {
  cacheFile?: string;
  decode: (value: unknown) => T;
  send: () => Promise<T>;
  processResult?: (result: T) => Promise<T>;
}): Promise<T> {
  const { cacheFile, decode, send, processResult } = options;
  if (cacheFile && existsSync(cacheFile)) {
    const saved = readFileSync(cacheFile, "utf8");
    try {
      const hit = { ...decode(JSON.parse(saved)), fromCache: true };
      return processResult ? await processResult(hit) : hit;
    } catch (error) {
      if (existsSync(cacheFile) && readFileSync(cacheFile, "utf8") === saved) {
        rmSync(cacheFile, { force: true });
      }
      throw error;
    }
  }

  const original = await send();
  const result = processResult ? await processResult(original) : original;
  if (cacheFile) writeFileSync(cacheFile, JSON.stringify(original));
  return result;
}

/** Run the pacing hook after preparing the payload. Exclude its wait from the duration. */
export async function dispatchRequest<T>(
  beforeRequest: (() => void | Promise<void>) | undefined,
  send: () => Promise<T>,
) {
  if (beforeRequest) await beforeRequest();
  const start = Date.now();
  const result = await send();
  return { result, durationMs: Date.now() - start };
}

/** Send only measurements to the usage callback, before parsing or validation can fail. */
export function generationUsage({
  fromCache,
  promptTokenCount,
  outputTokenCount,
  durationMs,
}: {
  fromCache: boolean;
  promptTokenCount: number;
  outputTokenCount: number;
  durationMs: number;
}) {
  return { fromCache, promptTokenCount, outputTokenCount, durationMs };
}

/** Preserve the original answer even when a callback mutates its input. */
export async function processGeneration<T extends { response: unknown }>(
  result: T,
  callback?: (response: unknown) => unknown,
): Promise<T> {
  if (!callback) return result;
  const response = await callback(structuredClone(result.response));
  return { ...result, response };
}
