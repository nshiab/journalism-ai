import type { HttpOptions } from "@google/genai";

// The SDK calls fetch after authentication and for each HTTP retry.
export default function scheduledGeminiHttpOptions(
  scheduleRequest: (send: () => Promise<Response>) => Promise<Response>,
  options?: HttpOptions,
): HttpOptions {
  const fetch = options?.fetch ?? ((input, init) => globalThis.fetch(input, init));
  return {
    ...options,
    fetch: (input, init) => scheduleRequest(() => fetch(input, init)),
  };
}
