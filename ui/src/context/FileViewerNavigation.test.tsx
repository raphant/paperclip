// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BrowserRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFileViewerHistory, useFileViewerNavigation } from "./FileViewerContext";

vi.mock("@/lib/router", async () => import("react-router-dom"));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pathname = "/SEL/issues/SEL-1299";
const originalSearch = "?tab=thread";
const comment = "#comment-1";
const origin = {
  desktopVisible: false,
  beforePlanOverride: false,
  mobileOpen: false,
  tabId: "document:brief",
};
let container: HTMLDivElement;
let root: Root;
let lastLocation: ReturnType<typeof useLocation>;
let viewer: ReturnType<typeof useFileViewerNavigation>;
const captureOrigin = vi.fn(() => origin);

function Viewer() {
  lastLocation = useLocation();
  viewer = useFileViewerNavigation(captureOrigin);
  return <output>{viewer.state?.section ?? "Conversation"}</output>;
}

beforeEach(() => {
  captureOrigin.mockClear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function renderAt(search: string) {
  window.history.replaceState(null, "", pathname + search + comment);
  await act(async () => root.render(<BrowserRouter><Viewer /></BrowserRouter>));
}

const ref = { path: "tickets/test-plan.md", workspace: "execution" as const, line: null, column: null };
const open = async (section: string) => {
  await act(async () => viewer.open({ ...ref, section }));
};

async function back() {
  await act(async () => {
    await new Promise<void>((resolve) => {
      window.addEventListener("popstate", () => resolve(), { once: true });
      window.history.back();
    });
  });
}

it("creates one entry per section and uses browser Back to revisit the previous section and conversation", async () => {
  await renderAt(originalSearch);
  const originalKey = lastLocation.key;
  const originalIndex = window.history.state.idx;

  await open("p1");
  expect(window.history.state.idx).toBe(originalIndex + 1);
  expect(lastLocation.hash).toBe(comment);
  await open("p1");
  expect(window.history.state.idx).toBe(originalIndex + 1);
  await open("p2");
  expect(window.history.state.idx).toBe(originalIndex + 2);
  expect(container.textContent).toBe("p2");
  expect(captureOrigin).toHaveBeenCalledOnce();
  expect(readFileViewerHistory(lastLocation.state, pathname)).toMatchObject({
    conversationKey: originalKey,
    origin,
  });

  await back();
  expect(container.textContent).toBe("p1");
  await back();
  expect(lastLocation.search).toBe(originalSearch);
  expect(lastLocation.hash).toBe(comment);
  expect(container.textContent).toBe("Conversation");
});

it("clears a direct file link from the current entry when closing", async () => {
  await renderAt(originalSearch + "&file=tickets%2Ftest-plan.md&workspace=execution&section=p1");
  expect(container.textContent).toBe("p1");
  const originalIndex = window.history.state.idx;
  await act(async () => viewer.close());

  expect(lastLocation.search).toBe(originalSearch);
  expect(lastLocation.hash).toBe(comment);
  expect(container.textContent).toBe("Conversation");
  expect(window.history.state.idx).toBe(originalIndex);
  expect(captureOrigin).not.toHaveBeenCalled();
});
