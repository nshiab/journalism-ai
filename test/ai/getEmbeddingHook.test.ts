import { cacheHit } from "./helpers/cacheHit.ts";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { getGeminiEmbedding, getOllamaEmbedding } from "../../src/index.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

function setup(backend: "ollama" | "gemini-api" | "vertex") {
  const dispatch = vi.fn();
  const text = crypto.randomUUID();
  const model = "hook-test";
  const ollama = {
    embeddingEndpoint: "http://hook-test.local:11434",
    embed: async () => {
      dispatch();
      return { embeddings: [[1, 2]] };
    },
  };
  vi.stubGlobal("fetch", async () => {
    dispatch();
    return Response.json(
      backend === "vertex"
        ? { predictions: [{ embeddings: { values: [1, 2] } }] }
        : { embeddings: [{ values: [1, 2] }] },
    );
  });
  function embed(beforeRequest?: () => Promise<void> | void, cache = true) {
    const options = { model, beforeRequest, cache };
    return backend === "ollama"
      ? getOllamaEmbedding(text, { ...options, ollama })
      : getGeminiEmbedding(text, { ...options, apiKey: "fake-key", vertex: backend === "vertex" });
  }
  return { embed, dispatch };
}

const backends: ("ollama" | "gemini-api" | "vertex")[] = ["ollama", "gemini-api", "vertex"];
for (const backend of backends) {
  for (const cache of [true, false]) {
    test(`${backend} awaits the request hook with cache=${cache}`, async () => {
      const { embed, dispatch } = setup(backend);
      const entered = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const pending = embed(async () => {
        entered.resolve();
        await release.promise;
      }, cache);
      try {
        await entered.promise;
        expect(dispatch).not.toHaveBeenCalled();
      } finally {
        release.resolve();
      }
      expect((await pending).embedding).toEqual([1, 2]);
      expect(dispatch).toHaveBeenCalledTimes(1);
    });
  }

  test(`${backend} cache hits skip changed hooks`, async () => {
    const { embed, dispatch } = setup(backend);
    const hook = vi.fn();
    const first = await embed(hook);
    const second = await embed(() => {
      throw new Error("cache hit called hook");
    });
    expect(second).toEqual({ ...first, ...cacheHit });
    expect(await embed()).toEqual({ ...second, ...cacheHit });
    expect(hook).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  test(`${backend} hook failure prevents dispatch and caller retry invokes it again`, async () => {
    const { embed, dispatch } = setup(backend);
    const hook = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("pacing failed"))
      .mockResolvedValue(undefined);
    await expect(embed(hook)).rejects.toThrow("pacing failed");
    expect(dispatch).not.toHaveBeenCalled();
    expect((await embed(hook)).fromCache).toBe(false);
    expect((await embed(hook)).fromCache).toBe(true);
    expect(hook).toHaveBeenCalledTimes(2);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
}

for (const vertex of [false, true]) {
  test(`Gemini embeddings schedule HTTP sends and bypass both hooks on cache hits (vertex=${vertex})`, async () => {
    const events: string[] = [];
    vi.stubGlobal("fetch", async () => {
      events.push("fetch");
      return Response.json(
        vertex
          ? { predictions: [{ embeddings: { values: [1, 2] } }] }
          : { embeddings: [{ values: [1, 2] }] },
      );
    });
    const text = crypto.randomUUID();
    const options = {
      apiKey: "fake-key",
      model: "hook-test",
      vertex,
      beforeRequest: () => {
        events.push("before");
      },
      scheduleRequest: (send: () => Promise<Response>) => {
        events.push("schedule");
        return send();
      },
    };

    const first = await getGeminiEmbedding(text, options);
    expect(first.embedding).toEqual([1, 2]);
    expect(await getGeminiEmbedding(text, options)).toEqual({ ...first, ...cacheHit });
    expect(events).toEqual(["before", "schedule", "fetch"]);
  });
}
