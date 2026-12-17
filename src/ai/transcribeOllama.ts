import { extname } from "node:path";
import { z } from "zod";
import { dispatchRequest } from "./helpers/cache.ts";
import getOllamaEndpoint from "./helpers/getOllamaEndpoint.ts";
import {
  readRecording,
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
 * Transcribes a local WAV recording with Ollama's `/v1/audio/transcriptions`
 * endpoint. Choose an audio-capable model. Ollama accepts WAV up to 512 MiB,
 * two hours and 384 kHz. To convert other recordings to WAV, you can run
 * `ffmpeg -i interview.mp4 -vn -ac 1 -ar 16000 interview.wav`.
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
 * await transcribeOllama("./interview.wav", {
 *   model: "gemma4:12b-mlx",
 *   verbose: true,
 * });
 * ```
 * @param recording Local WAV file path.
 * @param options Model, server and request settings.
 * @returns The transcript, timed segments, recording length in seconds,
 * model, cache status and request duration in milliseconds.
 * @category AI
 */
export default async function transcribeOllama(
  recording: string,
  options: {
    /** Defaults to `AI_TRANSCRIPTION_MODEL`. */
    model?: string;
    /** Custom Ollama server settings. Defaults to the local server. */
    ollama?: {
      /** Base URL without `/v1`, for example `http://localhost:11434`. */
      host: string;
      /** Additional headers for this server. */
      headers?: HeadersInit;
    };
    /** Cache results locally. Defaults to true. */
    cache?: boolean;
    /** Log the returned object, including the transcript and timings. Defaults to false. */
    verbose?: boolean;
    /** Awaited before each uncached request. Throwing prevents dispatch. */
    beforeRequest?: () => Promise<void> | void;
  } = {},
): Promise<{
  text: string;
  segments: { text: string; start: number; end: number }[];
  durationSeconds: number;
  model: string;
  fromCache: boolean;
  /** Milliseconds spent reading and validating this cache hit, or null for a fresh request. */
  cacheDurationMs: number | null;
  durationMs: number;
}> {
  const model = transcriptionModel(options.model);
  const { beforeRequest, verbose, cache, ollama } = options;
  if (recording.startsWith("gs://") || extname(recording).toLowerCase() !== ".wav") {
    throw new Error(
      "Ollama transcription requires a local WAV file. Extract or convert the audio first.",
    );
  }
  if (ollama !== undefined && !ollama?.host) {
    throw new Error("Specify ollama.host when configuring a custom transcription server.");
  }
  const host = new URL(ollama === undefined ? getOllamaEndpoint() : ollama.host);
  if (
    !["http:", "https:"].includes(host.protocol) ||
    host.search ||
    host.hash ||
    host.username ||
    host.password
  ) {
    throw new Error("Use an HTTP or HTTPS Ollama host without credentials, a query or a fragment.");
  }
  const endpoint = host.href.replace(/\/$/, "") + "/v1/audio/transcriptions";
  const headers = new Headers(ollama?.headers);
  headers.delete("Content-Type");
  const audio = await readRecording(recording, 512 * 1024 * 1024);
  const identity = {
    backend: "ollama",
    model,
    endpoint,
    headers: [...headers],
    format: "verbose_json",
  };

  const transcript = await requestTranscription(audio, identity, cache, resultSchema, async () => {
    const body = new FormData();
    body.set("model", model);
    body.set("response_format", identity.format);
    body.set("file", new Blob([audio], { type: "audio/wav" }), "recording.wav");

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
  if (verbose) console.log(transcript);
  return transcript;
}
