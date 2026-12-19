import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { searchFull, type SearchResponse } from "../lib/search.server";
import { canSearch, logSearch } from "../lib/usage.server";

// Makes text safe inside the Liquid page: no HTML and no Liquid tags can be injected.
function safe(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/\{/g, "&#123;")
    .replace(/\}/g, "&#125;")
    .replace(/%/g, "&#37;");
}

// Storefront: GET /apps/alteora/page?q=...  → full results page rendered inside the shop's theme.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, liquid } = await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  const shop = session?.shop || url.searchParams.get("shop") || "";
  const q = (url.searchParams.get("q") || "").trim().slice(0, 200);
  // Shopify sends the proxy path this store uses (/apps/alteora, or /apps/findly for early installs).
  const prefix = /^\/apps\/[a-z0-9-]+$/.test(url.searchParams.get("path_prefix") || "")
    ? (url.searchParams.get("path_prefix") as string)
    : "/apps/alteora";

  let res: SearchResponse = { results: [], filters: {}, suggested: false };
  if (shop && q.length >= 2 && (await canSearch(shop))) {
    res = await searchFull(shop, q, 48);
    logSearch(shop, q, res.suggested ? 0 : res.results.length);
  }
  const results = res.results;

  const cards = results
    .map(
      (r) => `
      <a class="findly-card" href="{{ findly_root }}${safe(r.url)}" data-alteora-q="${safe(q)}" data-alteora-h="${safe(r.handle)}" data-alteora-v="${r.price}">
        <div class="findly-card__img">${
          r.image
            ? `<img src="${safe(r.image)}" alt="${safe(r.title)}" loading="lazy" width="400" height="400">`
            : `<span class="findly-card__ph" aria-hidden="true">${safe(r.title.trim().charAt(0).toUpperCase())}</span>`
        }</div>
        <div class="findly-card__title">${safe(r.title)}</div>
        <div class="findly-card__price">{{ ${Math.round(r.price * 100)} | money }}${
          r.available ? "" : ` <span class="findly-card__sold">{{ 'products.product.sold_out' | t }}</span>`
        }</div>
      </a>`,
    )
    .join("");

  // Short texts in the shopper's language (the page is rendered by the theme, not the app embed).
  const texts = `
  {% assign l = request.locale.iso_code | slice: 0, 2 %}
  {% case l %}
    {% when 'fr' %}{% assign t_sugg = 'Aucun résultat exact. Voici les produits les plus proches :' %}
    {% when 'nl' %}{% assign t_sugg = 'Geen exacte resultaten. Dit komt het dichtst in de buurt:' %}
    {% when 'de' %}{% assign t_sugg = 'Keine genauen Treffer. Das kommt dem am nächsten:' %}
    {% when 'es' %}{% assign t_sugg = 'Sin resultados exactos. Esto es lo más parecido:' %}
    {% else %}{% assign t_sugg = 'No exact match. Here are the closest products:' %}
  {% endcase %}`;

  const body = `${texts}
  {% if routes.root_url == '/' %}{% assign findly_root = '' %}{% else %}{% assign findly_root = routes.root_url %}{% endif %}
  <div class="page-width findly-page">
    <form action="{{ findly_root }}${prefix}/page" method="get" class="findly-page__form" role="search">
      <input type="search" name="q" value="${safe(q)}" placeholder="{{ 'general.search.search' | t }}" aria-label="{{ 'general.search.search' | t }}">
      <button type="submit">{{ 'general.search.search' | t }}</button>
    </form>
    <p class="findly-page__count">${q && !res.suggested ? `${results.length} · “${safe(q)}”` : ""}</p>
    ${res.suggested ? `<p class="findly-page__sugg">{{ t_sugg }}</p>` : ""}
    ${
      results.length
        ? `<div class="findly-grid">${cards}</div>`
        : q
          ? `<p class="findly-page__empty">{{ 'templates.search.no_results' | t: terms: '${safe(q)}' }}</p>`
          : ""
    }
  </div>
  <style>
    .findly-page{max-width:1200px;margin:0 auto;padding:2rem 1.5rem 4rem;box-sizing:border-box}
    .findly-page__form{display:flex;gap:.5rem;max-width:40rem;margin:0 auto 1.5rem}
    .findly-page__form input{flex:1;padding:.8rem 1rem;font-size:1rem;border:1px solid rgba(0,0,0,.2);border-radius:6px}
    .findly-page__form button{padding:.8rem 1.2rem;border:0;border-radius:6px;background:#111;color:#fff;cursor:pointer}
    .findly-page__count{text-align:center;opacity:.7}
    .findly-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:1.25rem}
    .findly-card{text-decoration:none;color:inherit;display:block}
    .findly-card__img{aspect-ratio:1/1;background:rgba(0,0,0,.04);border-radius:8px;overflow:hidden}
    .findly-card__img{display:block}
    .findly-card__img img{width:100%;height:100%;object-fit:cover}
    .findly-card__ph{display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-size:2.5rem;font-weight:700;opacity:.35}
    .findly-card__title{margin-top:.6rem;font-weight:600;line-height:1.3}
    .findly-card__price{margin-top:.25rem;opacity:.85}
    .findly-card__sold{font-size:.8em;opacity:.7}
    .findly-page__sugg{text-align:center;margin:0 0 1.25rem;font-weight:600}
    .findly-page__empty{text-align:center;padding:2rem 0}
  </style>`;

  return liquid(body);
};
