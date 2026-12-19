import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { removeProduct } from "../lib/indexer.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);
  const id = (payload as { id: number }).id;
  await removeProduct(shop, `gid://shopify/Product/${id}`);
  return new Response(null, { status: 200 });
};
