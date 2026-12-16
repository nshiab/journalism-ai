**Journalism AI v3.0.11**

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

## Migrating embeddings from v3 to v4

Choose the provider by function name. Both functions default to
`AI_EMBEDDINGS_MODEL`. They return an object with the vector in `result.embedding`.

```ts
// v3
import { getEmbedding } from "@nshiab/journalism-ai";

const vector = await getEmbedding("Local reporting matters.", {
  provider: "ollama",
  model: "nomic-embed-text",
});
```

```ts
// v4
import { getGeminiEmbedding, getOllamaEmbedding } from "@nshiab/journalism-ai";

const result = await getOllamaEmbedding("Local reporting matters.", {
  model: "nomic-embed-text",
});
const vector = result.embedding;

const report = await getGeminiEmbedding("gs://investigation/report.pdf", {
  vertex: true,
  model: "gemini-embedding-2",
  file: { type: "pdf" },
});
console.log(report.embedding, report.totalTokens, report.estimatedCost);
```

Use `getGeminiEmbedding()` for both the Developer API and Vertex AI. If
`AI_PROJECT` and `AI_LOCATION` are set, pass `vertex: false` to use `AI_KEY` with
the Developer API. The embedding functions no longer use
`AI_EMBEDDINGS_PROVIDER` or `OLLAMA` to select a provider.

Cache hits preserve the original usage and estimate. Check `fromCache` before
adding costs across calls. Older vector-only entries have `null` measurements.
Use `getEmbeddingIdentity()` with the same provider and
settings to check whether saved vectors are compatible with a new query.

## Documentation

- [Documentation](https://nshiab.github.io/journalism-ai/)
- [llms.txt — Documentation index for AI agents](https://nshiab.github.io/journalism-ai/llms.txt)
- [llm.md — Complete Markdown reference](https://nshiab.github.io/journalism-ai/llm.md),
  for AI assistants or offline reading
- [npm package](https://www.npmjs.com/package/@nshiab/journalism-ai)

See
[CONTRIBUTING.md](https://github.com/nshiab/journalism-ai/blob/main/CONTRIBUTING.md)
for development commands.
