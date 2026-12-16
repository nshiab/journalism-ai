[**Journalism AI v3.0.11**](../index.md)

***

[Journalism AI](../globals.md) / getEmbeddingIdentity

# Function: getEmbeddingIdentity()

> **getEmbeddingIdentity**(`options?`, `environment?`): \{ `backend`: `"gemini-api"`; `model`: `string`; `provider`: `"gemini"`; `schemaVersion`: `2`; \} \| \{ `backend`: `"vertex"`; `location?`: `string`; `model`: `string`; `project?`: `string`; `provider`: `"gemini"`; `schemaVersion`: `2`; \} \| \{ `backend`: `"ollama"`; `contextWindow?`: `number`; `endpoint`: `string`; `model`: `string`; `provider`: `"ollama"`; `schemaVersion`: `2`; \}

Defined in: [getEmbeddingIdentity.ts:51](https://github.com/nshiab/journalism-ai/blob/v3.0.11/src/ai/getEmbeddingIdentity.ts#L51)

Returns the canonical, non-secret identity for an embedding request.
Downstream persisted data can compare this value to decide whether vectors
are compatible with the current request.

## Parameters

### options?

Use the same settings as [getGeminiEmbedding](getGeminiEmbedding.md) or [getOllamaEmbedding](getOllamaEmbedding.md), plus the provider.

#### apiKey?

`string`

#### beforeRequest?

() => `void` \| `Promise`\<`void`\>

#### cache?

`boolean`

#### contextWindow?

`number`

#### credentials?

`string` \| \{ `email`: `string`; `privateKey`: `string`; \}

#### file?

\{ `type`: `"image"` \| `"audio"` \| `"pdf"` \| `"text"`; `videoMetadata?`: `undefined`; \} \| \{ `type`: `"video"`; `videoMetadata?`: \{ `endOffset?`: `string`; `fps?`: `number`; `startOffset?`: `string`; \}; \}

File settings are accepted without reading the file.

#### location?

`string`

#### model?

`string`

Defaults to `AI_EMBEDDINGS_MODEL`.

#### ollama?

\{ `embeddingEndpoint?`: `string`; `embed`(`request`): `Promise`\<\{ `embeddings`: `number`[][]; `prompt_eval_count?`: `number`; `total_duration?`: `number`; \}\>; \}

#### ollama.embeddingEndpoint?

`string`

#### ollama.embed

(`request`) => `Promise`\<\{ `embeddings`: `number`[][]; `prompt_eval_count?`: `number`; `total_duration?`: `number`; \}\>

#### project?

`string`

#### provider?

`"gemini"` \| `"ollama"`

Defaults to AI_EMBEDDINGS_PROVIDER, then OLLAMA, then Gemini.

#### verbose?

`boolean`

#### vertex?

`boolean`

### environment?

`Record`\<`string`, `string` \| `undefined`\> = `process.env`

Environment used to resolve omitted values.

## Returns

\{ `backend`: `"gemini-api"`; `model`: `string`; `provider`: `"gemini"`; `schemaVersion`: `2`; \} \| \{ `backend`: `"vertex"`; `location?`: `string`; `model`: `string`; `project?`: `string`; `provider`: `"gemini"`; `schemaVersion`: `2`; \} \| \{ `backend`: `"ollama"`; `contextWindow?`: `number`; `endpoint`: `string`; `model`: `string`; `provider`: `"ollama"`; `schemaVersion`: `2`; \}

The canonical identity used by embedding caches.

## Example

```ts
const identity = getEmbeddingIdentity({
  provider: "ollama",
  model: "nomic-embed-text",
  contextWindow: 8192,
});
```
