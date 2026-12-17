import { AudioTranscriptionConfigMode, GoogleGenAI } from "@google/genai";
import { extname } from "node:path";
import { z } from "zod";
import { dispatchRequest } from "./helpers/cache.ts";
import estimateGeminiCost from "./helpers/estimateGeminiCost.ts";
import getGeminiBackend from "./helpers/getGeminiBackend.ts";
import readVertexCredentials from "./helpers/readVertexCredentials.ts";
import {
  readRecording,
  requestTranscription,
  timedText,
  transcription,
  transcriptionModel,
} from "./helpers/transcription.ts";

const mimeTypes: Record<string, string> = {
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/m4a",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
};

const offset = z
  .string()
  .regex(/^\d+(?:\.\d+)?s$/)
  .transform((s) => Number(s.slice(0, -1)));
const partsSchema = z
  .array(
    z.object({
      audioTranscription: z.object({
        text: z.string().trim().min(1),
        finished: z.literal(true).optional(),
        words: z
          .array(
            z.object({
              word: z.string().min(1),
              startOffset: offset,
              endOffset: offset,
            }),
          )
          .min(1),
      }),
    }),
  )
  .min(1);

const tokens = z.number().nonnegative().nullable();
const resultSchema = transcription.extend({
  words: z.array(timedText).min(1),
  promptTokenCount: tokens,
  outputTokenCount: tokens,
  totalTokens: tokens,
  estimatedCost: z.number().nonnegative().nullable(),
});

/**
 * Transcribes audio verbatim with Gemini Transcribe. Use a WAV, MP3, M4A,
 * FLAC, AAC or OGG recording. To extract audio from video, you can run
 * `ffmpeg -i interview.mp4 -vn -ac 1 -ar 16000 interview.wav`.
 *
 * Set `AI_KEY` for the Gemini Developer API or `AI_PROJECT` and
 * `AI_LOCATION` for Vertex AI. Gemini Transcribe 1 uses the `us` or `eu`
 * multi-region on Vertex AI. Set `vertex: false` to use the Developer API
 * when a project and location are configured.
 *
 * Local files are sent inline. This function caps files at 256 MiB on Vertex AI
 * and 75 MB on the Developer API to allow for base64 encoding. For recordings
 * longer than 15 minutes, use a Cloud Storage URI on Vertex AI or split
 * the audio. Gemini Transcribe 1 supports up to eight hours, but large
 * synchronous requests can time out.
 *
 * Empty transcripts, incomplete responses and missing word timings throw.
 * Each word has `text`, `start` and `end` in seconds from the start of
 * the recording. Check quotes, names and figures against the audio. Even a
 * complete response can omit speech.
 *
 * Transcripts are cached in `.journalism-cache` by local file content or
 * Cloud Storage URI. Replacing a remote object at the same URI can return an
 * older transcript. Use `cache: false` to bypass reads and writes. A hit
 * preserves the original duration and token counts. Missing counts are null.
 *
 * `durationMs` measures the original model request. On a cache hit,
 * `cacheDurationMs` measures reading and validating the saved transcript.
 * Fresh requests return `null` for `cacheDurationMs`.
 *
 * @example
 * ```ts
 * const result = await transcribeGemini("./interview.mp3", {
 *   model: "gemini-transcribe-1",
 * });
 * console.log(result.text, result.words);
 * ```
 * `durationMs` measures the original model request. On a cache hit,
 * `cacheDurationMs` measures reading and validating the saved transcript.
 * Fresh requests return `null` for `cacheDurationMs`.
 *
 * @example
 * ```ts
 * const result = await transcribeGemini("gs://investigation/interview.wav", {
 *   model: "gemini-transcribe-1",
 *   vertex: true,
 *   location: "us",
 * });
 * console.log(result.text);
 * ```
 * @param recording Local audio file path or Cloud Storage URI (Vertex AI only).
 * @param options Model, authentication and request settings.
 * @returns Transcript, timed words, model, cache status, request duration in
 * milliseconds, token counts and estimated USD cost when available.
 * @category AI
 */
