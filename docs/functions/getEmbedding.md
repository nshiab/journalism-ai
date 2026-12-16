[**Journalism AI v3.0.11**](../index.md)

***

[Journalism AI](../globals.md) / getEmbedding

# Function: getEmbedding()

> **getEmbedding**(`text`, `options?`): `Promise`\<`number`[]\>

Defined in: [getEmbedding.ts:132](https://github.com/nshiab/journalism-ai/blob/v3.0.11/src/ai/getEmbedding.ts#L132)

Generates one embedding for text or the contents of a local file.

**Files**

Set `file.type` to `"text"`, `"image"`, `"audio"`, `"video"` or `"pdf"`.
Text files are read as UTF-8. Supported formats depend on the provider and model.
For Gemini, use the matching filename extension for images, audio and video.
For video, `file.videoMetadata` accepts `startOffset` and `endOffset` as
durations such as `"5s"`, and `fps` as frames per second.
Ollama accepts text, image and audio inputs. Files are sent without conversion.

**Authentication**:
With no explicit provider, credentials, model information, and provider selection come from environment variables (`AI_KEY`, `AI_PROJECT`, `AI_LOCATION`, `AI_EMBEDDINGS_MODEL`, `AI_EMBEDDINGS_PROVIDER`). Providerless options intentionally contain only fields shared by every provider.
The Gemini Developer API defaults to `v1`.

**Local Models**:
To use a local model with Ollama, pass `provider: "ollama"`, or set `AI_EMBEDDINGS_PROVIDER=ollama` (the legacy `OLLAMA` environment variable is also supported), and ensure Ollama is running. A custom `Ollama` client can be passed in the provider-specific `ollama` option.

**Caching**:
Responses are cached by default in a local `.journalism-cache` directory. The cache key includes a hash of the file contents, the media type and any video settings. Explicit Vertex AI service accounts use separate cache entries per account and deployment. Set `cache` to `false` to disable caching. Remember to add `.journalism-cache` to your `.gitignore` file.

**Options:**
- `provider`: Explicitly selects Gemini/Vertex or Ollama. When omitted, `AI_EMBEDDINGS_PROVIDER` is used, then the legacy `OLLAMA` fallback, then Gemini.
- `model`: The embedding model to use. Defaults to the `AI_EMBEDDINGS_MODEL` environment variable.
- `file`: Provide the type to read the input as a local file.
- `apiKey`: Your Gemini API or Vertex Express Mode API key. Defaults to the `AI_KEY` environment variable.
- `credentials`: For Vertex AI with `provider: "gemini"` and `vertex: true`, pass a service-account JSON file path or an object with `email` and `privateKey`. Requires a project and location and cannot be combined with `apiKey`.
- `vertex`: If `true`, explicitly selects the Vertex AI backend for the Google provider.
- `project`: Your Google Cloud project ID for Vertex AI. Defaults to the `AI_PROJECT` environment variable.
- `location`: The Google Cloud location for your Vertex AI project. Defaults to the `AI_LOCATION` environment variable.
- `cache`: If `true`, enables caching of the embedding response. Defaults to `true`.
- `ollama`: A custom Ollama client. Boolean selection remains supported at runtime for compatibility but is deprecated; use `provider: "ollama"` instead.
- `verbose`: If `true`, logs additional information such as execution time and the truncated input text. Defaults to `false`.
- `contextWindow`: An option to specify the context window size for Ollama models. By default, Ollama sets this depending on the model, which can be lower than the actual maximum context window size of the model.
- `beforeRequest`: Awaited immediately before each uncached provider dispatch, including when caching is disabled. Cache hits skip it. Throwing prevents dispatch and successful caching. Caller retries invoke it again; it is excluded from cache identity.

## Parameters

### text

`string`

Literal text, or a local path when `options.file` is supplied.

### options?

`object` & (\{ `apiKey?`: `undefined`; `contextWindow?`: `undefined`; `credentials?`: `undefined`; `location?`: `undefined`; `ollama?`: `undefined`; `project?`: `undefined`; `provider?`: `undefined`; `vertex?`: `undefined`; \} \| \{ `apiKey?`: `string`; `contextWindow?`: `undefined`; `credentials?`: `undefined`; `location?`: `undefined`; `ollama?`: `undefined`; `project?`: `undefined`; `provider`: `"gemini"`; `vertex?`: `false`; \} \| \{ `apiKey?`: `string`; `contextWindow?`: `undefined`; `credentials?`: `string` \| \{ `email`: `string`; `privateKey`: `string`; \}; `location?`: `string`; `ollama?`: `undefined`; `project?`: `string`; `provider`: `"gemini"`; `vertex`: `true`; \} \| \{ `apiKey?`: `undefined`; `contextWindow?`: `number`; `credentials?`: `undefined`; `location?`: `undefined`; `ollama?`: \{ `embeddingEndpoint?`: `string`; `embed`(`request`): `Promise`\<\{ `embeddings`: `number`[][]; \}\>; \}; `project?`: `undefined`; `provider`: `"ollama"`; `vertex?`: `undefined`; \}) = `{}`

Configuration options for the embedding generation.

## Returns

`Promise`\<`number`[]\>

A promise that resolves to an array of numbers representing the generated embedding.

## Examples

```ts
// Environment-selected usage. Configure AI_EMBEDDINGS_PROVIDER,
// AI_EMBEDDINGS_MODEL, and the matching credentials first.
const embedding = await getEmbedding("The quick brown fox jumps over the lazy dog.");
console.log(embedding); // [0.012, -0.034, ..., 0.056] (example output)
```

```ts
// Embeddings are cached by default.
const cachedEmbedding = await getEmbedding("Artificial intelligence is transforming industries.");
console.log(cachedEmbedding);
```

```ts
// Generate an embedding using a specific model and API key.
const customEmbedding = await getEmbedding("Machine learning is a subset of AI.", {
  provider: "gemini",
  model: "another-embedding-model",
  apiKey: "your_custom_api_key"
});
console.log(customEmbedding);
```

```ts
// Explicit Vertex AI usage with a service-account file.
const vertexEmbedding = await getEmbedding("Local reporting matters.", {
  provider: "gemini",
  vertex: true,
  model: "text-embedding-004",
  project: "your-project",
  location: "northamerica-northeast1",
  credentials: "./vertex-service-account.json",
});
```

```ts
// Explicit Ollama usage.
const ollamaEmbedding = await getEmbedding("Local reporting matters.", {
  provider: "ollama",
  model: "nomic-embed-text",
  contextWindow: 8192,
});
```

```ts
const photo = await getEmbedding("./photo.png", {
  provider: "ollama",
  model: "embeddinggemma-2:740m",
  file: { type: "image" },
});
```

```ts
const clip = await getEmbedding("./interview.mp4", {
  provider: "gemini",
  model: "gemini-embedding-2",
  file: { type: "video", videoMetadata: { startOffset: "5s", endOffset: "10s" } },
});
```

```ts
// Generate an embedding with verbose logging.
const verboseEmbedding = await getEmbedding("The quick brown fox jumps over the lazy dog.", { verbose: true });
console.log(verboseEmbedding);
```

```ts
// Apply pacing only when the response is not cached.
const embedding = await getEmbedding("Local reporting matters.", {
  provider: "ollama",
  model: "nomic-embed-text",
  beforeRequest: async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  },
});
```
