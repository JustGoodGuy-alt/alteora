import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

// Storefront: GET /apps/alteora/event?t=click|cart&q=...&h=handle&v=price
// Records what shoppers do after a search, so merchants see clicks and carts it brings.
// Only the search text, the product handle and the price are stored: nothing about the shopper.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  const shop = session?.shop || "";
  const kind = url.searchParams.get("t");
  const query = (url.searchParams.get("q") || "").trim().toLowerCase().slice(0, 120);
  const handle = (url.searchParams.get("h") || "").slice(0, 255);
  const value = Math.max(0, Math.min(1_000_000, Number(url.searchParams.get("v")) || 0));

  if (shop && (kind === "click" || kind === "cart") && query && handle) {
    await prisma.searchEvent
      .create({ data: { shop, kind, query, handle, value } })
      .catch((err) => console.error("[alteora] event log failed", err));
  }
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
};
