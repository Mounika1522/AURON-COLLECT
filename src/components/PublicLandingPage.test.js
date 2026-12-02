import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

test("public landing preserves its branding, plans, sections, and destinations", async (t) => {
  const vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  t.after(() => vite.close());

  const { default: PublicLandingPage } = await vite.ssrLoadModule(
    "/src/components/PublicLandingPage.jsx",
  );
  const markup = renderToStaticMarkup(
    React.createElement(PublicLandingPage),
  );
  const hrefs = new Set(
    Array.from(markup.matchAll(/href="([^"]+)"/g), ([, href]) => href),
  );

  assert.match(markup, /<h1[^>]*>AURON COLLECT<\/h1>/);
  assert.match(markup, /Track Every Invoice\. Follow Up Smarter\. Collect Faster\./);
  assert.match(markup, /landing-hero__watermark/);
  assert.match(markup, /landing-watermark--product/);
  assert.match(markup, /data-landing-reveal/);
  assert.match(markup, /aria-label="Open navigation"/);
  assert.match(markup, /xl:hidden/);
  assert.match(markup, /xl:flex/);
  assert.match(markup, /Starter/);
  assert.match(markup, /₹999/);
  assert.match(markup, /Growth/);
  assert.match(markup, /₹2,499/);
  assert.match(markup, /Business/);
  assert.match(markup, /₹5,999/);
  assert.match(markup, /Enterprise/);
  assert.match(markup, /auron-logo\.png/);

  for (const href of [
    "/",
    "#product",
    "#workflow",
    "#pricing",
    "#contact",
    "/?view=customer-login",
    "/?view=business-login",
    "/?view=business-signup",
    "/?view=admin-login",
    "https://alphaauron.com",
  ]) {
    assert.ok(hrefs.has(href), `expected existing destination ${href}`);
  }
});
