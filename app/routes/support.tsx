import { publicPage, supportEmail } from "../lib/public-page";

// Public support page, linked from the App Store listing.
export const loader = () => {
  const email = supportEmail();
  return publicPage(
    "Support – Alteora AI Search",
    `<h1>Support</h1>
<p>Need help with Alteora AI Search? Write to <a href="mailto:${email}">${email}</a>. We answer within one business day (Central European Time).</p>
<h2>Quick start</h2>
<ol>
<li>Install the app. Your products are indexed automatically.</li>
<li>In the app, click <b>Open theme editor</b>, turn on the <b>Alteora AI Search</b> app embed, then click <b>Save</b>.</li>
<li>Type a search on your store: results appear as shoppers type.</li>
</ol>
<h2>Common questions</h2>
<p><b>Products are missing.</b> Only active products published on the Online Store are indexed. Click <b>Re-index products</b> in the app after big changes.</p>
<p><b>The theme's own search still shows.</b> In the app embed settings, turn on <b>Hide the theme's own predictive search</b>.</p>
<p><b>How do I cancel?</b> Uninstall the app from Settings → Apps. Billing stops immediately and your data is deleted.</p>`,
  );
};
