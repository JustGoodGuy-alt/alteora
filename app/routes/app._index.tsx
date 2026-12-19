import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData, useRevalidator } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { ensureShop, indexShop } from "../lib/indexer.server";
import { searchFull } from "../lib/search.server";
import { aiEnabled } from "../lib/embeddings.server";
import { GROWTH_PLAN, STARTER_PLAN, getPlan, planFromSubscriptionName } from "../lib/plans";

const isTestBilling = process.env.BILLING_TEST !== "false";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, billing } = await authenticate.admin(request);
  const shop = session.shop;
  let row = await ensureShop(shop);

  // Keep the stored plan in line with Shopify billing.
  const { appSubscriptions } = await billing.check({ plans: [STARTER_PLAN, GROWTH_PLAN], isTest: isTestBilling });
  const plan = planFromSubscriptionName(appSubscriptions[0]?.name);
  if (plan !== row.plan) row = await prisma.shop.update({ where: { shop }, data: { plan } });

  if (!row.lastIndexedAt && row.status !== "indexing") {
    void indexShop(shop);
    row = { ...row, status: "indexing" };
  }

  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const [searches30d, searchesThisMonth, top, zero, clicks, carts] = await Promise.all([
    prisma.searchLog.count({ where: { shop, createdAt: { gte: since } } }),
    prisma.searchLog.count({ where: { shop, createdAt: { gte: monthStart } } }),
    prisma.searchLog.groupBy({
      by: ["query"],
      where: { shop, createdAt: { gte: since } },
      _count: { query: true },
      orderBy: { _count: { query: "desc" } },
      take: 10,
    }),
    prisma.searchLog.groupBy({
      by: ["query"],
      where: { shop, createdAt: { gte: since }, resultCount: 0 },
      _count: { query: true },
      orderBy: { _count: { query: "desc" } },
      take: 10,
    }),
    prisma.searchEvent.count({ where: { shop, kind: "click", createdAt: { gte: since } } }),
    prisma.searchEvent.aggregate({
      where: { shop, kind: "cart", createdAt: { gte: since } },
      _count: { _all: true },
      _sum: { value: true },
    }),
  ]);
  const currency = (await prisma.product.findFirst({ where: { shop }, select: { currency: true } }))?.currency || "";

  const planInfo = getPlan(row.plan);
  return {
    shop,
    apiKey: process.env.SHOPIFY_API_KEY || "",
    status: row.status,
    lastError: row.lastError,
    productCount: row.productCount,
    lastIndexedAt: row.lastIndexedAt?.toISOString() ?? null,
    plan: planInfo,
    searches30d,
    searchesThisMonth,
    aiOn: aiEnabled(),
    clicks30d: clicks,
    carts30d: carts._count._all,
    cartValue30d: Math.round((carts._sum.value ?? 0) * 100) / 100,
    currency,
    topQueries: top.map((t) => ({ query: t.query, count: t._count.query })),
    zeroQueries: zero.map((t) => ({ query: t.query, count: t._count.query })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "reindex") {
    await prisma.shop.update({ where: { shop: session.shop }, data: { status: "indexing" } });
    void indexShop(session.shop);
    return { ok: true, results: null };
  }
  if (intent === "test") {
    const q = String(form.get("q") || "");
    const res = await searchFull(session.shop, q, 8);
    return { ok: true, results: res.results, suggested: res.suggested, filters: res.filters };
  }
  return { ok: false, results: null };
};

