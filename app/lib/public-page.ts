// Small helper to render a plain public HTML page (privacy policy, support).
export function publicPage(title: string, bodyHtml: string): Response {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:720px;margin:40px auto;padding:0 16px;color:#1a1a1a}
h1{font-size:28px}h2{font-size:19px;margin-top:28px}a{color:#16342a}</style></head>
<body>${bodyHtml}</body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

export function supportEmail(): string {
  return process.env.SUPPORT_EMAIL || "support@example.com";
}
