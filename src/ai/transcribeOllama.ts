import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { z } from "zod";
import { dispatchRequest } from "./helpers/cache.ts";
import getFileMimeType from "./helpers/getFileMimeType.ts";
import getOllamaEndpoint from "./helpers/getOllamaEndpoint.ts";
import {
  requestTranscription,
  timedText,
  transcription,
  transcriptionModel,
} from "./helpers/transcription.ts";

const resultSchema = transcription.extend({
  durationSeconds: z.number().positive(),
  segments: z.array(timedText).min(1),
});

const responseSchema = z.object({
  task: z.literal("transcribe"),
  text: z.string(),
  duration: z.number(),
  segments: z.array(timedText),
  truncated: z.literal(false).optional(),
  finish_reason: z.literal("stop").optional(),
});

/**
 * Transcribes a local recording with Ollama's `/v1/audio/transcriptions`
 * endpoint. Choose an audio-capable model.
 *
 * Pass `ollama: { host, headers }` for a custom server. The Ollama SDK lacks
 * this endpoint, so the function sends the request directly.
 *
 * Empty transcripts and reported incomplete results throw.
 * Each segment has `text`, `start` and `end` in seconds from the start of
 * the recording. A segment may contain several speakers. Check quotes,
 * names and figures against the original audio. A model can omit speech even
 * when the request succeeds.
 *
 * The transcript is cached in `.journalism-cache` by default. A hit preserves
 * the original request time. Use `cache: false` to bypass reads and writes.
 *
 * `durationMs` measures the original model request. On a cache hit,
 * `cacheDurationMs` measures reading and validating the saved transcript.
 * Fresh requests return `null` for `cacheDurationMs`.
 *
 * @example
 * ```ts
 * const result = await transcribeOllama("./interview.wav", {
 *   model: "gemma4:12b-mlx",
 * });
 * console.log(result.text, result.segments);
 * ```
 *
 * @param recording - Local recording path.
 * @param options.model - Transcription model. Defaults to `AI_TRANSCRIPTION_MODEL`.
 * @param options.ollama - Custom Ollama server settings. Defaults to the local server.
 * @param options.cache - Cache transcripts locally. Defaults to `true`.
 * @param options.beforeRequest - Runs before each uncached request. The function waits for this callback and cancels the request if it throws.
 *
 * @returns The transcript, timed segments, recording length in seconds,
 * model, cache status and request duration in milliseconds.
 * @category AI
 */
export default async function transcribeOllama(
  recording: string,
  options: {
    model?: string;
    ollama?: {
      /** Base URL without `/v1`, for example `http://localhost:11434`. */
      host: string;
      /** Additional headers for this server. */
      headers?: HeadersInit;
    };
    cache?: boolean;
    beforeRequest?: () => Promise<void> | void;
  } = {},
): Promise<{
  text: string;
  segments: { text: string; start: number; end: number }[];
  durationSeconds: number;
  model: string;
  fromCache: boolean;
  cacheDurationMs: number | null;
  durationMs: number;
}> {
  const model = transcriptionModel(options.model);
  const { beforeRequest, cache, ollama } = options;
  if (recording.startsWith("gs://")) {
    throw new Error("Ollama transcription requires a local file.");
  }
  if (ollama !== undefined && !ollama?.host) {
    throw new Error("Specify ollama.host when configuring a custom transcription server.");
  }
  const host = new URL(ollama === undefined ? getOllamaEndpoint() : ollama.host);
  if (
    !["http:", "https:"].includes(host.protocol) ||
    host.href.includes("?") ||
    host.href.includes("#") ||
    host.username ||
    host.password
  ) {
    throw new Error("Use an HTTP or HTTPS Ollama host without credentials, a query or a fragment.");
  }
  const endpoint = host.href.replace(/\/$/, "") + "/v1/audio/transcriptions";
  const headers = new Headers(ollama?.headers);
  headers.delete("Content-Type");
  const audio = await readFile(recording);
  const identity = {
    backend: "ollama",
    model,
    endpoint,
    headers: [...headers],
    format: "verbose_json",
    filename: "recording" + extname(recording),
    mimeType: getFileMimeType(recording),
  };

  return requestTranscription(audio, identity, cache, resultSchema, async () => {
    const body = new FormData();
    body.set("model", model);
    body.set("response_format", identity.format);
    body.set("file", new Blob([audio], { type: identity.mimeType }), identity.filename);

    const { result, durationMs } = await dispatchRequest(beforeRequest, async () => {
      const response = await fetch(endpoint, { method: "POST", headers, body, redirect: "error" });
      if (!response.ok) {
        throw new Error(
          `Ollama transcription failed (HTTP ${response.status}): ${await response.text()}`,
        );
      }
      const parsed = responseSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error("Invalid or incomplete Ollama transcription.");
      return parsed.data;
    });
    return {
      text: result.text,
      segments: result.segments,
      durationSeconds: result.duration,
      model,
      durationMs,
      fromCache: false,
    };
  });
}
