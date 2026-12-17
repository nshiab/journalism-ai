import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { z } from "zod";
import { executeAIRequest, initCache } from "./cache.ts";

export function transcriptionModel(model = process.env.AI_TRANSCRIPTION_MODEL) {
  if (!model) {
    throw new Error(
      "Model not specified. Use the AI_TRANSCRIPTION_MODEL environment variable or pass it as an option.",
    );
  }
  return model;
}

export async function readRecording(path: string, maxBytes: number) {
  const { size } = await stat(path);
  if (!size) throw new Error("The recording is empty.");
  if (size > maxBytes) {
    throw new Error("Recording too large for direct upload. Split it into smaller files.");
  }
  return readFile(path);
}

export const timedText = z
  .object({ text: z.string(), start: z.number().nonnegative(), end: z.number().nonnegative() })
  .refine(({ start, end }) => end >= start);

export const transcription = z.object({
  text: z.string().trim().min(1),
  model: z.string(),
  fromCache: z.boolean(),
  durationMs: z.number().nonnegative(),
});

export function requestTranscription<T extends z.infer<typeof transcription>>(
  recording: Buffer | string,
  identity: { model: string; backend: string; [key: string]: unknown },
  cache: boolean | undefined,
  schema: z.ZodType<T>,
  send: () => Promise<T>,
) {
  const cacheFile =
    cache === false
      ? undefined
      : initCache(
          {
            identity,
            uri: typeof recording === "string" ? recording : undefined,
            digest:
              typeof recording === "string"
                ? undefined
                : createHash("sha256").update(recording).digest("hex"),
          },
          "transcribe",
        ).cacheFile;
  return executeAIRequest<T>({
    cacheFile,
    decode(value) {
      const result = schema.safeParse(value);
      if (!result.success || result.data.model !== identity.model) {
        throw new Error("Invalid cached transcription.");
      }
      return result.data;
    },
    send: async () => {
      const result = schema.safeParse(await send());
      if (!result.success) throw new Error("Invalid or incomplete transcription.");
      return result.data;
    },
  });
}
