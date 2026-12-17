/** Select a Gemini deployment without putting credentials into the cache key. */
export default function getGeminiBackend(
  model: string,
  options: {
    vertex?: boolean;
    apiKey?: string;
    project?: string;
    location?: string;
    credentials?: { email: string; privateKey: string } | string;
  },
  environment: Record<string, string | undefined> = process.env,
):
  | { backend: "gemini-api"; model: string }
  | { backend: "vertex"; model: string; project?: string; location?: string } {
  if (
    options.credentials !== undefined &&
    (options.apiKey !== undefined || options.vertex === false)
  ) {
    throw new Error("Vertex AI credentials cannot be combined with apiKey or vertex: false.");
  }
  const project = options.project ?? environment.AI_PROJECT;
  const location = options.location ?? environment.AI_LOCATION;
  const vertex =
    options.vertex ??
    (options.credentials !== undefined || (!options.apiKey && Boolean(project && location)));
  if (!vertex) return { backend: "gemini-api", model };

  // An explicit Express Mode key takes precedence over an ambient deployment.
  if (options.apiKey && !options.project && !options.location) {
    return { backend: "vertex", model };
  }
  return {
    backend: "vertex",
    model,
    ...(project === undefined ? {} : { project }),
    ...(location === undefined ? {} : { location }),
  };
}