export default async function transcribeGemini(
  recording: string,
  options: {
    /** Defaults to `AI_TRANSCRIPTION_MODEL`. */
    model?: string;
    /** Gemini API key. Defaults to `AI_KEY` for key authentication. */
    apiKey?: string;
    /** Use Vertex AI. An explicit service account implies true. */
    vertex?: boolean;
    /** Vertex service-account JSON path or credentials. Cannot be combined with apiKey or vertex: false. */
    credentials?: { email: string; privateKey: string } | string;
    /** Vertex AI project. Defaults to `AI_PROJECT`. */
    project?: string;
    /** Vertex AI location. Defaults to `AI_LOCATION`. */
    location?: string;
    /** Cache results locally. Defaults to true. */
    cache?: boolean;
    /** Awaited before each uncached request. Throwing prevents dispatch. */
    beforeRequest?: () => Promise<void> | void;
  } = {},
): Promise<{
  text: string;
  words: { text: string; start: number; end: number }[];
  model: string;
  fromCache: boolean;
  /** Milliseconds spent reading and validating this cache hit, or null for a fresh request. */
  cacheDurationMs: number | null;
  durationMs: number;
  promptTokenCount: number | null;
  outputTokenCount: number | null;
  totalTokens: number | null;
  estimatedCost: number | null;
}> {
  const model = transcriptionModel(options.model);
  const backend = getGeminiBackend(model, options);
  const vertex = backend.backend === "vertex";
  const project = vertex ? backend.project : undefined;
  const location = vertex ? backend.location : undefined;
  const apiKey = options.apiKey ?? (project && location ? undefined : process.env.AI_KEY);
  const { beforeRequest, cache } = options;
  if (options.credentials !== undefined && !(project && location)) {
    throw new Error("Vertex AI credentials require a project and location.");
  }
  const remote = recording.startsWith("gs://");
  if (remote && !vertex) throw new Error("Cloud Storage (gs://) recordings require Vertex AI.");
  const mimeType =
    mimeTypes[extname(remote ? new URL(recording).pathname : recording).toLowerCase()];
  if (!mimeType)
    throw new Error(
      "Unsupported Gemini recording. Extract the audio as WAV, MP3, M4A, FLAC, AAC or OGG.",
    );
  const credentials =
    options.credentials === undefined
      ? undefined
      : await readVertexCredentials(options.credentials);
  const audio = remote
    ? recording
    : await readRecording(recording, vertex ? 256 * 1024 * 1024 : 75_000_000);
  const config = {
    audioTranscriptionConfig: { mode: AudioTranscriptionConfigMode.VERBATIM, wordTimestamp: true },
  };
  const identity = { ...backend, account: credentials?.client_email, mimeType, config };

  return requestTranscription(audio, identity, cache, resultSchema, async () => {
    if (!apiKey && !(project && location)) {
      throw new Error(
        vertex
          ? "No Vertex credentials found. Set AI_PROJECT and AI_LOCATION."
          : "No Gemini API key found. Set AI_KEY or pass apiKey.",
      );
    }
    const client = new GoogleGenAI({
      apiKey,
      vertexai: vertex,
      project,
      location,
      apiVersion: vertex ? "v1" : "v1beta",
      ...(credentials && { googleAuthOptions: { credentials } }),
    });
    const part =
      typeof audio === "string"
        ? { fileData: { fileUri: audio, mimeType } }
        : { inlineData: { data: audio.toString("base64"), mimeType } };
    const { result, durationMs } = await dispatchRequest(beforeRequest, () =>
      client.models.generateContent({ model, contents: { role: "user", parts: [part] }, config }),
    );
    const candidate = result.candidates?.[0];
    if (candidate?.finishReason !== "STOP") {
      throw new Error(
        `Incomplete Gemini transcription: ${candidate?.finishReason ?? result.promptFeedback?.blockReason ?? "missing finish reason"}.`,
      );
    }
    const parts = partsSchema.safeParse(candidate.content?.parts);
    if (!parts.success)
      throw new Error(
        "Invalid or incomplete Gemini transcription. Expected speech with word timestamps.",
      );
    const usage = result.usageMetadata;
    const audioTokens = usage?.promptTokensDetails?.find(
      ({ modality }) => modality === "AUDIO",
    )?.tokenCount;
    const outputTokenCount = usage?.candidatesTokenCount ?? null;
    return {
      text: parts.data.map(({ audioTranscription }) => audioTranscription.text).join(" "),
      words: parts.data.flatMap(({ audioTranscription }) =>
        audioTranscription.words.map(({ word, startOffset, endOffset }) => ({
          text: word,
          start: startOffset,
          end: endOffset,
        })),
      ),
      model,
      durationMs,
      fromCache: false,
      promptTokenCount: usage?.promptTokenCount ?? null,
      outputTokenCount,
      estimatedCost:
        model === "gemini-transcribe-1" && audioTokens !== undefined && outputTokenCount !== null
          ? estimateGeminiCost(model, audioTokens, outputTokenCount, 0, true)
          : null,
      totalTokens: usage?.totalTokenCount ?? null,
    };
  });
}
