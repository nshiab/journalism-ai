[**Journalism AI v4.0.1**](../index.md)

***

[Journalism AI](../globals.md) / transcribeOllama

# Function: transcribeOllama()

> **transcribeOllama**(`recording`, `options?`): `Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number`; `durationSeconds`: `number`; `fromCache`: `boolean`; `model`: `string`; `segments`: `object`[]; `text`: `string`; \}\>

Defined in: [transcribeOllama.ts:62](https://github.com/nshiab/journalism-ai/blob/v4.0.1/src/ai/transcribeOllama.ts#L62)

Transcribes a local WAV recording with Ollama's `/v1/audio/transcriptions`
endpoint. Choose an audio-capable model. Ollama accepts WAV up to 512 MiB,
two hours and 384 kHz. To convert other recordings to WAV, you can run
`ffmpeg -i interview.mp4 -vn -ac 1 -ar 16000 interview.wav`.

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

## Parameters

### recording

`string`

Local WAV file path.

### options?

Model, server and request settings.

#### beforeRequest?

() => `void` \| `Promise`\<`void`\>

Awaited before each uncached request. Throwing prevents dispatch.

#### cache?

`boolean`

Cache results locally. Defaults to true.

#### model?

`string`

Defaults to `AI_TRANSCRIPTION_MODEL`.

#### ollama?

\{ `headers?`: `HeadersInit`; `host`: `string`; \}

Custom Ollama server settings. Defaults to the local server.

#### ollama.headers?

`HeadersInit`

Additional headers for this server.

#### ollama.host

`string`

Base URL without `/v1`, for example `http://localhost:11434`.

#### verbose?

`boolean`

Log the returned object, including the transcript and timings. Defaults to false.

## Returns

`Promise`\<\{ `cacheDurationMs`: `number` \| `null`; `durationMs`: `number`; `durationSeconds`: `number`; `fromCache`: `boolean`; `model`: `string`; `segments`: `object`[]; `text`: `string`; \}\>

The transcript, timed segments, recording length in seconds,
model, cache status and request duration in milliseconds.

## Example

```ts
await transcribeOllama("./interview.wav", {
  model: "gemma4:12b-mlx",
  verbose: true,
});
```
