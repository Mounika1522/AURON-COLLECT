import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/platform-admin/login",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = () => ({ matches: false });
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});

const { cleanup, fireEvent, render, screen, waitFor } =
  await import("@testing-library/react");

let vite;
let PlatformAdminAuth;
let requestedUrls;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: PlatformAdminAuth } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminAuth.jsx",
  ));
});

after(async () => {
  await vite.close();
  dom.window.close();
});

afterEach(() => {
  cleanup();
  requestedUrls = [];
  globalThis.fetch = async (url) => {
    requestedUrls.push(url);
    return {
      ok: false,
      status: 401,
      json: async () => ({ message: "Unauthorized" }),
    };
  };
});

test("platform admin sign-in has its own session flow and a working theme control", async () => {
  requestedUrls = [];
  globalThis.fetch = async (url) => {
    requestedUrls.push(url);
    return {
      ok: false,
      status: 401,
      json: async () => ({ message: "Unauthorized" }),
    };
  };

  render(React.createElement(PlatformAdminAuth));

  await waitFor(() => {
    assert.ok(screen.getByRole("heading", { name: "Platform Admin Login" }));
  });
  assert.match(document.body.textContent, /separate from Business and Customer Portal accounts/);
  assert.ok(requestedUrls.some((url) => url.endsWith("/api/platform-admin/auth/me")));

  const page = document.querySelector(".platform-admin-auth");
  assert.equal(page.dataset.theme, "dark");
  fireEvent.click(screen.getByRole("button", { name: "Toggle dark and light theme" }));
  await waitFor(() => assert.equal(page.dataset.theme, "light"));
  await waitFor(() => {
    assert.equal(window.localStorage.getItem("auron_collect_theme"), "light");
  });
});
