import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData, useSearchParams } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { invalidateShop, ruleKey } from "../lib/search.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const rules = await prisma.searchRule.findMany({ where: { shop: session.shop }, orderBy: { updatedAt: "desc" } });
  const ids = rules.flatMap((r) => safeIds(r.pinned));
  const products = ids.length
    ? await prisma.product.findMany({ where: { shop: session.shop, id: { in: ids } }, select: { id: true, title: true } })
    : [];
  const titles = new Map(products.map((p) => [p.id, p.title]));
  return {
    rules: rules.map((r) => ({
      id: r.id,
      query: r.query,
      synonyms: r.synonyms,
      pinned: safeIds(r.pinned).map((id) => ({ id, title: titles.get(id) ?? "Product not indexed yet" })),
    })),
  };
};

function safeIds(json: string): string[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 20) : [];
  } catch {
    return [];
  }
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "delete") {
    await prisma.searchRule.deleteMany({ where: { shop, id: Number(form.get("id")) } });
    invalidateShop(shop);
    return { ok: true, error: null };
  }

  const query = ruleKey(String(form.get("query") || "")).slice(0, 120);
  const synonyms = String(form.get("synonyms") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .join(", ")
    .slice(0, 300);
  const pinned = JSON.stringify(safeIds(String(form.get("pinned") || "[]")));
  if (!query) return { ok: false, error: "Enter the search this rule is for." };
  if (!synonyms && pinned === "[]") return { ok: false, error: "Add words that mean the same, or pin a product." };

  await prisma.searchRule.upsert({
    where: { shop_query: { shop, query } },
    create: { shop, query, synonyms, pinned },
    update: { synonyms, pinned },
  });
  invalidateShop(shop);
  return { ok: true, error: null };
};

export default function Rules() {
  const { rules } = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const shopify = useAppBridge();
  const save = useFetcher<typeof action>();
  const remove = useFetcher<typeof action>();

  const [query, setQuery] = useState(params.get("query") ?? "");
  const [synonyms, setSynonyms] = useState("");
  const [pinned, setPinned] = useState<{ id: string; title: string }[]>([]);

  const pick = async () => {
    const selected = await shopify.resourcePicker({ type: "product", multiple: 5, action: "select" });
    if (selected) setPinned(selected.map((p) => ({ id: p.id, title: p.title })));
  };

  const submit = () => {
    save.submit(
      { intent: "save", query, synonyms, pinned: JSON.stringify(pinned.map((p) => p.id)) },
      { method: "POST" },
    );
  };

  useEffect(() => {
    if (save.state === "idle" && save.data?.ok) {
      setQuery("");
      setSynonyms("");
      setPinned([]);
    }
  }, [save.state, save.data]);

  return (
    <s-page heading="Search rules">
      <s-section heading="Teach Alteora your words">
        <s-paragraph>
          For one search, add words that mean the same thing in your shop, and pick products to always show first.
          Example: search “hoodie” → same as “sweatshirt, pull”, and pin your best-seller.
        </s-paragraph>
        {save.data?.error && (
          <s-banner tone="critical">
            <s-paragraph>{save.data.error}</s-paragraph>
          </s-banner>
        )}
        <s-stack direction="block" gap="base">
          <s-text-field
            label="When shoppers search"
            placeholder="e.g. hoodie"
            value={query}
            onInput={(e) => setQuery(e.currentTarget.value ?? "")}
          />
          <s-text-field
            label="Also understand it as (separate with commas)"
            placeholder="e.g. sweatshirt, pull, sweat à capuche"
            value={synonyms}
            onInput={(e) => setSynonyms(e.currentTarget.value ?? "")}
          />
          <s-stack direction="inline" gap="base">
            <s-button onClick={pick}>Pin products</s-button>
            {pinned.map((p) => (
              <s-badge key={p.id}>{p.title}</s-badge>
            ))}
          </s-stack>
          <s-button variant="primary" onClick={submit} {...(save.state !== "idle" ? { loading: true } : {})}>
            Save rule
          </s-button>
        </s-stack>
      </s-section>

      <s-section heading={`Your rules (${rules.length})`}>
        {rules.length === 0 ? (
          <s-paragraph>No rules yet. Tip: start with the searches that found nothing, on the Home page.</s-paragraph>
        ) : (
          <s-table>
            <s-table-header-row>
              <s-table-header>Search</s-table-header>
              <s-table-header>Also means</s-table-header>
              <s-table-header>Shown first</s-table-header>
              <s-table-header />
            </s-table-header-row>
            <s-table-body>
              {rules.map((r) => (
                <s-table-row key={r.id}>
                  <s-table-cell>{r.query}</s-table-cell>
                  <s-table-cell>{r.synonyms || "—"}</s-table-cell>
                  <s-table-cell>{r.pinned.map((p) => p.title).join(", ") || "—"}</s-table-cell>
                  <s-table-cell>
                    <s-button
                      variant="tertiary"
                      tone="critical"
                      onClick={() => remove.submit({ intent: "delete", id: String(r.id) }, { method: "POST" })}
                    >
                      Delete
                    </s-button>
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
