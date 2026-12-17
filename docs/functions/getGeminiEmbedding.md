[**Journalism AI v4.0.3**](../index.md)

***

[Journalism AI](../globals.md) / getGeminiEmbedding

# Function: getGeminiEmbedding()

> **getGeminiEmbedding**(`input`, `options?`): `Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number` \| `null`; `embedding`: `number`[]; `estimatedCost`: `number` \| `null`; `fromCache`: `boolean`; `model`: `string`; `promptTokenCount`: `number` \| `null`; `totalTokens`: `number` \| `null`; \}\>

Defined in: [getGeminiEmbedding.ts:77](https://github.com/nshiab/journalism-ai/blob/v4.0.3/src/ai/getGeminiEmbedding.ts#L77)

Gets one embedding for text or a file with the Gemini Developer API or
Google Cloud Agent Platform (Vertex AI).

Set `AI_KEY` for the Developer API or `AI_PROJECT` and
`AI_LOCATION` for Vertex AI. A configured project and location select Vertex AI
by default. Pass `vertex: false` to select the Developer API, or `vertex: true`
with an explicit API key for Vertex Express Mode.

Set `file.type` explicitly. Local text is read as UTF-8. Use a
matching extension for images, audio and videos. Supported formats depend on
the model. Cloud Storage files (`gs://`) require Vertex AI. Use a local file
with the Gemini Developer API.

Vertex AI requests always disable automatic truncation. Split long documents
or recordings into smaller parts and embed each part separately. If Vertex AI
reports truncation, the function throws without caching the vector. Check
media limits separately.

The Google JavaScript SDK cannot disable automatic truncation in Gemini
Developer API mode. Developer API requests keep their default behavior.

Results are saved in `.journalism-cache` by default. Local files
are keyed by content, type and video settings. Remote files are cached by URI.
Replacing an object at the same URI can return an older cached result.
Use `cache: false` to bypass the cache.

Cost estimates use standard online USD rates by model and input
modality. Missing measurements and unsupported estimates are `null`.
A cache hit preserves the original timing, token counts and estimate.

`durationMs` measures the original model request. On a cache hit,
`cacheDurationMs` measures reading and validating the saved embedding.
Fresh requests return `null` for `cacheDurationMs`.

## Parameters

### input

`string`

Text, a local file path or a Cloud Storage URI (Vertex AI only).

### options?

Model, authentication, file and request settings.

#### apiKey?

`string`

Developer API or Vertex Express Mode key. Defaults to `AI_KEY` for API key authentication.

#### beforeRequest?

() => `void` \| `Promise`\<`void`\>

Awaited before each uncached request. Throwing prevents dispatch.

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

#### scheduleRequest?

(`send`) => `Promise`\<`Response`\>

Schedules each model HTTP attempt after request preparation and authentication.
Call the supplied function to send the request and return its response.
Cache hits bypass the scheduler. The SDK's HTTP timeout includes time waiting to send.

#### vertex?

`boolean`

Use Vertex AI. An explicit service account implies true.

## Returns

`Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number` \| `null`; `embedding`: `number`[]; `estimatedCost`: `number` \| `null`; `fromCache`: `boolean`; `model`: `string`; `promptTokenCount`: `number` \| `null`; `totalTokens`: `number` \| `null`; \}\>

The vector, model, cache status, timing, token counts and estimated USD cost.

## Examples

```ts
const result = await getGeminiEmbedding("Local reporting matters.", {
  model: "gemini-embedding-2",
});
const { embedding, ...details } = result;
console.log({ ...details, dimensions: embedding.length });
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
