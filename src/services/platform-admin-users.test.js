import assert from "node:assert/strict";
import test from "node:test";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

test("business user API builds encoded list, detail, and status requests", async (t) => {
  const vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  t.after(() => vite.close());
  const {
    activatePlatformBusinessUser,
    deactivatePlatformBusinessUser,
    getPlatformBusinessUser,
    getPlatformBusinessUsers,
  } = await vite.ssrLoadModule("/src/services/platform-admin-users.js");
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return {
      ok: true,
      json: async () => ({ success: true }),
    };
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  await getPlatformBusinessUsers({
    search: "Auron & Co",
    organisationId: "org/a",
    role: "ADMIN",
    status: "ACTIVE",
    page: 2,
    registeredFrom: "2026-03-01",
  });
  await getPlatformBusinessUser("user/a");
  await activatePlatformBusinessUser("user/a");
  await deactivatePlatformBusinessUser("user/a");

  const listUrl = new URL(calls[0].url, "http://localhost");
  assert.equal(listUrl.pathname, "/api/platform-admin/users");
  assert.equal(listUrl.searchParams.get("search"), "Auron & Co");
  assert.equal(listUrl.searchParams.get("organisationId"), "org/a");
  assert.equal(listUrl.searchParams.get("page"), "2");
  assert.match(calls[1].url, /users\/user%2Fa$/);
  assert.equal(calls[2].options.method, "POST");
  assert.match(calls[2].url, /\/activate$/);
  assert.equal(calls[3].options.method, "POST");
  assert.match(calls[3].url, /\/deactivate$/);
});
