import "@shopify/shopify-app-react-router/adapters/node";
import {
  ApiVersion,
  AppDistribution,
  BillingInterval,
  shopifyApp,
} from "@shopify/shopify-app-react-router/server";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import prisma from "./db.server";
import { GROWTH_PLAN, PLANS, STARTER_PLAN, TRIAL_DAYS } from "./lib/plans";

const shopify = shopifyApp({
  apiKey: process.env.SHOPIFY_API_KEY,
  apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
  apiVersion: ApiVersion.October26,
  scopes: process.env.SCOPES?.split(","),
  appUrl: process.env.SHOPIFY_APP_URL || "",
  authPathPrefix: "/auth",
  sessionStorage: new PrismaSessionStorage(prisma),
  distribution: AppDistribution.AppStore,
  future: {
    expiringOfflineAccessTokens: true,
  },
  billing: {
    [STARTER_PLAN]: {
      trialDays: TRIAL_DAYS,
      lineItems: [
        { amount: PLANS.starter.price, currencyCode: "USD", interval: BillingInterval.Every30Days },
      ],
    },
    [GROWTH_PLAN]: {
      trialDays: TRIAL_DAYS,
      lineItems: [
        { amount: PLANS.growth.price, currencyCode: "USD", interval: BillingInterval.Every30Days },
      ],
    },
  },
  hooks: {
    // First index right after install, in the background.
    afterAuth: async ({ session }) => {
      const { ensureShop, indexShop } = await import("./lib/indexer.server");
      const row = await ensureShop(session.shop);
      if (!row.lastIndexedAt && row.status !== "indexing") void indexShop(session.shop);
    },
  },
  ...(process.env.SHOP_CUSTOM_DOMAIN
    ? { customShopDomains: [process.env.SHOP_CUSTOM_DOMAIN] }
    : {}),
});

export default shopify;
export const apiVersion = ApiVersion.October26;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
export const authenticate = shopify.authenticate;
export const unauthenticated = shopify.unauthenticated;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export const sessionStorage = shopify.sessionStorage;