export default function Index() {
  const data = useLoaderData<typeof loader>();
  const reindex = useFetcher<typeof action>();
  const test = useFetcher<typeof action>();
  const { revalidate } = useRevalidator();
  const [testQuery, setTestQuery] = useState("");
  const runTest = () => {
    if (testQuery.trim()) test.submit({ intent: "test", q: testQuery }, { method: "POST" });
  };

  const indexing = data.status === "indexing" || reindex.state !== "idle";

  // While indexing, refresh the page data every 4 seconds.
  useEffect(() => {
    if (!indexing) return;
    const t = setInterval(revalidate, 4000);
    return () => clearInterval(t);
  }, [indexing, revalidate]);

  const editorUrl = `https://${data.shop}/admin/themes/current/editor?context=apps&activateAppId=${data.apiKey}/findly-search`;
  const usagePct = Math.min(100, Math.round((data.searchesThisMonth / data.plan.monthlySearches) * 100));

  return (
    <s-page heading="Alteora AI Search">
      <s-button
        slot="primary-action"
        onClick={() => reindex.submit({ intent: "reindex" }, { method: "POST" })}
        {...(indexing ? { loading: true } : {})}
      >
        Re-index products
      </s-button>

      {data.status === "ready" && data.lastError && (
        <s-banner tone="warning" heading="AI search paused">
          <s-paragraph>{data.lastError}</s-paragraph>
        </s-banner>
      )}
      {data.status === "error" && (
        <s-banner tone="critical" heading="Indexing failed">
          <s-paragraph>{data.lastError}</s-paragraph>
        </s-banner>
      )}
      {!data.aiOn && (
        <s-banner tone="warning" heading="AI is not configured">
          <s-paragraph>Search works with keywords only until the AI_API_KEY setting is added on the server.</s-paragraph>
        </s-banner>
      )}

      <s-section heading="1. Turn on Alteora in your theme">
        <s-paragraph>
          Alteora replaces your store's search with AI search that understands what shoppers mean: typos, other
          words, other languages, and prices like “under 50€”. Turn on the Alteora app embed in your theme, then
          click Save.
        </s-paragraph>
        <s-button variant="primary" href={editorUrl} target="_blank">
          Open theme editor
        </s-button>
      </s-section>

      <s-section heading="2. Your products">
        <s-stack direction="inline" gap="base">
          <s-badge tone={indexing ? "info" : data.status === "ready" ? "success" : "warning"}>
            {indexing ? "Indexing…" : data.status === "ready" ? "Ready" : data.status}
          </s-badge>
          <s-text>
            {data.productCount} products indexed (plan limit {data.plan.maxProducts.toLocaleString()})
          </s-text>
        </s-stack>
        {data.lastIndexedAt && (
          <s-paragraph>Last full sync: {new Date(data.lastIndexedAt).toLocaleString()}</s-paragraph>
        )}
      </s-section>

      <s-section heading="3. Try it">
        <s-stack direction="inline" gap="base">
          <s-search-field
            label="Search like a shopper"
            placeholder="e.g. warm gift for dad under 50€"
            value={testQuery}
            onInput={(e) => setTestQuery(e.currentTarget.value ?? "")}
          />
          <s-button onClick={runTest} {...(test.state !== "idle" ? { loading: true } : {})}>
            Search
          </s-button>
        </s-stack>
        {test.data?.suggested && (
          <s-banner tone="info">
            <s-paragraph>No exact match: shoppers see the closest products below instead of an empty page.</s-paragraph>
          </s-banner>
        )}
        {test.data?.results && (
          <s-table>
            <s-table-header-row>
              <s-table-header>Product</s-table-header>
              <s-table-header>Price</s-table-header>
              <s-table-header>Match</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {test.data.results.length === 0 ? (
                <s-table-row>
                  <s-table-cell>No results</s-table-cell>
                  <s-table-cell />
                  <s-table-cell />
                </s-table-row>
              ) : (
                test.data.results.map((r) => (
                  <s-table-row key={r.id}>
                    <s-table-cell>{r.title}</s-table-cell>
                    <s-table-cell>
                      {r.price} {r.currency}
                    </s-table-cell>
                    <s-table-cell>{Math.round(r.score * 100)}%</s-table-cell>
                  </s-table-row>
                ))
              )}
            </s-table-body>
          </s-table>
        )}
      </s-section>

      <s-section heading="What search brings you (last 30 days)">
        <s-grid gridTemplateColumns="1fr 1fr 1fr 1fr" gap="base">
          <s-box>
            <s-text>Searches</s-text>
            <s-heading>{data.searches30d.toLocaleString()}</s-heading>
          </s-box>
          <s-box>
            <s-text>Clicks on results</s-text>
            <s-heading>{data.clicks30d.toLocaleString()}</s-heading>
          </s-box>
          <s-box>
            <s-text>Added to cart</s-text>
            <s-heading>{data.carts30d.toLocaleString()}</s-heading>
          </s-box>
          <s-box>
            <s-text>Cart value from search</s-text>
            <s-heading>
              {data.cartValue30d.toLocaleString()} {data.currency}
            </s-heading>
          </s-box>
        </s-grid>
      </s-section>

      <s-section heading="What shoppers search (last 30 days)">
        <s-grid gridTemplateColumns="1fr 1fr" gap="base">
          <s-box>
            <s-heading>Top searches</s-heading>
            <s-unordered-list>
              {data.topQueries.length === 0 && <s-list-item>No searches yet</s-list-item>}
              {data.topQueries.map((q) => (
                <s-list-item key={q.query}>
                  {q.query} ({q.count})
                </s-list-item>
              ))}
            </s-unordered-list>
          </s-box>
          <s-box>
            <s-heading>Searches with no results</s-heading>
            <s-unordered-list>
              {data.zeroQueries.length === 0 && <s-list-item>None — great!</s-list-item>}
              {data.zeroQueries.map((q) => (
                <s-list-item key={q.query}>
                  {q.query} ({q.count}){" "}
                  <s-link href={`/app/rules?query=${encodeURIComponent(q.query)}`}>Fix it</s-link>
                </s-list-item>
              ))}
            </s-unordered-list>
          </s-box>
        </s-grid>
      </s-section>

      <s-section slot="aside" heading={`Plan: ${data.plan.name}`}>
        <s-paragraph>
          {data.searchesThisMonth.toLocaleString()} / {data.plan.monthlySearches.toLocaleString()} searches this
          month ({usagePct}%).
        </s-paragraph>
        <s-button href="/app/plans">See plans</s-button>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
