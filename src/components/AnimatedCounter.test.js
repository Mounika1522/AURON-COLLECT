import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

test("reduced motion renders the final accessible metric value immediately", async (t) => {
  const vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  t.after(() => vite.close());

  const { default: AnimatedCounter } = await vite.ssrLoadModule(
    "/src/components/AnimatedCounter.jsx",
  );
  const markup = renderToStaticMarkup(
    React.createElement(AnimatedCounter, {
      value: 1234.5,
      format: (value) => `INR ${value.toFixed(2)}`,
      prefersReducedMotion: true,
    }),
  );

  assert.match(markup, /aria-live="off"/);
  assert.match(markup, /aria-label="INR 1234\.50"/);
  assert.match(markup, />INR 1234\.50<\/span>/);
});
