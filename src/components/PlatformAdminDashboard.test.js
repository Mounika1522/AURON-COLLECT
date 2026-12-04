import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

test("Platform Admin dashboard starts in a loading state without fabricated values", async (t) => {
  const vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  t.after(() => vite.close());

  const { default: PlatformAdminDashboard } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminDashboard.jsx",
  );
  const markup = renderToStaticMarkup(
    React.createElement(PlatformAdminDashboard, {
      admin: {
        email: "platform-admin@example.test",
        role: "PLATFORM_ADMIN",
        permissions: [],
      },
      onLogout: async () => {},
    }),
  );

  assert.match(markup, /aria-current="page"/);
  assert.match(markup, /id="platform-admin-profile-menu"[^>]*aria-hidden="true"/);
  assert.match(markup, /aria-hidden="true" inert=""/);
  assert.match(markup, /class="[^"]*dropdown-motion/);
  assert.equal((markup.match(/aria-label="Loading dashboard metrics"/g) || []).length, 8);
  assert.match(markup, /Organisation Growth/);
  assert.match(markup, /Revenue Analytics/);
  assert.match(markup, /Loading organisation growth chart/);
  assert.match(markup, /Loading revenue chart/);
  assert.match(markup, /Recent Organisation Registrations/);
  assert.match(markup, /Recent Subscription Activities/);
  assert.match(markup, /Recent Transactions/);
  assert.doesNotMatch(markup, /unavailable until platform metrics API/i);
});
