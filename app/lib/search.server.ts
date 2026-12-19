// Alteora hybrid search: meaning (AI vectors) + words (keyword matching with typo tolerance),
// plus query understanding (price / stock filters in 5 languages) and merchant rules.
// Products are kept in memory per shop, so a search takes a few milliseconds
// plus one embeddings call for the query (cached).

import type { Product } from "@prisma/client";
import prisma from "../db.server";
import { embedQuery } from "./embeddings.server";

export type SearchHit = {
  id: string;
  handle: string;
  title: string;
  vendor: string;
  productType: string;
  price: number;
  currency: string;
  image: string | null;
  available: boolean;
  url: string;
  score: number;
};

type IndexedProduct = {
  product: Product;
  title: string[];
  meta: string[]; // type, vendor, tags
  options: string[];
  body: string[];
  vector: Float32Array | null;
};

type ShopRule = { synonyms: string; pinned: string[] };
type ShopIndex = { loadedAt: number; items: IndexedProduct[]; byId: Map<string, IndexedProduct>; rules: Map<string, ShopRule> };

const cache = new Map<string, ShopIndex>();
const CACHE_TTL_MS = 10 * 60 * 1000;

// ---------- text helpers ----------

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "for", "with", "of", "to", "in", "on", "by",
  "le", "la", "les", "un", "une", "des", "de", "du", "et", "ou", "pour", "avec", "en", "au", "aux",
  "der", "die", "das", "und", "mit", "für", "el", "los", "las", "y", "con", "para",
]);

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function stem(token: string): string {
  if (token.length > 4 && token.endsWith("ies")) return token.slice(0, -3) + "y";
  if (token.length > 4 && token.endsWith("es")) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith("s")) return token.slice(0, -1);
  return token;
}

export function tokenize(text: string): string[] {
  return normalize(text)
    .split(" ")
    .filter((t) => t && !STOPWORDS.has(t))
    .map(stem);
}

function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

// How well one query word matches a list of product words: 1 exact, 0.8 prefix, 0.6 typo.
function matchWord(q: string, words: string[]): number {
  let best = 0;
  for (const w of words) {
    if (w === q) return 1;
    if (q.length >= 3 && w.startsWith(q)) best = Math.max(best, 0.8);
    else if (q.length >= 4 && withinOneEdit(q, w)) best = Math.max(best, 0.6);
  }
  return best;
}

function keywordScore(queryTokens: string[], item: IndexedProduct): number {
  if (queryTokens.length === 0) return 0;
  let total = 0;
  for (const q of queryTokens) {
    total += Math.max(
      3 * matchWord(q, item.title),
      2 * matchWord(q, item.meta),
      1.5 * matchWord(q, item.options),
      1 * matchWord(q, item.body),
    );
  }
  return total / (3 * queryTokens.length); // 0..1
}

