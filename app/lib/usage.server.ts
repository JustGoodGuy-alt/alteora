import prisma from "../db.server";
import { getPlan } from "./plans";

// Monthly search counter, cached for 5 minutes to avoid a DB count on every keystroke.
const counts = new Map<string, { month: string; count: number; at: number }>();

function monthKey(d = new Date()) {
  return `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
}

export async function canSearch(shop: string): Promise<boolean> {
  const row = await prisma.shop.findUnique({ where: { shop }, select: { plan: true } });
  const limit = getPlan(row?.plan).monthlySearches;
  const month = monthKey();
  let c = counts.get(shop);
  if (!c || c.month !== month || Date.now() - c.at > 5 * 60 * 1000) {
    const start = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
    const count = await prisma.searchLog.count({ where: { shop, createdAt: { gte: start } } });
    c = { month, count, at: Date.now() };
    counts.set(shop, c);
  }
  return c.count < limit;
}

export function logSearch(shop: string, query: string, resultCount: number) {
  const c = counts.get(shop);
  if (c) c.count++;
  prisma.searchLog
    .create({ data: { shop, query: query.trim().toLowerCase().slice(0, 120), resultCount } })
    .catch((err) => console.error("[alteora] search log failed", err));
}
