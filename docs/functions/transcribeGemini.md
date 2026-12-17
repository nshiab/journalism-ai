[**Journalism AI v4.0.1**](../index.md)

***

[Journalism AI](../globals.md) / transcribeGemini

# Function: transcribeGemini()

> **transcribeGemini**(`recording`, `options?`): `Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number`; `estimatedCost`: `number` \| `null`; `fromCache`: `boolean`; `model`: `string`; `outputTokenCount`: `number` \| `null`; `promptTokenCount`: `number` \| `null`; `text`: `string`; `totalTokens`: `number` \| `null`; `words`: `object`[]; \}\>

Defined in: [transcribeGemini.ts:122](https://github.com/nshiab/journalism-ai/blob/v4.0.1/src/ai/transcribeGemini.ts#L122)

Transcribes a WAV, MP3, M4A, FLAC, AAC or OGG recording with Gemini.
Set `AI_TRANSCRIPTION_MODEL` or pass `model` to select a model that supports
verbatim transcription with word timestamps.

Set `AI_KEY` for the Gemini Developer API or `AI_PROJECT` and `AI_LOCATION`
for Vertex AI. Set `vertex: false` to use the Developer API when a project
and location are configured.

This function sends local files inline and limits them to 256 MiB on
Vertex AI and 75 MB on the Developer API.

Empty transcripts, incomplete responses and missing word timings throw.
Each word has `text`, `start` and `end` in seconds from the start of
the recording. Check quotes, names and figures against the audio. Even a
complete response can omit speech.

Set `diarization: true` to request speaker labels such as `"spk:0"`.
Each word includes the segment's label as `speaker` if Gemini supplies it.
If Gemini omits the label, the word has no `speaker` field.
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

## Parameters

### recording

`string`

Local audio file path or Cloud Storage URI (Vertex AI only).

### options?

#### apiKey?

`string`

Gemini API key. Defaults to `AI_KEY` for key authentication.

#### beforeRequest?

() => `void` \| `Promise`\<`void`\>

Runs before each uncached request. The function waits for this callback and cancels the request if it throws.

#### cache?

`boolean`

Cache transcripts locally. Defaults to `true`.

#### credentials?

`string` \| \{ `email`: `string`; `privateKey`: `string`; \}

Path to a service account JSON file or an object with `email` and `privateKey`. Cannot be combined with `apiKey` or `vertex: false`.

#### diarization?

`boolean`

Request speaker labels for the timed words. Defaults to `false`.

#### location?

`string`

Vertex AI location. Defaults to `AI_LOCATION`.

#### model?

`string`

Transcription model. Defaults to `AI_TRANSCRIPTION_MODEL`.

#### project?

`string`

Vertex AI project. Defaults to `AI_PROJECT`.

#### vertex?

`boolean`

Use Vertex AI. Providing service account credentials enables Vertex AI.

## Returns

`Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number`; `estimatedCost`: `number` \| `null`; `fromCache`: `boolean`; `model`: `string`; `outputTokenCount`: `number` \| `null`; `promptTokenCount`: `number` \| `null`; `text`: `string`; `totalTokens`: `number` \| `null`; `words`: `object`[]; \}\>

Transcript, timed words with optional speaker labels, model, cache status,
request duration in milliseconds, token counts and estimated USD cost when available.

## Examples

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