function cosine(a: Float32Array, b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

// ---------- index cache ----------

export function invalidateShop(shop: string) {
  cache.delete(shop);
}

async function getIndex(shop: string): Promise<ShopIndex> {
  const hit = cache.get(shop);
  if (hit && Date.now() - hit.loadedAt < CACHE_TTL_MS) return hit;

  const [products, ruleRows] = await Promise.all([
    prisma.product.findMany({ where: { shop } }),
    prisma.searchRule.findMany({ where: { shop } }),
  ]);
  const items: IndexedProduct[] = products.map((p) => {
    let vector: Float32Array | null = null;
    if (p.embedding) {
      try {
        vector = Float32Array.from(JSON.parse(p.embedding) as number[]);
      } catch {
        vector = null;
      }
    }
    return {
      product: p,
      title: tokenize(p.title),
      meta: tokenize(`${p.productType} ${p.vendor} ${p.tags}`),
      options: tokenize(p.options),
      body: tokenize(p.description).slice(0, 400),
      vector,
    };
  });
  const rules = new Map<string, ShopRule>();
  for (const r of ruleRows) {
    let pinned: string[] = [];
    try {
      pinned = JSON.parse(r.pinned) as string[];
    } catch {
      pinned = [];
    }
    rules.set(r.query, { synonyms: r.synonyms, pinned });
  }
  const index = { loadedAt: Date.now(), items, byId: new Map(items.map((i) => [i.product.id, i])), rules };
  cache.set(shop, index);
  return index;
}

// ---------- query understanding ----------
// Shoppers type things like "red dress under 50€", "sac cuir moins de 80 euros",
// "goedkope sneakers op voorraad". We pull out the price / stock / cheap intent and
// search only on the remaining words.

export type QueryFilters = { min?: number; max?: number; inStock?: boolean; cheap?: boolean };

const N = String.raw`(?:[€$£]\s*)?(\d+(?:[.,]\d{1,2})?)`;
const C = String.raw`\s*(?:euros?|eur|€|dollars?|usd|\$|£|gbp|chf|kr)?`;
const BETWEEN = new RegExp(String.raw`(?:between|entre|zwischen|tussen|tra)\s+${N}${C}\s+(?:and|et|und|en|y|e|-)\s+${N}${C}`, "g");
const RANGE = new RegExp(String.raw`${N}${C}\s*(?:-|to|a|à|bis|tot)\s*${N}${C}(?=\s|$)`, "g");
const MAX = new RegExp(String.raw`(?:under|below|less than|cheaper than|max(?:imum)?|up to|<|moins de|sous|en dessous de|jusqu'?a|unter|bis|weniger als|hochstens|onder|minder dan|tot|maximaal|menos de|hasta|meno di|fino a)\s*${N}${C}`, "g");
const MIN = new RegExp(String.raw`(?:over|above|more than|from|min(?:imum)?|at least|>|plus de|au moins|a partir de|des|uber|ab|mehr als|mindestens|boven|meer dan|vanaf|minstens|mas de|desde|piu di|da)\s*${N}${C}`, "g");
const CHEAP = /\b(?:cheap(?:est)?|affordable|budget|low cost|pas cher(?:e|es|s)?|bon marche|moins cher(?:e|es|s)?|petit prix|billig(?:e|er|ste)?|gunstig(?:e|er)?|preiswert(?:e)?|goedko(?:op|pe|per)|barat[oa]s?|economic[oa]s?)\b/g;
const IN_STOCK = /\b(?:in stock|available|en stock|disponibles?|auf lager|lieferbar|verfugbar|op voorraad|beschikbaar|en existencia|disponibile)\b/g;

function num(s: string): number {
  return Number(s.replace(",", "."));
}

export function parseQuery(raw: string): { text: string; filters: QueryFilters } {
  let q = raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’`]/g, "'");
  const filters: QueryFilters = {};
  q = q.replace(BETWEEN, (_m, a, b) => {
    filters.min = Math.min(num(a), num(b));
    filters.max = Math.max(num(a), num(b));
    return " ";
  });
  q = q.replace(RANGE, (m, a, b) => {
    // Only treat "20-50" as a price range when a currency is written, so "iphone 13-14" stays a search.
    if (!/[€$£]|eur|usd|dollar|gbp|chf/.test(m)) return m;
    filters.min = Math.min(num(a), num(b));
    filters.max = Math.max(num(a), num(b));
    return " ";
  });
  q = q.replace(MAX, (_m, a) => {
    filters.max = num(a);
    return " ";
  });
  q = q.replace(MIN, (m, a) => {
    // "from 30" is a price, but "de 30 cm" is not: require a currency for the short words.
    if (/^(?:from|des|ab|da|desde|vanaf)\b/.test(m) && !/[€$£]|eur|usd|dollar|gbp|chf/.test(m)) return m;
    filters.min = num(a);
    return " ";
  });
  q = q.replace(CHEAP, () => {
    filters.cheap = true;
    return " ";
  });
  q = q.replace(IN_STOCK, () => {
    filters.inStock = true;
    return " ";
  });
  return { text: q.replace(/\s+/g, " ").trim(), filters };
}

function passes(p: Product, f: QueryFilters): boolean {
  if (f.max != null && p.price > f.max) return false;
  if (f.min != null && p.price < f.min) return false;
  if (f.inStock && !p.available) return false;
  return true;
}

export function ruleKey(query: string): string {
  return normalize(query);
}

// ---------- search ----------

export type SearchResponse = {
  results: SearchHit[];
  filters: QueryFilters;
  /** true when nothing matched exactly and we show the closest products instead */
  suggested: boolean;
};

const SEMANTIC_MIN = 0.3; // below this similarity, a product is not shown on meaning alone
const SUGGEST_MIN = 0.18; // looser bar for "closest products" when nothing matched

function toHit(item: IndexedProduct, score: number): SearchHit {
  const p = item.product;
  return {
    id: p.id,
    handle: p.handle,
    title: p.title,
    vendor: p.vendor,
    productType: p.productType,
    price: p.price,
    currency: p.currency,
    image: p.image,
    available: p.available,
    url: `/products/${p.handle}`,
    score: Math.round(score * 1000) / 1000,
  };
}

export async function searchFull(shop: string, rawQuery: string, limit = 8): Promise<SearchResponse> {
  const query = rawQuery.trim().slice(0, 200);
  const empty: SearchResponse = { results: [], filters: {}, suggested: false };
  if (!query) return empty;
  const max = Math.max(1, Math.min(limit, 48));

  const { text, filters } = parseQuery(query);
  const index = await getIndex(shop);
  const rule = index.rules.get(ruleKey(text || query));
  const expanded = rule?.synonyms ? `${text} ${rule.synonyms}` : text;

  // Only filters ("under 50€", "pas cher"): list matching products, cheapest first.
  if (!expanded) {
    const list = index.items
      .filter((i) => passes(i.product, filters))
      .sort((a, b) => Number(b.product.available) - Number(a.product.available) || a.product.price - b.product.price)
      .slice(0, max)
      .map((i) => toHit(i, 1));
    return { results: list, filters, suggested: false };
  }

  const queryVector = await embedQuery(expanded);
  const queryTokens = tokenize(expanded);

  const scored: { item: IndexedProduct; score: number; sem: number; kw: number }[] = [];
  for (const item of index.items) {
    if (!passes(item.product, filters)) continue;
    const kw = keywordScore(queryTokens, item);
    const sem = queryVector && item.vector ? cosine(item.vector, queryVector) : 0;

    let score: number;
    if (queryVector && item.vector) {
      // Rescale similarity (typical range 0.2–0.7) to 0..1 before mixing.
      const semNorm = Math.max(0, Math.min(1, (sem - 0.2) / 0.5));
      score = kw === 0 && sem < SEMANTIC_MIN ? -1 : 0.6 * semNorm + 0.4 * kw;
    } else {
      score = kw === 0 ? -1 : kw;
    }
    if (score >= 0 && !item.product.available) score *= 0.85; // sold-out products go lower, not hidden
    scored.push({ item, score, sem, kw });
  }

  let matches = scored.filter((s) => s.score >= 0).sort((a, b) => b.score - a.score);
  // Drop the long tail of weak matches: far below the best one, they look like noise to shoppers.
  if (matches.length > 1) {
    // Products that share a word with the search stay down to 30% of the best score;
    // products found on meaning alone must reach 50%, or they read as noise.
    const top = matches[0].score;
    matches = matches.filter((m) => m.score >= top * (m.kw > 0 ? 0.3 : 0.5));
  }
  let suggested = false;

  // Weak matches on meaning only (no shared word, low score): say so instead of passing them off as exact.
  if (matches.length > 0 && matches[0].score < 0.25 && matches.every((m) => m.kw === 0)) {
    matches = matches.slice(0, 4);
    suggested = true;
  } else if (matches.length === 0) {
    // Never show an empty page: offer the closest products by meaning.
    matches = scored
      .filter((s) => s.sem >= SUGGEST_MIN)
      .sort((a, b) => b.sem - a.sem)
      .slice(0, 4)
      .map((s) => ({ ...s, score: Math.max(0.01, (s.sem - 0.1) / 0.6) }));
    suggested = matches.length > 0;
  } else if (filters.cheap) {
    // "Cheap" keeps the relevant products and puts the cheapest first.
    const bar = matches[0].score * 0.55;
    matches = matches.filter((m) => m.score >= bar).sort((a, b) => a.item.product.price - b.item.product.price);
  }

  // Products the merchant pinned for this search always come first.
  let hits = matches.map((m) => toHit(m.item, m.score));
  if (rule?.pinned.length) {
    const pinnedHits = rule.pinned
      .map((id) => index.byId.get(id))
      .filter((i): i is IndexedProduct => !!i && passes(i.product, filters))
      .map((i) => toHit(i, 1));
    const pinnedIds = new Set(pinnedHits.map((h) => h.id));
    hits = [...pinnedHits, ...hits.filter((h) => !pinnedIds.has(h.id))];
    if (pinnedHits.length) suggested = false;
  }

  return { results: hits.slice(0, max), filters, suggested };
}

export async function search(shop: string, rawQuery: string, limit = 8): Promise<SearchHit[]> {
  return (await searchFull(shop, rawQuery, limit)).results;
}
