import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

test("Business Users module renders filters and an honest loading state", async (t) => {
  const vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  t.after(() => vite.close());

  const { default: PlatformAdminUsers } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminUsers.jsx",
  );
  const markup = renderToStaticMarkup(
    React.createElement(PlatformAdminUsers, {
      darkMode: true,
      admin: { role: "PLATFORM_ADMIN", permissions: [] },
    }),
  );

  assert.match(markup, /Business Users/);
  assert.match(markup, /Search name, email, or organisation/);
  assert.match(markup, /Organisation/);
  assert.match(markup, /Registration date/);
  assert.match(markup, /Loading business users/);
  assert.doesNotMatch(markup, /passwordHash|resetToken|mfaSecret/i);
});
