// Turns text into vectors with any OpenAI-compatible embeddings API.
// Configure with environment variables:
//   AI_API_KEY      (required for AI search; without it the app falls back to keyword search)
//   AI_BASE_URL     (default https://api.openai.com/v1)
//   AI_EMBED_MODEL  (default text-embedding-3-small)
//   AI_EMBED_DIMS   (default 512 — smaller vectors, cheaper storage, still accurate)

const BASE_URL = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
const MODEL = process.env.AI_EMBED_MODEL || "text-embedding-3-small";
const DIMS = Number(process.env.AI_EMBED_DIMS || 512);
const BATCH_SIZE = 96;

export function aiEnabled(): boolean {
  return Boolean(process.env.AI_API_KEY);
}

type EmbeddingResponse = { data: { index: number; embedding: number[] }[] };

async function callApi(inputs: string[], attempt = 0): Promise<number[][]> {
  const res = await fetch(`${BASE_URL}/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.AI_API_KEY}`,
    },
    body: JSON.stringify({ model: MODEL, input: inputs, dimensions: DIMS }),
  });

  if (res.status === 429 || res.status >= 500) {
    if (attempt < 4) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      return callApi(inputs, attempt + 1);
    }
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Embeddings API error ${res.status}: ${text.slice(0, 300)}`);
  }

  const json = (await res.json()) as EmbeddingResponse;
  return json.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

export async function embedMany(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE).map((t) => t.slice(0, 6000) || " ");
    out.push(...(await callApi(batch)));
  }
  return out;
}

// Small cache so repeated searches ("dress", "shoes") don't call the API every time.
const queryCache = new Map<string, number[]>();
const QUERY_CACHE_MAX = 5000;

export async function embedQuery(query: string): Promise<number[] | null> {
  if (!aiEnabled()) return null;
  const key = query.trim().toLowerCase();
  const cached = queryCache.get(key);
  if (cached) return cached;
  try {
    const [vec] = await callApi([key]);
    if (queryCache.size >= QUERY_CACHE_MAX) {
      const first = queryCache.keys().next().value;
      if (first !== undefined) queryCache.delete(first);
    }
    queryCache.set(key, vec);
    return vec;
  } catch (err) {
    console.error("[alteora] query embedding failed, using keyword search only", err);
    return null;
  }
}
