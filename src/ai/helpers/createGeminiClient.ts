import { GoogleGenAI, type GoogleGenAIOptions } from "@google/genai";

export default function createGeminiClient(
  options: Pick<GoogleGenAIOptions, "apiKey" | "vertexai" | "project" | "location">,
): GoogleGenAI {
  const cloudFlag =
    process.env.GOOGLE_GENAI_USE_ENTERPRISE ?? process.env.GOOGLE_GENAI_USE_VERTEXAI;
  const usesVertexAI = options.vertexai ?? cloudFlag?.toLowerCase() === "true";

  // SDK v3 defaults the Developer API to v1, which omits some existing model aliases.
  const apiVersion = usesVertexAI || process.env.GOOGLE_GENAI_API_VERSION ? undefined : "v1beta";
  return new GoogleGenAI({ ...options, apiVersion });
}
