import { z } from "zod";
import { test } from "vite-plus/test";
import { deepStrictEqual as assertEquals, rejects as assertRejects } from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { readAndProcessCache } from "../../../src/ai/helpers/cache.ts";

test("processes cached responses synchronously and asynchronously", async () => {
  const cacheFile = `cache-${crypto.randomUUID()}.json`;
  writeFileSync(cacheFile, JSON.stringify({ response: "raw", count: 1 }));

  const syncResult = await readAndProcessCache(
    cacheFile,
    (value) => z.object({ response: z.unknown(), count: z.number() }).parse(value),
    (response) => String(response).toUpperCase(),
  );
  const asyncResult = await readAndProcessCache(
    cacheFile,
    (value) => z.object({ response: z.unknown(), count: z.number() }).parse(value),
    async (response) => `${String(response)}-async`,
  );

  assertEquals(syncResult, { response: "RAW", count: 1 });
  assertEquals(asyncResult, { response: "raw-async", count: 1 });
});

test("preserves a cached response when processing rejects it", async () => {
  const cacheFile = `cache-${crypto.randomUUID()}.json`;
  const original = { response: "raw" };
  const decode = (value: unknown) => z.object({ response: z.string() }).parse(value);
  const error = new Error("Failed to process response");
  writeFileSync(cacheFile, JSON.stringify(original));

  await assertRejects(
    () => readAndProcessCache(cacheFile, decode, () => Promise.reject(error)),
    error,
  );

  assertEquals(await readAndProcessCache(cacheFile, decode), original);
});
