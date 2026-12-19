// Used by the hosting provider to check that the app is up.
export const loader = () => new Response("ok", { headers: { "Content-Type": "text/plain" } });
