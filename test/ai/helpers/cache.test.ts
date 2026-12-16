import { z } from "zod";
import { expect, test, vi } from "vite-plus/test";
import { existsSync, writeFileSync } from "node:fs";
import { executeAIRequest } from "../../../src/ai/helpers/cache.ts";

const decode = (value: unknown) =>
  z.object({ response: z.string(), fromCache: z.boolean() }).parse(value);

test("writes only after processing and always reprocesses the original response", async () => {
  const cacheFile = `cache-${crypto.randomUUID()}.json`;
  const send = vi.fn(async () => ({ response: "raw", fromCache: false }));
  const first = await executeAIRequest({
    cacheFile,
    send,
    decode,
    processResult: async (result) => {
      await Promise.resolve();
      expect(existsSync(cacheFile)).toBe(false);
      return { ...result, response: result.response.toUpperCase() };
    },
  });
  const second = await executeAIRequest({
    cacheFile,
    send,
    decode,
    processResult: async (result) => ({ ...result, response: `${result.response}-async` }),
  });

  expect(first).toEqual({ response: "RAW", fromCache: false });
  expect(second).toEqual({ response: "raw-async", fromCache: true });
  expect(send).toHaveBeenCalledTimes(1);
});

test("does not store rejected answers and removes rejected cache entries", async () => {
  const cacheFile = `cache-${crypto.randomUUID()}.json`;
  const send = vi.fn(async () => ({ response: "raw", fromCache: false }));
  const error = new Error("Failed to process response");
  const reject = () =>
    executeAIRequest({ cacheFile, send, decode, processResult: () => Promise.reject(error) });

  await expect(reject()).rejects.toBe(error);
  expect(existsSync(cacheFile)).toBe(false);
  await executeAIRequest({ cacheFile, send, decode });
  expect(existsSync(cacheFile)).toBe(true);
  await expect(reject()).rejects.toBe(error);
  expect(existsSync(cacheFile)).toBe(false);
  expect(send).toHaveBeenCalledTimes(2);
});

test("a late rejection leaves a newer answer at the same cache key intact", async () => {
  const cacheFile = `cache-${crypto.randomUUID()}.json`;
  const send = vi.fn(async () => ({ response: "old", fromCache: false }));
  await executeAIRequest({ cacheFile, send, decode });
  await expect(
    executeAIRequest({
      cacheFile,
      send,
      decode,
      processResult: async () => {
        writeFileSync(cacheFile, JSON.stringify({ response: "new", fromCache: false }));
        throw new Error("Rejected the old answer");
      },
    }),
  ).rejects.toThrow("Rejected the old answer");

  await expect(executeAIRequest({ cacheFile, send, decode })).resolves.toEqual({
    response: "new",
    fromCache: true,
  });
  expect(send).toHaveBeenCalledTimes(1);
});
