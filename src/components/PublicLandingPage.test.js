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
  assert.match(markup, /cinematic-intro__sweep/);
  assert.match(markup, /Official Website/);
  assert.match(markup, /Skip intro/);
  assert.match(markup, /Track Every Invoice\. Follow Up Smarter\. Collect Faster\./);
  assert.match(markup, /Toggle dark and light theme/);
  assert.match(markup, /landing-hero__watermark/);
  assert.match(markup, /landing-hero__title/);
  assert.match(markup, /landing-hero__subtitle/);
  assert.match(markup, /landing-cta/);
  assert.match(markup, /data-auron-magnetic="true"/);
  assert.match(markup, /landing-showcase-float/);
  assert.match(markup, /data-auron-spotlight="true"/);
  assert.match(markup, /landing-watermark--product/);
  assert.match(markup, /data-landing-reveal/);
  assert.match(markup, /landing-feature-card/);
  assert.match(markup, /landing-benefit-card/);
  assert.match(markup, /landing-workflow-card/);
  assert.match(markup, /landing-pricing-card--featured/);
  assert.match(markup, /landing-nav-link/);
  assert.match(markup, /aria-label="Open navigation"/);
  assert.match(markup, /aria-controls="landing-mobile-navigation"/);
  assert.match(markup, /aria-hidden="true" inert="" data-open="false"/);
  assert.match(markup, /landing-footer-link/);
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
    "#benefits",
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
