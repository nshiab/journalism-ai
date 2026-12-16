[**Journalism AI v3.0.11**](../index.md)

***

[Journalism AI](../globals.md) / getGeminiEmbedding

# Function: getGeminiEmbedding()

> **getGeminiEmbedding**(`input`, `options?`): `Promise`\<\{ `durationMs`: `number` \| `null`; `embedding`: `number`[]; `estimatedCost`: `number` \| `null`; `fromCache`: `boolean`; `model`: `string`; `promptTokenCount`: `number` \| `null`; `totalTokens`: `number` \| `null`; \}\>

Defined in: [getGeminiEmbedding.ts:66](https://github.com/nshiab/journalism-ai/blob/v3.0.11/src/ai/getGeminiEmbedding.ts#L66)

Gets one embedding for text or a file with the Gemini Developer API or
Google Cloud Agent Platform (Vertex AI).

Set `AI_KEY` for the Developer API or `AI_PROJECT` and
`AI_LOCATION` for Vertex AI. A configured project and location select Vertex AI
by default. Pass `vertex: false` to select the Developer API, or `vertex: true`
with an explicit API key for Vertex Express Mode.

Set `file.type` explicitly. Local text is read as UTF-8. Use a
matching extension for images, audio and videos. Supported formats depend on
the model. Vertex AI reads accessible `gs://` objects directly. The Developer
API first [registers the object](https://aistudio.google.com/docs/file-input-methods#registration)
with the Files API using Application Default Credentials. Use an API key
from the same project and grant its Gemini API service agent Storage Object
Viewer access to the bucket.

Results are saved in `.journalism-cache` by default. Local files
are keyed by content, type and video settings. Remote files are cached by URI.
Replacing an object at the same URI can return an older cached result.
Use `cache: false` to bypass the cache.

Cost estimates use standard online USD rates by model and input
modality. Missing measurements and unsupported estimates are `null`.
A cache hit preserves the original timing, token counts and estimate.

## Parameters

### input

`string`

Text, or a local path or Cloud Storage URI when `file` is set.

### options?

Model, authentication, file and request settings.

#### apiKey?

`string`

Developer API or Vertex Express Mode key. Defaults to `AI_KEY` for API key authentication.

#### beforeRequest?

() => `void` \| `Promise`\<`void`\>

Awaited before each uncached request, including file registration. Throwing prevents dispatch.

#### cache?

`boolean`

Cache results locally. Defaults to true.

#### credentials?

`string` \| \{ `email`: `string`; `privateKey`: `string`; \}

Vertex AI service-account JSON path or credentials. Cannot be combined with apiKey or vertex: false.

#### file?

\{ `type`: `"image"` \| `"audio"` \| `"pdf"` \| `"text"`; `videoMetadata?`: `undefined`; \} \| \{ `type`: `"video"`; `videoMetadata?`: \{ `endOffset?`: `string`; `fps?`: `number`; `startOffset?`: `string`; \}; \}

Read a file of this type.

#### location?

`string`

Vertex AI location. Defaults to `AI_LOCATION`.

#### model?

`string`

Defaults to `AI_EMBEDDINGS_MODEL`.

#### project?

`string`

Vertex AI project. Defaults to `AI_PROJECT`.

#### verbose?

`boolean`

Log input and timing information.

#### vertex?

`boolean`

Use Vertex AI. An explicit service account implies true.

## Returns

`Promise`\<\{ `durationMs`: `number` \| `null`; `embedding`: `number`[]; `estimatedCost`: `number` \| `null`; `fromCache`: `boolean`; `model`: `string`; `promptTokenCount`: `number` \| `null`; `totalTokens`: `number` \| `null`; \}\>

The vector, model, cache status, timing, token counts and estimated USD cost.

## Examples

```ts
const result = await getGeminiEmbedding("Local reporting matters.", {
  model: "gemini-embedding-2",
});
console.log(result.embedding, result.estimatedCost);
```

```ts
const report = await getGeminiEmbedding("gs://investigation/report.pdf", {
  vertex: true,
  model: "gemini-embedding-2",
  file: { type: "pdf" },
});
console.log(report.embedding, report.fromCache);
```

```ts
const clip = await getGeminiEmbedding("./interview.mp4", {
  model: "gemini-embedding-2",
  file: {
    type: "video",
    videoMetadata: { startOffset: "5s", endOffset: "10s", fps: 1 },
  },
});
console.log(clip.embedding);
```
