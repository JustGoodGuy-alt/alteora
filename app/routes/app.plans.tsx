import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { GROWTH_PLAN, PLANS, STARTER_PLAN, TRIAL_DAYS, planFromSubscriptionName } from "../lib/plans";

const isTestBilling = process.env.BILLING_TEST !== "false";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { billing } = await authenticate.admin(request);
  const { appSubscriptions } = await billing.check({ plans: [STARTER_PLAN, GROWTH_PLAN], isTest: isTestBilling });
  return { current: planFromSubscriptionName(appSubscriptions[0]?.name) };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { billing, session } = await authenticate.admin(request);
  const form = await request.formData();
  const choice = String(form.get("plan"));

  if (choice === "free") {
    const { appSubscriptions } = await billing.check({ plans: [STARTER_PLAN, GROWTH_PLAN], isTest: isTestBilling });
    for (const sub of appSubscriptions) {
      await billing.cancel({ subscriptionId: sub.id, isTest: isTestBilling, prorate: true });
    }
    return { ok: true };
  }

  const plan = choice === "growth" ? GROWTH_PLAN : STARTER_PLAN;
  const storeHandle = session.shop.replace(".myshopify.com", "");
  // Sends the merchant to Shopify's approval page; this call throws a redirect.
  await billing.request({
    plan,
    isTest: isTestBilling,
    returnUrl: `https://admin.shopify.com/store/${storeHandle}/apps/${process.env.SHOPIFY_API_KEY}/app`,
  });
  return { ok: true };
};

export default function Plans() {
  const { current } = useLoaderData<typeof loader>();
  const fetcher = useFetcher();

  return (
    <s-page heading="Plans">
      <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
        {Object.values(PLANS).map((p) => (
          <s-section key={p.key} heading={p.name}>
            <s-heading>{p.price === 0 ? "Free" : `$${p.price} / month`}</s-heading>
            {p.price > 0 && <s-paragraph>{TRIAL_DAYS}-day free trial</s-paragraph>}
            <s-unordered-list>
              {p.features.map((f) => (
                <s-list-item key={f}>{f}</s-list-item>
              ))}
            </s-unordered-list>
            {current === p.key ? (
              <s-badge tone="success">Current plan</s-badge>
            ) : (
              <s-button
                variant={p.key === "starter" ? "primary" : "secondary"}
                onClick={() => fetcher.submit({ plan: p.key }, { method: "POST" })}
              >
                {p.price === 0 ? "Switch to Free" : `Choose ${p.name}`}
              </s-button>
            )}
          </s-section>
        ))}
      </s-grid>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
