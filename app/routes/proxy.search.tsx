import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { searchFull } from "../lib/search.server";
import { canSearch, logSearch } from "../lib/usage.server";

// Storefront: GET /apps/alteora/search?q=...  → JSON results for the instant dropdown.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  const shop = session?.shop || url.searchParams.get("shop") || "";
  const q = (url.searchParams.get("q") || "").trim();
  const limit = Number(url.searchParams.get("limit") || 6);
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };

  if (!shop || q.length < 2) return new Response(JSON.stringify({ results: [] }), { headers });
  if (!(await canSearch(shop))) {
    return new Response(JSON.stringify({ results: [], limited: true }), { headers });
  }

  const res = await searchFull(shop, q, limit);
  // Count one search per finished query, not per keystroke: the widget sends log=1 on pause/submit.
  if (url.searchParams.get("log") === "1") logSearch(shop, q, res.suggested ? 0 : res.results.length);
  return new Response(JSON.stringify(res), { headers });
};
