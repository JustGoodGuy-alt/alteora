// Copies the store's products into Alteora's database and computes their AI vectors.
// Full sync runs after install and when the merchant clicks "Re-index".
// Webhooks keep single products up to date in between.

import { createHash } from "node:crypto";
import prisma from "../db.server";
import { unauthenticated } from "../shopify.server";
import { aiEnabled, embedMany } from "./embeddings.server";
import { invalidateShop } from "./search.server";
import { getPlan } from "./plans";

export type ProductRecord = {
  id: string;
  handle: string;
  title: string;
  vendor: string;
  productType: string;
  tags: string;
  description: string;
  options: string;
  price: number;
  currency: string;
  image: string | null;
  available: boolean;
};

function textFor(p: ProductRecord): string {
  return [
    p.title,
    p.productType && `Type: ${p.productType}`,
    p.vendor && `Brand: ${p.vendor}`,
    p.tags && `Tags: ${p.tags}`,
    p.options && `Options: ${p.options}`,
    p.description.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").slice(0, 1500),
  ]
    .filter(Boolean)
    .join(". ");
}

function hash(text: string): string {
  return createHash("sha1").update(text).digest("hex");
}

export async function ensureShop(shop: string) {
  return prisma.shop.upsert({ where: { shop }, update: {}, create: { shop } });
}

// Saves products, re-computing vectors only for products whose text changed.
export async function saveProducts(shop: string, records: ProductRecord[]) {
  if (records.length === 0) return;
  const existing = await prisma.product.findMany({
    where: { id: { in: records.map((r) => r.id) } },
    select: { id: true, textHash: true, embedding: true },
  });
  const known = new Map(existing.map((e) => [e.id, e]));

  const texts = records.map(textFor);
  const hashes = texts.map(hash);
  const toEmbed: number[] = [];
  records.forEach((r, i) => {
    const prev = known.get(r.id);
    if (aiEnabled() && (!prev || prev.textHash !== hashes[i] || !prev.embedding)) toEmbed.push(i);
  });

  const vectors = new Map<number, string>();
  let embedError: string | null = null;
  if (toEmbed.length) {
    try {
      const result = await embedMany(toEmbed.map((i) => texts[i]));
      toEmbed.forEach((idx, k) => vectors.set(idx, JSON.stringify(result[k].map((x) => Math.round(x * 1e5) / 1e5))));
    } catch (err) {
      // AI unavailable (no credit, bad key…): keep the products for keyword search.
      embedError = String(err).slice(0, 400);
      console.error("[alteora] embeddings failed, saving products without AI vectors", err);
    }
  }

  await prisma.$transaction(
    records.map((r, i) => {
      const data = {
        shop,
        handle: r.handle,
        title: r.title,
        vendor: r.vendor,
        productType: r.productType,
        tags: r.tags,
        description: r.description.slice(0, 5000),
        options: r.options,
        price: r.price,
        currency: r.currency,
        image: r.image,
        available: r.available,
        textHash: hashes[i],
        ...(vectors.has(i) ? { embedding: vectors.get(i) } : {}),
      };
      return prisma.product.upsert({ where: { id: r.id }, update: data, create: { id: r.id, ...data } });
    }),
  );
  return embedError;
}

const PRODUCTS_QUERY = `#graphql
  query AlteoraProducts($cursor: String) {
    shop { currencyCode }
    products(first: 100, after: $cursor, query: "status:active AND published_status:published") {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        handle
        title
        vendor
        productType
        tags
        description(truncateAt: 1500)
        onlineStoreUrl
        options { name values }
        priceRangeV2 { minVariantPrice { amount currencyCode } }
        featuredMedia { preview { image { url(transform: { maxWidth: 400 }) } } }
        variants(first: 25) { nodes { availableForSale } }
      }
    }
  }`;

type GqlProduct = {
  id: string;
  handle: string;
  title: string;
  vendor: string;
  productType: string;
  tags: string[];
  description: string;
  onlineStoreUrl: string | null;
  options: { name: string; values: string[] }[];
  priceRangeV2: { minVariantPrice: { amount: string; currencyCode: string } };
  featuredMedia: { preview: { image: { url: string } | null } | null } | null;
  variants: { nodes: { availableForSale: boolean }[] };
};

const running = new Set<string>();

