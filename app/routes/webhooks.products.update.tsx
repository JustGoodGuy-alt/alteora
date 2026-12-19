import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { upsertFromWebhook } from "../lib/indexer.server";

// Handles products/create and products/update.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);
  try {
    await upsertFromWebhook(shop, payload as Parameters<typeof upsertFromWebhook>[1]);
  } catch (err) {
    console.error(`[alteora] product webhook failed for ${shop}`, err);
  }
  return new Response(null, { status: 200 });
};
