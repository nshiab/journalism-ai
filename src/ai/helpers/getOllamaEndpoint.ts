function sanitizeEndpoint(endpoint: string): string {
  const url = new URL(endpoint);
  url.username = "";
  url.password = "";
  url.search = "";
  url.hash = "";
  const pathname = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");
  return `${url.origin}${pathname}`;
}

export default function getOllamaEndpoint(client?: object): string {
  if (!client) return "http://127.0.0.1:11434";

  const config = "config" in client ? client.config : undefined;
  const sdkEndpoint =
    typeof config === "object" && config !== null && "host" in config ? config.host : undefined;
  const endpoint =
    "embeddingEndpoint" in client && typeof client.embeddingEndpoint === "string"
      ? client.embeddingEndpoint
      : sdkEndpoint;
  if (typeof endpoint !== "string" || !endpoint) {
    throw new Error(
      "Custom Ollama embedding clients must provide a non-secret embeddingEndpoint for cache identity.",
    );
  }
  return sanitizeEndpoint(endpoint);
}