// Full re-sync of a shop. Safe to call without awaiting (runs in the background).
export async function indexShop(shop: string): Promise<void> {
  if (running.has(shop)) return;
  running.add(shop);
  try {
    const shopRow = await ensureShop(shop);
    const plan = getPlan(shopRow.plan);
    await prisma.shop.update({ where: { shop }, data: { status: "indexing", lastError: null } });

    const { admin } = await unauthenticated.admin(shop);
    const seen: string[] = [];
    let aiWarning: string | null = null;
    let cursor: string | null = null;
    let hasNext = true;

    while (hasNext && seen.length < plan.maxProducts) {
      const res = await admin.graphql(PRODUCTS_QUERY, { variables: { cursor } });
      const json = (await res.json()) as {
        data: {
          shop: { currencyCode: string };
          products: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: GqlProduct[] };
        };
      };
      const page = json.data.products;
      const records: ProductRecord[] = page.nodes
        .slice(0, plan.maxProducts - seen.length)
        .map((n) => ({
          id: n.id,
          handle: n.handle,
          title: n.title,
          vendor: n.vendor || "",
          productType: n.productType || "",
          tags: (n.tags || []).join(", "),
          description: n.description || "",
          options: n.options
            .filter((o) => o.name !== "Title")
            .map((o) => `${o.name}: ${o.values.join(", ")}`)
            .join("; "),
          price: Number(n.priceRangeV2.minVariantPrice.amount) || 0,
          currency: n.priceRangeV2.minVariantPrice.currencyCode || json.data.shop.currencyCode,
          image: n.featuredMedia?.preview?.image?.url ?? null,
          available: n.variants.nodes.some((v) => v.availableForSale),
        }));

      aiWarning = (await saveProducts(shop, records)) ?? aiWarning;
      seen.push(...records.map((r) => r.id));
      hasNext = page.pageInfo.hasNextPage;
      cursor = page.pageInfo.endCursor;
    }

    // Remove products that no longer exist or are no longer visible.
    await prisma.product.deleteMany({ where: { shop, id: { notIn: seen } } });

    await prisma.shop.update({
      where: { shop },
      data: {
        status: "ready",
        productCount: seen.length,
        lastIndexedAt: new Date(),
        lastError: aiWarning ? `AI search is paused, keyword search is active. ${aiWarning}` : null,
      },
    });
  } catch (err) {
    console.error(`[alteora] indexing failed for ${shop}`, err);
    await prisma.shop
      .update({ where: { shop }, data: { status: "error", lastError: String(err).slice(0, 500) } })
      .catch(() => {});
  } finally {
    running.delete(shop);
    invalidateShop(shop);
  }
}

// ---------- webhooks (REST payload format) ----------

type WebhookProduct = {
  id: number;
  admin_graphql_api_id?: string;
  handle: string;
  title: string;
  vendor?: string;
  product_type?: string;
  tags?: string;
  body_html?: string | null;
  status?: string;
  published_at?: string | null;
  options?: { name: string; values: string[] }[];
  variants?: {
    price: string;
    inventory_quantity?: number;
    inventory_policy?: string;
    inventory_management?: string | null;
  }[];
  image?: { src: string } | null;
};

export async function upsertFromWebhook(shop: string, p: WebhookProduct) {
  const id = p.admin_graphql_api_id || `gid://shopify/Product/${p.id}`;
  const visible = p.status === "active" && Boolean(p.published_at);
  if (!visible) {
    await removeProduct(shop, id);
    return;
  }

  const shopRow = await ensureShop(shop);
  const exists = await prisma.product.findUnique({ where: { id }, select: { currency: true } });
  if (!exists) {
    const count = await prisma.product.count({ where: { shop } });
    if (count >= getPlan(shopRow.plan).maxProducts) return; // plan limit reached
  }

  const variants = p.variants || [];
  const prices = variants.map((v) => Number(v.price)).filter((n) => !Number.isNaN(n));
  const available =
    variants.length === 0 ||
    variants.some(
      (v) => !v.inventory_management || v.inventory_policy === "continue" || (v.inventory_quantity ?? 0) > 0,
    );

  await saveProducts(shop, [
    {
      id,
      handle: p.handle,
      title: p.title,
      vendor: p.vendor || "",
      productType: p.product_type || "",
      tags: p.tags || "",
      description: (p.body_html || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
      options: (p.options || [])
        .filter((o) => o.name !== "Title")
        .map((o) => `${o.name}: ${o.values.join(", ")}`)
        .join("; "),
      price: prices.length ? Math.min(...prices) : 0,
      currency: exists?.currency || "",
      image: p.image?.src ?? null,
      available,
    },
  ]);
  invalidateShop(shop);
}

export async function removeProduct(shop: string, id: string) {
  await prisma.product.deleteMany({ where: { shop, id } });
  invalidateShop(shop);
}

export async function deleteShopData(shop: string) {
  await prisma.product.deleteMany({ where: { shop } });
  await prisma.searchLog.deleteMany({ where: { shop } });
  await prisma.searchRule.deleteMany({ where: { shop } });
  await prisma.searchEvent.deleteMany({ where: { shop } });
  await prisma.shop.deleteMany({ where: { shop } });
  invalidateShop(shop);
}
