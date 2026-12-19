// Plans shown to merchants. Prices are in USD and billed every 30 days by Shopify.
// Change limits or prices here; everything else reads from this file.

export const STARTER_PLAN = "Starter";
export const GROWTH_PLAN = "Growth";

export type PlanKey = "free" | "starter" | "growth";

export type PlanInfo = {
  key: PlanKey;
  name: string;
  price: number; // USD per 30 days
  maxProducts: number;
  monthlySearches: number;
  features: string[];
};

export const PLANS: Record<PlanKey, PlanInfo> = {
  free: {
    key: "free",
    name: "Free",
    price: 0,
    maxProducts: 100,
    monthlySearches: 500,
    features: [
      "AI search on up to 100 products",
      "500 searches per month",
      "Instant results dropdown",
    ],
  },
  starter: {
    key: "starter",
    name: STARTER_PLAN,
    price: 9.99,
    maxProducts: 2000,
    monthlySearches: 10000,
    features: [
      "AI search on up to 2,000 products",
      "10,000 searches per month",
      "Search results page in your theme",
      "Search analytics (top and zero-result searches)",
    ],
  },
  growth: {
    key: "growth",
    name: GROWTH_PLAN,
    price: 24.99,
    maxProducts: 20000,
    monthlySearches: 100000,
    features: [
      "AI search on up to 20,000 products",
      "100,000 searches per month",
      "Everything in Starter",
      "Priority email support",
    ],
  },
};

export const TRIAL_DAYS = 7;

export function planFromSubscriptionName(name: string | undefined | null): PlanKey {
  if (name === GROWTH_PLAN) return "growth";
  if (name === STARTER_PLAN) return "starter";
  return "free";
}

export function getPlan(key: string | null | undefined): PlanInfo {
  if (key === "starter" || key === "growth") return PLANS[key];
  return PLANS.free;
}
