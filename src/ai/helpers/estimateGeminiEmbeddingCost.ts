/**
 * Standard online USD rates per million input tokens are the same on both backends.
 * @see https://aistudio.google.com/docs/pricing#gemini-embedding-2
 * @see https://cloud.google.com/model-garden/pricing
 */
const embeddingRates = new Map([
  ["gemini-embedding-001", new Map([["TEXT", 0.15]])],
  [
    "gemini-embedding-2",
    new Map([
      ["TEXT", 0.2],
      ["IMAGE", 0.45],
      ["AUDIO", 6.5],
      ["VIDEO", 12],
    ]),
  ],
]);

export default function estimateGeminiEmbeddingCost(
  model: string,
  backend: "vertex" | "gemini-api",
  inputTokens: number | null,
  details: { modality?: string; tokenCount?: number }[] | undefined,
  inputType: "text" | "image" | "audio" | "video" | "pdf",
): number | null {
  const modelId =
    backend === "vertex"
      ? model.replace(
          /^(?:google\/|(?:projects\/[^/]+\/locations\/[^/]+\/)?publishers\/google\/models\/)/,
          "",
        )
      : model.replace(/^models\//, "");
  const rates = embeddingRates.get(modelId);
  if (!rates || inputTokens === null || !Number.isSafeInteger(inputTokens) || inputTokens < 0) {
    return null;
  }

  // PDFs can include image and text tokens, and videos can include audio.
  if (!details?.length) {
    if (inputType === "pdf" || inputType === "video") return null;
    const rate = rates.get(inputType.toUpperCase());
    return rate === undefined ? null : (inputTokens * rate) / 1_000_000;
  }

  let tokens = 0;
  let cost = 0;
  for (const { modality, tokenCount } of details) {
    const rate = rates.get(modality?.toUpperCase() ?? "");
    if (
      rate === undefined ||
      tokenCount === undefined ||
      !Number.isSafeInteger(tokenCount) ||
      tokenCount < 0
    ) {
      return null;
    }
    tokens += tokenCount;
    cost += tokenCount * rate;
  }
  return tokens === inputTokens ? cost / 1_000_000 : null;
}
