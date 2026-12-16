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
 * Checks for a cache hit. Returns the cached value or `null` on a miss.
 */
export function readCache(cacheFile: string): unknown {
  if (existsSync(cacheFile)) {
    return JSON.parse(readFileSync(cacheFile, "utf-8"));
  }
  return null;
}

/**
 * Writes a response to the cache.
 */
export function writeCache(cacheFile: string, response: unknown): void {
  writeFileSync(cacheFile, JSON.stringify(response));
}

/**
 * Reads and validates a cached object before optionally transforming its
 * `response`. A validation failure removes the invalid entry. A callback
 * failure propagates and leaves the original response available for reuse.
 */
export async function readAndProcessCache<TCached extends { response: unknown }>(
  cacheFile: string,
  decode: (value: unknown) => TCached,
  processResponse?: (response: unknown) => unknown,
): Promise<TCached | (Omit<TCached, "response"> & { response: unknown }) | null> {
  const value = readCache(cacheFile);
  if (value === null) return null;
  let cached: TCached;
  try {
    cached = decode(value);
  } catch (error) {
    rmSync(cacheFile);
    throw error;
  }
  return processResponse ? { ...cached, response: await processResponse(cached.response) } : cached;
}
