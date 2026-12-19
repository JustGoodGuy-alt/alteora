import { publicPage, supportEmail } from "../lib/public-page";

// Public privacy policy, linked from the App Store listing.
export const loader = () => {
  const email = supportEmail();
  return publicPage(
    "Privacy policy – Alteora AI Search",
    `<h1>Privacy policy</h1>
<p>Last updated: December 2026</p>
<p>This policy explains what data the Alteora AI Search app ("the app") processes when a merchant installs it on a Shopify store.</p>
<h2>Data we process</h2>
<ul>
<li><b>Store and product data</b>: the shop domain and public product information (title, description, type, vendor, tags, options, price, main image, availability). This is needed to build the search index.</li>
<li><b>Search queries</b>: the words shoppers type in the store's search box, with the number of results, to show search analytics to the merchant. Queries are not linked to any shopper identity.</li>
<li><b>Search results activity</b>: when a shopper clicks a search result, and when they then add that product to the cart, the app records the search words, the product handle and its price. A marker is kept in the shopper's browser (local storage) for 30 minutes to link the click and the add to cart. No cookie, identifier or personal data is sent to the app.</li>
<li><b>Merchant search rules</b>: words and pinned products the merchant sets in the app.</li>
</ul>
<p>The app does <b>not</b> collect or store shopper names, email addresses, addresses, orders, payment details or IP addresses.</p>
<h2>How data is used</h2>
<p>Product text and search queries are sent to an AI provider (OpenAI) to compute text embeddings that power the search. Under its API terms, OpenAI does not use API data to train its models. Data is used only to provide the search feature and analytics to the merchant.</p>
<h2>Storage and retention</h2>
<p>Data is stored on servers in the European Union. When a merchant uninstalls the app, all data for that store is deleted within 48 hours of Shopify's shop data erasure request.</p>
<h2>Your rights</h2>
<p>Merchants can request access to or deletion of their data at any time by writing to <a href="mailto:${email}">${email}</a>. Shoppers' requests received through Shopify are handled automatically; the app holds no personal data about them.</p>
<h2>Contact</h2>
<p><a href="mailto:${email}">${email}</a></p>`,
  );
};
