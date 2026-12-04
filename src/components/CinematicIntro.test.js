import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body><div id=\"root\"></div></body></html>", {
  url: "http://localhost/",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});

const { cleanup, fireEvent, render, screen } =
  await import("@testing-library/react");
const { act } = await import("react");
const nativeWindowSetTimeout = window.setTimeout;

let vite;
let CinematicIntro;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: CinematicIntro } = await vite.ssrLoadModule(
    "/src/components/CinematicIntro.jsx",
  ));
});

after(async () => {
  await vite.close();
  dom.window.close();
});

afterEach(() => {
  cleanup();
  window.setTimeout = nativeWindowSetTimeout;
  const root = getRoot();
  root.inert = false;
  root.innerHTML = "";
  window.sessionStorage.clear();
});

const getRoot = () => {
  let root = document.getElementById("root");
  if (!root) {
    root = document.createElement("div");
    root.id = "root";
    document.body.appendChild(root);
  }
  return root;
};

const makePortalEntry = (portal) => React.createElement(
  React.Fragment,
  null,
  React.createElement(CinematicIntro, { portal }),
  React.createElement("main", null, "Portal content ready"),
);

test("all four portal entries show the shared intro and preserve the ready portal underneath", () => {
  const portals = [
    ["public", "Official Website", "auron_public_intro_seen"],
    ["customer", "Customer Workspace", "auron_customer_intro_seen"],
    ["business", "Business Management", "auron_business_intro_seen"],
    ["platform-admin", "Platform Administration", "auron_platform_admin_intro_seen"],
  ];

  for (const [portal, label, storageKey] of portals) {
    window.sessionStorage.clear();
    window.matchMedia = () => ({ matches: portal === "public" });

    let scheduledCallback;
    let scheduledDuration;
    window.setTimeout = (callback, duration) => {
      if (duration === 900 || duration === 3000) {
        scheduledCallback = callback;
        scheduledDuration = duration;
        return nativeWindowSetTimeout(() => {}, 60000);
      }
      return nativeWindowSetTimeout(callback, duration);
    };

    const view = render(makePortalEntry(portal), { container: getRoot() });
    const dialogName = `${label} AURON COLLECT introduction`;
    const dialog = screen.getByRole("dialog", { name: dialogName });
    assert.equal(dialog.getAttribute("aria-modal"), "false");
    assert.ok(screen.getByText("Portal content ready"));
    assert.equal(getRoot().hasAttribute("inert"), false);
    assert.equal(scheduledDuration, portal === "public" ? 900 : 3000);

    if (portal === "public") {
      act(() => scheduledCallback());
      assert.equal(screen.queryByRole("dialog", { name: dialogName }), null);
    } else {
      assert.equal(
        screen.getByRole("button", { name: /Skip intro/ }).textContent.includes("Skip intro"),
        true,
      );
      fireEvent.click(screen.getByRole("button", { name: /Skip intro/ }));
      assert.equal(screen.queryByRole("dialog", { name: dialogName }), null);
    }

    assert.equal(getRoot().hasAttribute("inert"), false);
    assert.equal(window.sessionStorage.getItem(storageKey), "true");

    view.rerender(makePortalEntry(portal));
    assert.equal(screen.queryByRole("dialog", { name: dialogName }), null);
    view.unmount();
    window.setTimeout = nativeWindowSetTimeout;
    cleanup();
  }
});

test("Escape skips the intro without making the portal inert", () => {
  window.matchMedia = () => ({ matches: true });
  render(makePortalEntry("business"), { container: getRoot() });
  fireEvent.keyDown(window, { key: "Escape" });

  assert.equal(screen.queryByRole("dialog"), null);
  assert.equal(getRoot().hasAttribute("inert"), false);
});

test("a fresh visit replays the intro while a new mount in the same visit does not", () => {
  window.matchMedia = () => ({ matches: true });

  const firstVisit = render(makePortalEntry("business"), { container: getRoot() });
  assert.ok(screen.getByRole("dialog", {
    name: "Business Management AURON COLLECT introduction",
  }));
  fireEvent.click(screen.getByRole("button", { name: /Skip intro/ }));
  firstVisit.unmount();
  cleanup();

  const sameVisit = render(makePortalEntry("business"), { container: getRoot() });
  assert.equal(screen.queryByRole("dialog"), null);
  sameVisit.unmount();
  cleanup();

  window.sessionStorage.clear();
  render(makePortalEntry("business"), { container: getRoot() });
  assert.ok(screen.getByRole("dialog", {
    name: "Business Management AURON COLLECT introduction",
  }));
});
