import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { planFromSubscriptionName } from "../lib/plans";

// Keeps the stored plan in sync when a merchant subscribes, cancels or a trial ends.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);
  const sub = (payload as { app_subscription?: { name?: string; status?: string } }).app_subscription;
  const plan = sub?.status === "ACTIVE" ? planFromSubscriptionName(sub.name) : "free";
  await prisma.shop.upsert({ where: { shop }, update: { plan }, create: { shop, plan } });
  return new Response(null, { status: 200 });
};
