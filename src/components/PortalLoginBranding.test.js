import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

test("portal login branding has consistent identity and portal-specific messaging", async (t) => {
  const vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  t.after(() => vite.close());

  const { default: PortalLoginBranding } = await vite.ssrLoadModule(
    "/src/components/PortalLoginBranding.jsx",
  );
  const portalHeadings = [
    ["platform-admin", "Alpha Auron Platform Administration"],
    ["business", "Manage Your Business. Track Every Invoice. Collect Faster."],
    ["customer", "Your Invoices. Your Payments. All in One Place."],
  ];

  for (const [portal, heading] of portalHeadings) {
    const markup = renderToStaticMarkup(
      React.createElement(PortalLoginBranding, { portal }),
    );
    assert.ok(markup.includes(heading), `expected branding heading: ${heading}`);
    assert.match(markup, /AURON COLLECT/);
    assert.match(markup, /Track Every Invoice\. Follow Up Smarter\. Collect Faster\./);
    assert.match(markup, /src="\/auron-logo\.png"/);
    assert.match(markup, /portal-auth-branding__watermark/);
    assert.match(markup, /portal-auth-branding__particles/);
    assert.match(markup, /portal-auth-branding__network/);
  }
});
