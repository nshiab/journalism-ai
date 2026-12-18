import getFileMimeType from "./getFileMimeType.ts";
import { readFile } from "node:fs/promises";
import { z } from "zod";

const fileOptions = z.discriminatedUnion("type", [
  z.strictObject({ type: z.enum(["text", "image", "audio", "pdf"]) }),
  z.strictObject({
    type: z.literal("video"),
    videoMetadata: z
      .strictObject({
        startOffset: z.string().optional(),
        endOffset: z.string().optional(),
        fps: z.number().optional(),
      })
      .optional(),
  }),
]);

export default async function readEmbeddingFile(
  path: string,
  file: z.input<typeof fileOptions>,
  backend: "gemini-api" | "vertex" | "ollama",
) {
  const result = fileOptions.safeParse(file);
  if (!result.success) {
    throw new Error(`Invalid embedding file options: ${result.error.message}`);
  }
  const { type } = result.data;
  const videoMetadata = type === "video" ? result.data.videoMetadata : undefined;
  const remote = path.startsWith("gs://");
  if (backend === "ollama") {
    if (remote) throw new Error("Ollama embeddings require a local file.");
    if (videoMetadata) throw new Error("videoMetadata is a Gemini embedding option.");
    return { bytes: await readFile(path), type };
  }
  const mimeType = getFileMimeType(path, type);
  if (remote) return { uri: path, type, mimeType, videoMetadata };
  return {
    bytes: await readFile(path),
    type,
    mimeType: type === "text" ? undefined : mimeType,
    videoMetadata,
  };
}
