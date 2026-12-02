import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

test("organisation module renders responsive filters and an honest loading state", async (t) => {
  const vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  t.after(() => vite.close());

  const { default: PlatformAdminOrganisations } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminOrganisations.jsx",
  );
  const markup = renderToStaticMarkup(
    React.createElement(PlatformAdminOrganisations, {
      darkMode: true,
      admin: { role: "PLATFORM_ADMIN", permissions: [] },
    }),
  );

  assert.match(markup, /Organisations/);
  assert.match(markup, /Search name, organisation ID, or email/);
  assert.match(markup, /Registered from/);
  assert.match(markup, /Registered to/);
  assert.match(markup, /sm:grid-cols-2 xl:grid-cols-5/);
  assert.match(markup, /Loading organisations/);
});
