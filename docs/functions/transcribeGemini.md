[**Journalism AI v4.0.1**](../index.md)

***

[Journalism AI](../globals.md) / transcribeGemini

# Function: transcribeGemini()

> **transcribeGemini**(`recording`, `options?`): `Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number`; `estimatedCost`: `number` \| `null`; `fromCache`: `boolean`; `model`: `string`; `outputTokenCount`: `number` \| `null`; `promptTokenCount`: `number` \| `null`; `text`: `string`; `totalTokens`: `number` \| `null`; `words`: `object`[]; \}\>

Defined in: [transcribeGemini.ts:114](https://github.com/nshiab/journalism-ai/blob/v4.0.1/src/ai/transcribeGemini.ts#L114)

Transcribes audio verbatim with Gemini Transcribe. Use a WAV, MP3, M4A,
FLAC, AAC or OGG recording. To extract audio from video, you can run
`ffmpeg -i interview.mp4 -vn -ac 1 -ar 16000 interview.wav`.

Set `AI_KEY` for the Gemini Developer API or `AI_PROJECT` and
`AI_LOCATION` for Vertex AI. Gemini Transcribe 1 uses the `us` or `eu`
multi-region on Vertex AI. Set `vertex: false` to use the Developer API
when a project and location are configured.

Local files are sent inline. This function caps files at 256 MiB on Vertex AI
and 75 MB on the Developer API to allow for base64 encoding. For recordings
longer than 15 minutes, use a Cloud Storage URI on Vertex AI or split
the audio. Gemini Transcribe 1 supports up to eight hours, but large
synchronous requests can time out.

Empty transcripts, incomplete responses and missing word timings throw.
Each word has `text`, `start` and `end` in seconds from the start of
the recording. Check quotes, names and figures against the audio. Even a
complete response can omit speech.

Transcripts are cached in `.journalism-cache` by local file content or
Cloud Storage URI. Replacing a remote object at the same URI can return an
older transcript. Use `cache: false` to bypass reads and writes. A hit
preserves the original duration and token counts. Missing counts are null.

`durationMs` measures the original model request. On a cache hit,
`cacheDurationMs` measures reading and validating the saved transcript.
Fresh requests return `null` for `cacheDurationMs`.

## Parameters

### recording

`string`

Local audio file path or Cloud Storage URI (Vertex AI only).

### options?

Model, authentication and request settings.

#### apiKey?

`string`

Gemini API key. Defaults to `AI_KEY` for key authentication.

#### beforeRequest?

() => `void` \| `Promise`\<`void`\>

Awaited before each uncached request. Throwing prevents dispatch.

#### cache?

`boolean`

Cache results locally. Defaults to true.

#### credentials?

`string` \| \{ `email`: `string`; `privateKey`: `string`; \}

Vertex service-account JSON path or credentials. Cannot be combined with apiKey or vertex: false.

#### location?

`string`

Vertex AI location. Defaults to `AI_LOCATION`.

#### model?

`string`

Defaults to `AI_TRANSCRIPTION_MODEL`.

#### project?

`string`

Vertex AI project. Defaults to `AI_PROJECT`.

#### vertex?

`boolean`

Use Vertex AI. An explicit service account implies true.

## Returns

`Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number`; `estimatedCost`: `number` \| `null`; `fromCache`: `boolean`; `model`: `string`; `outputTokenCount`: `number` \| `null`; `promptTokenCount`: `number` \| `null`; `text`: `string`; `totalTokens`: `number` \| `null`; `words`: `object`[]; \}\>

Transcript, timed words, model, cache status, request duration in
milliseconds, token counts and estimated USD cost when available.

## Examples

```ts
const result = await transcribeGemini("./interview.mp3", {
  model: "gemini-transcribe-1",
});
console.log(result.text, result.words);
```
`durationMs` measures the original model request. On a cache hit,
`cacheDurationMs` measures reading and validating the saved transcript.
Fresh requests return `null` for `cacheDurationMs`.

```ts
const result = await transcribeGemini("gs://investigation/interview.wav", {
  model: "gemini-transcribe-1",
  vertex: true,
  location: "us",
});
console.log(result.text);
```
