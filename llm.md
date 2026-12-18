**Journalism AI v4.0.3**

***

# The Journalism Library (AI functions)

Useful TypeScript functions for AI in journalism projects.
Part of the [journalism library](https://github.com/nshiab/journalism).

The library is maintained by [Nael Shiab](https://naelshiab.com/), computational
journalist and senior data producer for [CBC News](https://www.cbc.ca/news).

> [!TIP]
> To learn how to use this library and more, check out
> [Code Like a Journalist](https://www.code-like-a-journalist.com/), a free and
> open-source data analysis and data visualization course in TypeScript. You
> might also find
> [simple-data-analysis](https://github.com/nshiab/simple-data-analysis) useful.

## Installation

```sh
npm install @nshiab/journalism-ai
```

```ts
import { askGemini } from "@nshiab/journalism-ai";

// Set AI_KEY and AI_MODEL in your environment first.
const result = await askGemini("What is the capital of France?");
console.log(result.response);
```

To start a data project with folders, configuration and documentation for AI
agents, run:

```sh
npx @nshiab/setup-data-project
```

## Documentation

- [Documentation](https://nshiab.github.io/journalism-ai/)
- [llms.txt — Documentation index for AI agents](https://nshiab.github.io/journalism-ai/llms.txt)
- [llm.md — Complete Markdown reference](https://nshiab.github.io/journalism-ai/llm.md),
  for AI assistants or offline reading
- [npm package](https://www.npmjs.com/package/@nshiab/journalism-ai)

See
[CONTRIBUTING.md](https://github.com/nshiab/journalism-ai/blob/main/CONTRIBUTING.md)
for development commands.

## AI

### askGemini()

> **askGemini**\<`ResponseValue`\>(`prompt`, `options?`): `Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number`; `estimatedCost`: `number` \| `null`; `files`: `object`[]; `fromCache`: `boolean`; `model`: `string`; `outputTokenCount`: `number`; `prompt`: `string`; `promptTokenCount`: `number`; `response`: `ResponseValue`; `safetyEnabled`: `boolean`; `systemPrompt`: `string` \| `null`; `thinkingLevel`: `"minimal"` \| `"low"` \| `"medium"` \| `"high"` \| `null`; `thoughts`: `string` \| `null`; `thoughtsTokenCount`: `number`; `tokensPerSecond`: `number` \| `null`; `totalTokens`: `number`; `webSearch`: `boolean`; \}\>

Defined in: [askGemini.ts:197](https://github.com/nshiab/journalism-ai/blob/v4.0.3/src/ai/askGemini.ts#L197)

Interacts with Google's Gemini models to perform a wide range of tasks,
from answering questions to analyzing multimedia content.
Throws if Gemini reports that the response reached the output token limit.

**Authentication**: set `AI_KEY` (API key) or `AI_PROJECT` + `AI_LOCATION`
(Vertex AI) environment variables, or pass credentials directly via options.
The Gemini Developer API defaults to `v1`.

`durationMs` measures the original model request. On a cache hit,
`cacheDurationMs` measures reading and validating the saved response,
excluding `processResponse`. Fresh requests return `null` for `cacheDurationMs`.

**Caching**: `processResponse` runs on fresh and cached answers. Only the
original answer is saved in `.journalism-cache` after processing succeeds.
If the callback throws or rejects, the entry is discarded and the next call
requests a fresh answer.
Explicit Vertex AI service accounts use separate cache entries per account and deployment.
Remote files are cached by URI. Replacing an object at the same URI can return
an older cached result. Use `cache: false` to bypass the cache.

**File handling**: pass files via `files: [{ path, type }]`. Attach local files,
`gs://` Cloud Storage URIs, or publicly accessible HTTP(S) URLs. Use
`type: "video"` for YouTube URLs. For YouTube URLs and other video files,
you can set `videoMetadata` with `startOffset`, `endOffset`, and `fps`.

**Web Search Grounding**: set `webSearch: true` to let the model search the
web in real time (extra API cost).

**Cost estimates**: `estimatedCost` uses regular global USD list rates for
supported models, including for reasoning tokens. Those rates apply to the
estimate during promotions. Cached responses retain their original estimate.
Estimates exclude failed attempts, which may still incur charges.

Thinking defaults to `"low"` when neither thinking option is supplied.
If the call fails with a thinking configuration error, pass a supported
`thinkingLevel` or `thinkingBudget` for your model.

Safety filters are on by default (`true`) but off when using Vertex AI
(`false`); override with `safetyEnabled`.

#### Type Parameters

##### ResponseValue

`ResponseValue` = `unknown`

The type of `result.response`. Inferred from `processResponse` when provided and defaults to `unknown`.

#### Parameters

##### prompt

`string`

The primary text prompt.

##### options?

###### apiKey?

`string`

API key; defaults to `AI_KEY` env var.

###### beforeRequest?

() => `void` \| `Promise`\<`void`\>

Awaited before each uncached model request. Throwing prevents dispatch.

###### cache?

`boolean`

Cache the original model response after successful processing. Defaults to true.

###### credentials?

`string` \| \{ `email`: `string`; `privateKey`: `string`; \}

Selects Vertex AI using a service-account JSON file path or email and private key.
Requires a project and location, either in the options or in the environment.
Cannot be combined with `apiKey` or `vertex: false`.

###### files?

`object`[]

Files to send alongside the prompt, in order. Each entry has a `path` (local path, `gs://` URI, or HTTP(S) URL) and a `type` (`"image"`, `"video"`, `"audio"`, `"pdf"`, or `"text"`). For YouTube URLs and other video files, you can set `videoMetadata` with `startOffset`, `endOffset`, and `fps`. All files are appended as separate content parts after the prompt. Omit `geminiParameters.contents` when using `files`.

###### geminiParameters?

`Partial`\<`GenerateContentParameters`\>

Extra params merged into `generateContent` and included in the cache key. Requests with a custom fetch implementation, headers, an abort signal or callable tools bypass the cache.

###### location?

`string`

GCP location; defaults to `AI_LOCATION` env var.

###### model?

`string`

Model name; defaults to `AI_MODEL` env var.

###### processResponse?

(`response`) => `ResponseValue` \| `Promise`\<`ResponseValue`\>

Transform or validate the model response on every call, including cache hits. A failure discards the entry.

###### project?

`string`

GCP project ID; defaults to `AI_PROJECT` env var.

###### safetyEnabled?

`boolean`

Override safety filter defaults; this library requires `true` with API-key authentication.

###### scheduleRequest?

(`send`) => `Promise`\<`Response`\>

Schedules each model HTTP attempt after request preparation and authentication.
Call the supplied function to send the request and return its response.
Cache hits bypass the scheduler. The SDK's HTTP timeout includes time waiting to send.

###### schemaJson?

`unknown`

Zod JSON schema for structured output.

###### systemPrompt?

`string`

Optional system prompt.

###### temperature?

`number`

Sampling temperature sent to Gemini.

###### thinkingBudget?

`number`

Reasoning token budget for models that accept budgets. Use `0` to disable thinking where supported, `-1` for a dynamic budget, or a positive number for a fixed budget. An explicit `thinkingLevel` takes precedence.

###### thinkingLevel?

`"minimal"` \| `"low"` \| `"medium"` \| `"high"`

Use `"minimal"`, `"low"`, `"medium"`, or `"high"` as supported by the model. Defaults to `"low"` when no budget is supplied. Set a level explicitly to request thought summaries.

###### vertex?

`boolean`

Use Vertex AI authentication.

###### webSearch?

`boolean`

Enable web search grounding (extra cost).

#### Returns

`Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number`; `estimatedCost`: `number` \| `null`; `files`: `object`[]; `fromCache`: `boolean`; `model`: `string`; `outputTokenCount`: `number`; `prompt`: `string`; `promptTokenCount`: `number`; `response`: `ResponseValue`; `safetyEnabled`: `boolean`; `systemPrompt`: `string` \| `null`; `thinkingLevel`: `"minimal"` \| `"low"` \| `"medium"` \| `"high"` \| `null`; `thoughts`: `string` \| `null`; `thoughtsTokenCount`: `number`; `tokensPerSecond`: `number` \| `null`; `totalTokens`: `number`; `webSearch`: `boolean`; \}\>

#### Examples

```ts
const result = await askGemini("What is the capital of France?");
console.log(result.response); // "Paris"
```

```ts
// Pass credentials directly.
const response = await askGemini("What is the capital of France?", {
  apiKey: "your_api_key",
  model: "gemini-3.5-flash",
});

// Vertex AI.
const vertexResponse = await askGemini("What is the capital of France?", {
  vertex: true,
  model: "gemini-3.5-flash",
  project: "your_project_id",
  location: "us-central1",
  credentials: "./vertex-service-account.json",
});
```

```ts
// Web search grounding.
const factCheck = await askGemini(
  `Verify: "Renewable energy now accounts for over 30% of global electricity generation."`,
  { webSearch: true },
);
```

```ts
// Structured JSON output with a Zod schema.
import * as z from "zod";
const schema = z.toJSONSchema(z.array(z.object({ name: z.string(), age: z.number() })));
await askGemini("Give me 10 random people.", { schemaJson: schema });
```

```ts
// Analyse a local image.
const info = await askGemini("Describe this image.", {
  files: [{ path: "./photo.jpg", type: "image" }],
});
```

```ts
// Analyse a file stored in Google Cloud Storage.
const result = await askGemini("Summarize this document.", {
  files: [{ path: "gs://my-bucket/report.pdf", type: "pdf" }],
  vertex: true,
  project: "my-gcp-project",
  location: "us-central1",
});
```

```ts
// Analyze the first five seconds of a public YouTube video.
// At 0.5 fps, Gemini samples one frame every two seconds.
const result = await askGemini("Describe what happens in this clip.", {
  files: [{
    path: "https://www.youtube.com/watch?v=0cBh_LwbkfE",
    type: "video",
    videoMetadata: { startOffset: "0s", endOffset: "5s", fps: 0.5 },
  }],
});
console.log(result.response);
```

```ts
// Access token usage and estimated cost directly from the response.
const result = await askGemini("What is the capital of France?");
console.log(result.response); // "Paris"
console.log(`${result.totalTokens} tokens, $${result.estimatedCost}`);
```

```ts
const result = await askGemini("Summarize these notes.", {
  scheduleRequest: async (send) => {
    await new Promise((resolve) => setTimeout(resolve, 250));
    return send();
  },
});
console.log(result.response);
```

***

### askGeminiPool()

> **askGeminiPool**\<`TResponse`\>(`requests`, `poolSize`, `poolOptions?`): `Promise`\<\{ `errors`: `object`[]; `results`: `object`[]; \}\>

Defined in: [askGeminiPool.ts:147](https://github.com/nshiab/journalism-ai/blob/v4.0.3/src/ai/askGeminiPool.ts#L147)

Processes multiple Gemini requests concurrently using a pool of workers. This function wraps [askGemini](#askgemini) and manages parallel execution, retries, progress logging, and error handling for batch operations.

Each request in the array is processed by a worker from the pool. The pool size controls how many requests run simultaneously. Results and errors are returned separately, sorted by their original index, making it easy to match outputs back to inputs.

With caching enabled, `processResponse` runs on both fresh and cached answers.
The pool caches the original answer only after processing succeeds. If the
callback throws or rejects, the pool discards that answer and requests a
fresh one on retry. Set `options.cache: false` to bypass the cache.
Summing the returned cost estimates excludes failed attempts, even when a retry succeeds.

**Thinking** defaults to `"low"` for each request. To override it, set a
supported `thinkingLevel` or `thinkingBudget` in that request's `options`.
A rejected setting follows the pool's retry policy. If the request ultimately
fails, its error appears in `errors`.

#### Type Parameters

##### TResponse

`TResponse` = `unknown`

#### Parameters

##### requests

`object`[]

An array of request objects to process.

##### poolSize

`number`

The number of concurrent workers processing requests.

##### poolOptions?

Configuration for the pool execution.

###### logProgress?

`boolean`

If `true`, logs progress to the console after each completed or failed request. Defaults to `false`.

###### minRequestDurationMs?

`number`

A minimum duration in milliseconds for each request. If a request completes faster, the worker will wait before picking up the next one. Useful for rate limiting.

###### retry?

`number`

The maximum number of retry attempts for a failed request. Defaults to `0` (no retries).

###### retryCheck?

(`error`) => `boolean` \| `Promise`\<`boolean`\>

A function that receives the error and returns whether the request should be retried. If not provided, all failed requests are retried up to the `retry` limit.

#### Returns

`Promise`\<\{ `errors`: `object`[]; `results`: `object`[]; \}\>

A Promise that resolves to an object with `results` (successful responses with their index and request) and `errors` (failed requests with their index, request, and error), both sorted by original index. Returned requests omit any service-account `credentials`.

#### Examples

```ts
// Basic usage: Process a batch of prompts with a pool of 5 concurrent workers.
const { results, errors } = await askGeminiPool(
  [
    { prompt: "What is the capital of France?" },
    { prompt: "What is the capital of Germany?" },
    { prompt: "What is the capital of Italy?" },
  ],
  5,
);
for (const r of results) {
  console.log(r.result.response);
}
```

```ts
// Use an id to easily identify each request in the results.
const { results, errors } = await askGeminiPool(
  [
    { id: "france", prompt: "What is the capital of France?" },
    { id: "germany", prompt: "What is the capital of Germany?" },
  ],
  2,
);
for (const r of results) {
  console.log(r.request.id, r.result.response);
}
```

```ts
// Enable progress logging and retries.
const { results, errors } = await askGeminiPool(
  [
    { prompt: "Summarize this article.", options: { files: [{ path: "./article1.txt", type: "text" }], schemaJson: schema } },
    { prompt: "Summarize this article.", options: { files: [{ path: "./article2.txt", type: "text" }], schemaJson: schema } },
  ],
  3,
  {
    logProgress: true,
    retry: 2,
  },
);
console.log(`${results.length} succeeded, ${errors.length} failed`);
```

```ts
// Use retryCheck to only retry on specific errors.
const { results, errors } = await askGeminiPool(
  [
    { prompt: "Analyze this image.", options: { files: [{ path: "./photo.jpg", type: "image" }], schemaJson: schema } },
  ],
  1,
  {
    retry: 3,
    retryCheck: (error) => {
      // Only retry on rate limit errors
      return error instanceof Error && error.message.includes("429");
    },
  },
);
```

```ts
// Use schemaJson to enforce structured output with a specific schema.
import * as z from "zod";

const schema = z.toJSONSchema(
  z.object({
    people: z.array(z.object({
      name: z.string(),
      age: z.number(),
      gender: z.enum(["man", "woman"]),
    })),
  }),
);

const { results, errors } = await askGeminiPool(
  [
    { prompt: "Give me 5 characters from Harry Potter.", options: { schemaJson: schema } },
    { prompt: "Give me 5 characters from Lord of the Rings.", options: { schemaJson: schema } },
  ],
  2,
);
// Each result.response will conform to the specified schema
for (const r of results) {
  console.log(r.result.response); // { people: [{ name: "...", age: ..., gender: "..." }, ...] }
}
```

***

### askOllama()

> **askOllama**\<`TResponse`\>(`prompt`, `options?`): `Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `contextWindow`: `number` \| `null`; `durationMs`: `number`; `files`: `object`[]; `fromCache`: `boolean`; `model`: `string`; `outputTokenCount`: `number`; `prompt`: `string`; `promptTokenCount`: `number`; `response`: `TResponse`; `systemPrompt`: `string` \| `null`; `temperature`: `number`; `thinkingLevel`: `boolean` \| `"low"` \| `"medium"` \| `"high"` \| `null`; `thoughts`: `string` \| `null`; `tokensPerSecond`: `number` \| `null`; `totalTokens`: `number`; \}\>

Defined in: [askOllama.ts:122](https://github.com/nshiab/journalism-ai/blob/v4.0.3/src/ai/askOllama.ts#L122)

Interacts with a local Ollama model to perform a wide range of tasks.
Requests no input truncation or context shifting. Throws if Ollama reports
that the response reached the token limit.

Ollama must be running on the machine. Set the `AI_MODEL` environment
variable or pass `model` directly.

Pass a custom `Ollama` instance via the `ollama` option to target a
non-default host.

Pass local files via `files: [{ path, type }]`. Text files become separate
messages. Binary files go through Ollama's `images` field. Format support
depends on the server and model. PDF text is not extracted locally.

`durationMs` measures the original model request. On a cache hit,
`cacheDurationMs` measures reading and validating the saved response,
excluding `processResponse`. Fresh requests return `null` for `cacheDurationMs`.

**Caching**: `processResponse` runs on fresh and cached answers. Only the
original answer is saved in `.journalism-cache` after processing succeeds.
If the callback throws or rejects, the entry is discarded and the next call
requests a fresh answer.
Set `cache: false` to disable caching.

Temperature defaults to 0 for deterministic responses.

#### Type Parameters

##### TResponse

`TResponse` = `unknown`

#### Parameters

##### prompt

`string`

The primary text prompt.

##### options?

###### beforeRequest?

() => `void` \| `Promise`\<`void`\>

Awaited before each uncached model request. Throwing prevents dispatch.

###### cache?

`boolean`

Cache the original model response after successful processing. Defaults to true.

###### contextWindow?

`number`

Override the model's context window size.

###### files?

`object`[]

Local files to send alongside the prompt. Each entry has a `path` and a `type` (`"image"`, `"video"`, `"audio"`, `"pdf"`, or `"text"`). Omit `ollamaParameters.messages` when using `files`.

###### model?

`string`

Model name; defaults to `AI_MODEL` env var.

###### ollama?

`unknown`

Custom `Ollama` instance targeting a specific host.

###### ollamaParameters?

`Partial`\<`ChatRequest`\>

Extra params merged into `client.chat`.

###### processResponse?

(`response`) => `TResponse` \| `Promise`\<`TResponse`\>

Transform or validate the response on every call, including cache hits. A failure discards the entry.

###### schemaJson?

`unknown`

JSON schema for structured output.

###### systemPrompt?

`string`

Optional system prompt.

###### temperature?

`number`

Sampling temperature (default 0).

###### thinkingLevel?

`boolean` \| `"low"` \| `"medium"` \| `"high"`

Enables reasoning. Pass `true` for models that only support on/off, or `"low"`, `"medium"`, or `"high"` for granular control.

#### Returns

`Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `contextWindow`: `number` \| `null`; `durationMs`: `number`; `files`: `object`[]; `fromCache`: `boolean`; `model`: `string`; `outputTokenCount`: `number`; `prompt`: `string`; `promptTokenCount`: `number`; `response`: `TResponse`; `systemPrompt`: `string` \| `null`; `temperature`: `number`; `thinkingLevel`: `boolean` \| `"low"` \| `"medium"` \| `"high"` \| `null`; `thoughts`: `string` \| `null`; `tokensPerSecond`: `number` \| `null`; `totalTokens`: `number`; \}\>

#### Examples

```ts
// Assumes AI_MODEL is set in environment variables.
const result = await askOllama("What is the capital of France?");
console.log(result.response); // "Paris"
```

```ts
// Use a custom Ollama instance.
import { Ollama } from "ollama";
const client = new Ollama({ host: "http://127.0.0.1:11434" });
const result = await askOllama("What is the capital of France?", { ollama: client });
```

```ts
// Analyse a local image.
const result = await askOllama("Describe this image.", {
  files: [{ path: "./photo.jpg", type: "image" }],
});
```

```ts
// Structured JSON output.
import * as z from "zod";
const schema = z.toJSONSchema(z.object({ country: z.string(), capital: z.string() }));
const result = await askOllama(
  "What is the capital of France?",
  { schemaJson: schema },
);
```

```ts
// Enable thinking / reasoning.
const result = await askOllama(
  "What is 17 * 23?",
  { thinkingLevel: "low" },
);
```

```ts
// Access token usage directly from the response.
const result = await askOllama("What is the capital of France?");
console.log(result.response); // "Paris"
console.log(`${result.totalTokens} tokens in ${result.durationMs}ms`);
```

***

### getEmbeddingIdentity()

> **getEmbeddingIdentity**(`options?`, `environment?`): \{ `backend`: `"gemini-api"`; `model`: `string`; `provider`: `"gemini"`; `schemaVersion`: `2`; \} \| \{ `backend`: `"vertex"`; `location?`: `string`; `model`: `string`; `project?`: `string`; `provider`: `"gemini"`; `schemaVersion`: `2`; \} \| \{ `backend`: `"ollama"`; `contextWindow?`: `number`; `endpoint`: `string`; `model`: `string`; `provider`: `"ollama"`; `schemaVersion`: `2`; \}

Defined in: [getEmbeddingIdentity.ts:24](https://github.com/nshiab/journalism-ai/blob/v4.0.3/src/ai/getEmbeddingIdentity.ts#L24)

Returns the canonical, non-secret identity for an embedding request.
Downstream persisted data can compare this value to decide whether vectors
are compatible with the current request.

#### Parameters

##### options?

Use the same settings as [getGeminiEmbedding](#getgeminiembedding) or [getOllamaEmbedding](#getollamaembedding), plus the provider.

###### apiKey?

`string`

###### beforeRequest?

() => `void` \| `Promise`\<`void`\>

###### cache?

`boolean`

###### contextWindow?

`number`

###### credentials?

`string` \| \{ `email`: `string`; `privateKey`: `string`; \}

###### file?

\{ `type`: `"image"` \| `"audio"` \| `"pdf"` \| `"text"`; `videoMetadata?`: `undefined`; \} \| \{ `type`: `"video"`; `videoMetadata?`: \{ `endOffset?`: `string`; `fps?`: `number`; `startOffset?`: `string`; \}; \}

File settings are accepted without reading the file.

###### location?

`string`

###### model?

`string`

Defaults to `AI_EMBEDDINGS_MODEL`.

###### ollama?

\{ `embeddingEndpoint?`: `string`; `embed`(`request`): `Promise`\<\{ `embeddings`: `number`[][]; `prompt_eval_count?`: `number`; `total_duration?`: `number`; \}\>; \}

###### ollama.embeddingEndpoint?

`string`

###### ollama.embed

(`request`) => `Promise`\<\{ `embeddings`: `number`[][]; `prompt_eval_count?`: `number`; `total_duration?`: `number`; \}\>

###### project?

`string`

###### provider?

`"ollama"` \| `"gemini"`

Defaults to AI_EMBEDDINGS_PROVIDER, then OLLAMA, then Gemini.

###### vertex?

`boolean`

##### environment?

`Record`\<`string`, `string` \| `undefined`\> = `process.env`

Environment used to resolve omitted values.

#### Returns

\{ `backend`: `"gemini-api"`; `model`: `string`; `provider`: `"gemini"`; `schemaVersion`: `2`; \} \| \{ `backend`: `"vertex"`; `location?`: `string`; `model`: `string`; `project?`: `string`; `provider`: `"gemini"`; `schemaVersion`: `2`; \} \| \{ `backend`: `"ollama"`; `contextWindow?`: `number`; `endpoint`: `string`; `model`: `string`; `provider`: `"ollama"`; `schemaVersion`: `2`; \}

The canonical identity used by embedding caches.

#### Example

```ts
const identity = getEmbeddingIdentity({
  provider: "ollama",
  model: "nomic-embed-text",
  contextWindow: 8192,
});
```

***

### getGeminiEmbedding()

> **getGeminiEmbedding**(`input`, `options?`): `Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number` \| `null`; `embedding`: `number`[]; `estimatedCost`: `number` \| `null`; `fromCache`: `boolean`; `model`: `string`; `promptTokenCount`: `number` \| `null`; `totalTokens`: `number` \| `null`; \}\>

Defined in: [getGeminiEmbedding.ts:76](https://github.com/nshiab/journalism-ai/blob/v4.0.3/src/ai/getGeminiEmbedding.ts#L76)

Gets one embedding for text or a file with the Gemini Developer API or
Google Cloud Agent Platform (Vertex AI).

Set `AI_KEY` for the Developer API or `AI_PROJECT` and
`AI_LOCATION` for Vertex AI. A configured project and location select Vertex AI
by default. Pass `vertex: false` to select the Developer API, or `vertex: true`
with an explicit API key for Vertex Express Mode.

Set `file.type` explicitly. Local text is read as UTF-8. Image, audio and
video MIME types are inferred from the extension. Gemini determines which
formats and Cloud Storage URIs (`gs://`) it can process.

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

#### Parameters

##### input

`string`

Text, a local file path or a Cloud Storage URI.

##### options?

Model, authentication, file and request settings.

###### apiKey?

`string`

Developer API or Vertex Express Mode key. Defaults to `AI_KEY` for API key authentication.

###### beforeRequest?

() => `void` \| `Promise`\<`void`\>

Awaited before each uncached request. Throwing prevents dispatch.

###### cache?

`boolean`

Cache results locally. Defaults to true.

###### credentials?

`string` \| \{ `email`: `string`; `privateKey`: `string`; \}

Vertex AI service-account JSON path or credentials. Cannot be combined with apiKey or vertex: false.

###### file?

\{ `type`: `"image"` \| `"audio"` \| `"pdf"` \| `"text"`; `videoMetadata?`: `undefined`; \} \| \{ `type`: `"video"`; `videoMetadata?`: \{ `endOffset?`: `string`; `fps?`: `number`; `startOffset?`: `string`; \}; \}

Read a file of this type.

###### location?

`string`

Vertex AI location. Defaults to `AI_LOCATION`.

###### model?

`string`

Defaults to `AI_EMBEDDINGS_MODEL`.

###### project?

`string`

Vertex AI project. Defaults to `AI_PROJECT`.

###### scheduleRequest?

(`send`) => `Promise`\<`Response`\>

Schedules each model HTTP attempt after request preparation and authentication.
Call the supplied function to send the request and return its response.
Cache hits bypass the scheduler. The SDK's HTTP timeout includes time waiting to send.

###### vertex?

`boolean`

Use Vertex AI. An explicit service account implies true.

#### Returns

`Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number` \| `null`; `embedding`: `number`[]; `estimatedCost`: `number` \| `null`; `fromCache`: `boolean`; `model`: `string`; `promptTokenCount`: `number` \| `null`; `totalTokens`: `number` \| `null`; \}\>

The vector, model, cache status, timing, token counts and estimated USD cost.

#### Examples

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

***

### getOllamaEmbedding()

> **getOllamaEmbedding**(`input`, `options?`): `Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number` \| `null`; `embedding`: `number`[]; `fromCache`: `boolean`; `model`: `string`; `promptTokenCount`: `number` \| `null`; `totalTokens`: `number` \| `null`; \}\>

Defined in: [getOllamaEmbedding.ts:47](https://github.com/nshiab/journalism-ai/blob/v4.0.3/src/ai/getOllamaEmbedding.ts#L47)

Gets one embedding for text or a local file using Ollama.

Set `file.type` to read a local file. Text is read as UTF-8. Other files
are sent to Ollama without conversion. Supported formats depend on your
model and Ollama version.

Automatic truncation is always disabled. Ollama rejects inputs that exceed
the context window. Split long documents or recordings into smaller parts
and embed each part separately.

Results are cached by default in `.journalism-cache`. Local files are keyed
by content and type. A hit preserves the original timing and token counts.
Missing measurements are `null`.

`durationMs` measures the original model request. On a cache hit,
`cacheDurationMs` measures reading and validating the saved embedding.
Fresh requests return `null` for `cacheDurationMs`.

#### Parameters

##### input

`string`

Text or a local file path when `file` is set.

##### options?

Model, Ollama client, file and request settings.

###### beforeRequest?

() => `void` \| `Promise`\<`void`\>

Awaited before each uncached request. Throwing prevents dispatch.

###### cache?

`boolean`

Cache results locally. Defaults to true.

###### contextWindow?

`number`

Number of tokens in the context window. Defaults to Ollama's setting.

###### file?

\{ `type`: `"image"` \| `"video"` \| `"audio"` \| `"pdf"` \| `"text"`; `videoMetadata?`: `undefined`; \}

Read a local file of this type.

###### file.type

`"image"` \| `"video"` \| `"audio"` \| `"pdf"` \| `"text"`

###### file.videoMetadata?

`undefined`

###### model?

`string`

Defaults to `AI_EMBEDDINGS_MODEL`.

###### ollama?

\{ `embeddingEndpoint?`: `string`; `embed`(`request`): `Promise`\<\{ `embeddings`: `number`[][]; `prompt_eval_count?`: `number`; `total_duration?`: `number`; \}\>; \}

Custom Ollama client. Defaults to the local Ollama server.

###### ollama.embeddingEndpoint?

`string`

Non-secret endpoint required for custom adapters outside the Ollama SDK.

###### ollama.embed

(`request`) => `Promise`\<\{ `embeddings`: `number`[][]; `prompt_eval_count?`: `number`; `total_duration?`: `number`; \}\>

#### Returns

`Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number` \| `null`; `embedding`: `number`[]; `fromCache`: `boolean`; `model`: `string`; `promptTokenCount`: `number` \| `null`; `totalTokens`: `number` \| `null`; \}\>

The vector, model, cache status, token counts and duration in milliseconds.

#### Examples

```ts
const result = await getOllamaEmbedding("Local reporting matters.", {
  model: "nomic-embed-text",
  contextWindow: 8192,
});
const { embedding, ...details } = result;
console.log({ ...details, dimensions: embedding.length });
```

```ts
const photo = await getOllamaEmbedding("./photo.png", {
  model: "embeddinggemma-2:740m",
  file: { type: "image" },
});
console.log(photo.embedding);
```

***

### transcribeGemini()

> **transcribeGemini**(`recording`, `options?`): `Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number`; `estimatedCost`: `number` \| `null`; `fromCache`: `boolean`; `model`: `string`; `outputTokenCount`: `number` \| `null`; `promptTokenCount`: `number` \| `null`; `text`: `string`; `totalTokens`: `number` \| `null`; `words`: `object`[]; \}\>

Defined in: [transcribeGemini.ts:110](https://github.com/nshiab/journalism-ai/blob/v4.0.3/src/ai/transcribeGemini.ts#L110)

Transcribes a recording with Gemini.
Local files are sent inline.
Set `AI_TRANSCRIPTION_MODEL` or pass `model` to select a model that supports
verbatim transcription with word timestamps.

Set `AI_KEY` for the Gemini Developer API or `AI_PROJECT` and `AI_LOCATION`
for Vertex AI. Set `vertex: false` to use the Developer API when a project
and location are configured.

Empty transcripts, incomplete responses and missing word timings throw.
Each word has `text`, `start` and `end` in seconds from the start of
the recording. Check quotes, names and figures against the audio. Even a
complete response can omit speech.

Set `diarization: true` to request speaker labels such as `"spk:0"`.
Each word includes the segment's label as `speaker` if Gemini supplies it.
Labels distinguish voices within one recording. Diarization works best
for audio under 15 minutes. On longer recordings, Gemini may omit speech
or return inaccurate timestamps without reporting an error.

Transcripts are cached in `.journalism-cache` by local file content or
Cloud Storage URI. Replacing a remote object at the same URI can return an
older transcript. Use `cache: false` to bypass reads and writes. A hit
preserves the original duration and token counts. Missing counts are null.

`durationMs` measures the original model request. On a cache hit,
`cacheDurationMs` measures reading and validating the saved transcript.
Fresh requests return `null` for `cacheDurationMs`.

#### Parameters

##### recording

`string`

Local recording path or Cloud Storage URI (`gs://`).

##### options?

###### apiKey?

`string`

Gemini API key. Defaults to `AI_KEY` for key authentication.

###### beforeRequest?

() => `void` \| `Promise`\<`void`\>

Runs before each uncached request. The function waits for this callback and cancels the request if it throws.

###### cache?

`boolean`

Cache transcripts locally. Defaults to `true`.

###### credentials?

`string` \| \{ `email`: `string`; `privateKey`: `string`; \}

Path to a service account JSON file or an object with `email` and `privateKey`. Cannot be combined with `apiKey` or `vertex: false`.

###### diarization?

`boolean`

Request speaker labels for the timed words. Defaults to `false`.

###### location?

`string`

Vertex AI location. Defaults to `AI_LOCATION`.

###### model?

`string`

Transcription model. Defaults to `AI_TRANSCRIPTION_MODEL`.

###### project?

`string`

Vertex AI project. Defaults to `AI_PROJECT`.

###### vertex?

`boolean`

Use Vertex AI. Providing service account credentials enables Vertex AI.

#### Returns

`Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number`; `estimatedCost`: `number` \| `null`; `fromCache`: `boolean`; `model`: `string`; `outputTokenCount`: `number` \| `null`; `promptTokenCount`: `number` \| `null`; `text`: `string`; `totalTokens`: `number` \| `null`; `words`: `object`[]; \}\>

Transcript, timed words with optional speaker labels, model, cache status,
request duration in milliseconds, token counts and estimated USD cost when available.

#### Examples

```ts
const result = await transcribeGemini("./interview.mp3");
console.log(result.text, result.words);
```

```ts
const result = await transcribeGemini("gs://investigation/interview.wav", {
  vertex: true,
  diarization: true,
});
console.log(result.words);
```

***

### transcribeOllama()

> **transcribeOllama**(`recording`, `options?`): `Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number`; `durationSeconds`: `number`; `fromCache`: `boolean`; `model`: `string`; `segments`: `object`[]; `text`: `string`; \}\>

Defined in: [transcribeOllama.ts:66](https://github.com/nshiab/journalism-ai/blob/v4.0.3/src/ai/transcribeOllama.ts#L66)

Transcribes a local recording with Ollama's `/v1/audio/transcriptions`
endpoint. Choose an audio-capable model.

Pass `ollama: { host, headers }` for a custom server. The Ollama SDK lacks
this endpoint, so the function sends the request directly.

Empty transcripts and reported incomplete results throw.
Each segment has `text`, `start` and `end` in seconds from the start of
the recording. A segment may contain several speakers. Check quotes,
names and figures against the original audio. A model can omit speech even
when the request succeeds.

The transcript is cached in `.journalism-cache` by default. A hit preserves
the original request time. Use `cache: false` to bypass reads and writes.

`durationMs` measures the original model request. On a cache hit,
`cacheDurationMs` measures reading and validating the saved transcript.
Fresh requests return `null` for `cacheDurationMs`.

#### Parameters

##### recording

`string`

Local recording path.

##### options?

###### beforeRequest?

() => `void` \| `Promise`\<`void`\>

Runs before each uncached request. The function waits for this callback and cancels the request if it throws.

###### cache?

`boolean`

Cache transcripts locally. Defaults to `true`.

###### model?

`string`

Transcription model. Defaults to `AI_TRANSCRIPTION_MODEL`.

###### ollama?

\{ `headers?`: `HeadersInit`; `host`: `string`; \}

Custom Ollama server settings. Defaults to the local server.

###### ollama.headers?

`HeadersInit`

Additional headers for this server.

###### ollama.host

`string`

Base URL without `/v1`, for example `http://localhost:11434`.

#### Returns

`Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number`; `durationSeconds`: `number`; `fromCache`: `boolean`; `model`: `string`; `segments`: `object`[]; `text`: `string`; \}\>

The transcript, timed segments, recording length in seconds,
model, cache status and request duration in milliseconds.

#### Example

```ts
const result = await transcribeOllama("./interview.wav", {
  model: "gemma4:12b-mlx",
});
console.log(result.text, result.segments);
```
