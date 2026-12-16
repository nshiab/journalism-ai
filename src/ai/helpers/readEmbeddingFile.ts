import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { z } from "zod";

const fileOptions = z.discriminatedUnion("type", [
  z.strictObject({ type: z.enum(["text", "image", "audio", "pdf"]) }),
  z.strictObject({
    type: z.literal("video"),
    videoMetadata: z
      .strictObject({
        startOffset: z.string().optional(),
        endOffset: z.string().optional(),
        fps: z.number().positive().optional(),
      })
      .optional(),
  }),
]);

const mimeTypes: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".avif": "image/avif",
  ".mp3": "audio/mp3",
  ".wav": "audio/wav",
  ".mpeg": "video/mpeg",
  ".mpg": "video/mpeg",
  ".mp4": "video/mp4",
};

function googleMimeType(path: string, type: "image" | "audio" | "video" | "pdf") {
  if (type === "pdf") return "application/pdf";
  const mimeType = mimeTypes[extname(path).toLowerCase()];
  if (!mimeType?.startsWith(type + "/")) {
    throw new Error(`Unsupported Gemini ${type} file extension: ${extname(path) || "(none)"}.`);
  }
  return mimeType;
}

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
  if (backend === "ollama" && (type === "pdf" || type === "video")) {
    throw new Error(`Ollama does not support ${type} files for embeddings.`);
  }
  const videoMetadata = type === "video" ? result.data.videoMetadata : undefined;
  if (path.startsWith("gs://")) {
    if (backend === "ollama") {
      throw new Error("Ollama embeddings require a local file.");
    }
    if (backend !== "vertex") {
      throw new Error(
        "Cloud Storage (gs://) files require Vertex AI. Set vertex: true or use a local file.",
      );
    }
    const mimeType = type === "text" ? "text/plain" : googleMimeType(new URL(path).pathname, type);
    return { uri: path, type, mimeType, videoMetadata };
  }
  const mimeType = backend !== "ollama" && type !== "text" ? googleMimeType(path, type) : undefined;
  return { bytes: await readFile(path), type, mimeType, videoMetadata };
}
