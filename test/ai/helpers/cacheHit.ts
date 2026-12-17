import { expect } from "vite-plus/test";

// Each read has its own timing, even for successive hits on the same file.
const cacheDurationMs: unknown = expect.any(Number);
export const cacheHit = { fromCache: true, cacheDurationMs };
