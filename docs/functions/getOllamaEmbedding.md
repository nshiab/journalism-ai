[**Journalism AI v4.0.1**](../index.md)

***

[Journalism AI](../globals.md) / getOllamaEmbedding

# Function: getOllamaEmbedding()

> **getOllamaEmbedding**(`input`, `options?`): `Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number` \| `null`; `embedding`: `number`[]; `fromCache`: `boolean`; `model`: `string`; `promptTokenCount`: `number` \| `null`; `totalTokens`: `number` \| `null`; \}\>

Defined in: [getOllamaEmbedding.ts:46](https://github.com/nshiab/journalism-ai/blob/v4.0.1/src/ai/getOllamaEmbedding.ts#L46)

Gets one embedding for text or a local file using Ollama.

Set `file.type` to read UTF-8 text, an image or audio. Media is passed to
the model without conversion. Supported formats depend on your model and
Ollama version. PDFs and videos are rejected before sending a request.

Automatic truncation is always disabled. Ollama rejects inputs that exceed
the context window. Split long documents or recordings into smaller parts
and embed each part separately.

Results are cached by default in `.journalism-cache`. Local files are keyed
by content and type. A hit preserves the original timing and token counts.
Missing measurements are `null`.

`durationMs` measures the original model request. On a cache hit,
`cacheDurationMs` measures reading and validating the saved embedding.
Fresh requests return `null` for `cacheDurationMs`.

## Parameters

### input

`string`

Text or a local file path when `file` is set.

### options?

Model, Ollama client, file and request settings.

#### beforeRequest?

() => `void` \| `Promise`\<`void`\>

Awaited before each uncached request. Throwing prevents dispatch.

#### cache?

`boolean`

Cache results locally. Defaults to true.

#### contextWindow?

`number`

Number of tokens in the context window. Defaults to Ollama's setting.

#### file?

\{ `type`: `"image"` \| `"audio"` \| `"text"`; `videoMetadata?`: `undefined`; \}

Read a local file of this type.

#### file.type

`"image"` \| `"audio"` \| `"text"`

#### file.videoMetadata?

`undefined`

#### model?

`string`

Defaults to `AI_EMBEDDINGS_MODEL`.

#### ollama?

\{ `embeddingEndpoint?`: `string`; `embed`(`request`): `Promise`\<\{ `embeddings`: `number`[][]; `prompt_eval_count?`: `number`; `total_duration?`: `number`; \}\>; \}

Custom Ollama client. Defaults to the local Ollama server.

#### ollama.embeddingEndpoint?

`string`

Non-secret endpoint required for custom adapters outside the Ollama SDK.

#### ollama.embed

(`request`) => `Promise`\<\{ `embeddings`: `number`[][]; `prompt_eval_count?`: `number`; `total_duration?`: `number`; \}\>

#### verbose?

`boolean`

Logging is off by default. Set `verbose: true` to log the provider, model,
input type, a short text or filename preview,
vector dimensions, cache status, duration and token counts.
On a hit, `cacheDurationMs` shows the current read time and `originalRequest`
groups the original request's measurements.

## Returns

`Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number` \| `null`; `embedding`: `number`[]; `fromCache`: `boolean`; `model`: `string`; `promptTokenCount`: `number` \| `null`; `totalTokens`: `number` \| `null`; \}\>

The vector, model, cache status, token counts and duration in milliseconds.

## Examples

```ts
await getOllamaEmbedding("Local reporting matters.", {
  verbose: true,
  model: "nomic-embed-text",
  contextWindow: 8192,
});
```

```ts
const photo = await getOllamaEmbedding("./photo.png", {
  model: "embeddinggemma-2:740m",
  file: { type: "image" },
});
console.log(photo.embedding);
```
