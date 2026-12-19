import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { deleteShopData } from "../lib/indexer.server";

// Mandatory privacy webhooks.
// Alteora stores no customer personal data (only products and anonymous search words),
// so customer requests need no action. shop/redact deletes everything for the shop.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);
  if (topic === "SHOP_REDACT") await deleteShopData(shop);
  return new Response(null, { status: 200 });
};
