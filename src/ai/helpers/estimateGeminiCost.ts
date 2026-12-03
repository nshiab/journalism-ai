/**
 * Calculates the estimated standard, global Gemini cost in USD.
 * @see https://aistudio.google.com/docs/pricing
 * @see https://cloud.google.com/model-garden/pricing
 */
export default function estimateGeminiCost(
  model: string,
  promptTokenCount: number,
  outputTokenCount: number,
  thoughtsTokenCount: number,
  hasAudio: boolean,
  requestTime = Date.now(),
): number | null {
  const introductoryRates = requestTime < Date.UTC(2027, 0, 1);
  const flashRates = introductoryRates
    ? { input: 0.75, output: 3.75 }
    : { input: 1.5, output: 7.5 };
  const flashLiteRates = { input: 0.3, output: 2.5 };
  const gemini31ProTiers = [
    { threshold: 200_000, input: 2.0, output: 12.0 },
    { threshold: Infinity, input: 4.0, output: 18.0 },
  ];

  const pricing = [
    { model: "gemini-4-carbon", input: 4.0, output: 20.0 },
    { model: "gemini-4-carbon-cyber-permissive", input: 4.0, output: 20.0 },
    { model: "gemini-4-neon", input: 3.0, output: 15.0 },
    { model: "gemini-4-neon-cyber-permissive", input: 3.0, output: 15.0 },
    { model: "gemini-4-hydrogen", input: 1.5, output: 7.5 },
    { model: "gemini-4-argon", input: 4.0, output: 20.0 },
    { model: "gemini-4-argon-cyber-permissive", input: 4.0, output: 20.0 },
    { model: "gemini-3.8-flash-cyber", input: 1.5, output: 7.5 },
    { model: "gemini-3.8-flash", ...flashRates },
    { model: "gemini-3.7-flash", ...flashRates },
    { model: "gemini-3.6-flash", ...flashRates },
    { model: "gemini-3.5-flash", input: 1.5, output: 9.0 },
    { model: "gemini-3.5-flash-lite", ...flashLiteRates },
    { model: "gemini-3.5-transcribe", input: 2.0, output: 12.0 },
    { model: "gemini-3.1-pro", tiers: gemini31ProTiers },
    { model: "gemini-3.1-pro-customtools", tiers: gemini31ProTiers },
    {
      model: "gemini-3.1-flash",
      input: hasAudio ? 1.0 : 0.5,
      output: 3.0,
    },
    {
      model: "gemini-3.1-flash-lite",
      input: hasAudio ? 0.5 : 0.25,
      output: 1.5,
    },
    {
      model: "gemini-3-pro",
      tiers: [
        { threshold: 200_000, input: 2.0, output: 12.0 },
        { threshold: Infinity, input: 4.0, output: 18.0 },
      ],
    },
    { model: "gemini-3-flash", input: hasAudio ? 1.0 : 0.5, output: 3.0 },
    // The Gemini Developer API routes these two 2.5 endpoints to replacement models.
    { model: "gemini-2.5-pro", ...flashRates },
    { model: "gemini-2.5-flash", ...flashLiteRates },
    { model: "gemini-2.5-flash-lite", input: hasAudio ? 0.3 : 0.1, output: 0.4 },
    {
      model: "gemini-robotics-er-2",
      input: introductoryRates ? 1.0 : 2.0,
      output: introductoryRates ? 5.0 : 10.0,
    },
  ];

  const modelPricing = pricing.find((p) => p.model === model.replace("-preview", ""));
  if (!modelPricing) return null;

  let inputRate: number;
  let outputRate: number;
  if ("tiers" in modelPricing && modelPricing.tiers) {
    const tier =
      modelPricing.tiers.find((t) => promptTokenCount <= t.threshold) ??
      modelPricing.tiers[modelPricing.tiers.length - 1];
    inputRate = tier.input;
    outputRate = tier.output;
  } else {
    inputRate = modelPricing.input;
    outputRate = modelPricing.output;
  }

  return (
    (promptTokenCount / 1_000_000) * inputRate +
    ((outputTokenCount + thoughtsTokenCount) / 1_000_000) * outputRate
  );
}
