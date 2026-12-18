import { extname } from "node:path";

const mimeTypes: Record<string, string | undefined> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".svg": "image/svg+xml",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".mpeg": "video/mpeg",
  ".mpg": "video/mpeg",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".avi": "video/x-msvideo",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".pdf": "application/pdf",
};

export default function getFileMimeType(path: string, type?: string) {
  if (type === "text") return "text/plain";
  if (type === "pdf") return "application/pdf";
  const filename = URL.parse(path)?.pathname ?? path;
  return mimeTypes[extname(filename).toLowerCase()] ?? "application/octet-stream";
}
