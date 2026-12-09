// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ResolvedWorkspaceResource, WorkspaceFileContent } from "@paperclipai/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/context/ThemeContext";
import { fileResourcesApi } from "@/api/file-resources";
import { TaskWorkspaceFilePanel } from "./TaskWorkspaceFilePanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/api/file-resources", () => ({
  fileResourcesApi: {
    resolve: vi.fn(),
    content: vi.fn(),
    downloadUrl: vi.fn(() => "/api/issues/issue-1/file-resources/download"),
  },
}));

function markdownResource(): ResolvedWorkspaceResource {
  return {
    kind: "file",
    provider: "local_fs",
    title: "FINDINGS.md",
    displayPath: "tickets/FP-42753/FINDINGS.md",
    workspaceLabel: "Workspace",
    workspaceKind: "project_workspace",
    workspaceId: "97053533-a785-4e08-ae77-1f86367e7fb1",
    contentType: "text/markdown; charset=utf-8",
    byteSize: 4700,
    previewKind: "text",
    capabilities: { preview: true, download: true, listChildren: false },
  };
}

function markdownContent(resource: ResolvedWorkspaceResource): WorkspaceFileContent {
  return {
    resource,
    content: {
      encoding: "utf8",
      data: "# Findings\n\n" + Array.from({ length: 40 }, (_, i) => `- Item ${i + 1}`).join("\n"),
    },
  };
}

function assertBoundedFlexChain(panelRoot: HTMLElement, scrollRegion: HTMLElement) {
  expect(scrollRegion.className.split(/\s+/)).toContain("overflow-auto");
  expect(scrollRegion.className.split(/\s+/)).toContain("flex-1");

  let cur = scrollRegion.parentElement;
  while (cur && cur !== panelRoot.parentElement) {
    const tokens = cur.className.split(/\s+/);
    expect(tokens, `Expected flex column container on ancestor <${cur.tagName.toLowerCase()} class="${cur.className}">`).toContain("flex");
    expect(tokens, `Expected flex-col on ancestor <${cur.tagName.toLowerCase()} class="${cur.className}">`).toContain("flex-col");
    expect(tokens, `Expected min-h-0 on ancestor <${cur.tagName.toLowerCase()} class="${cur.className}">`).toContain("min-h-0");
    cur = cur.parentElement;
  }
}

describe("TaskWorkspaceFilePanel", () => {
  let root: Root;
  let container: HTMLDivElement;
  let queryClient: QueryClient;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(fileResourcesApi.resolve).mockReset();
    vi.mocked(fileResourcesApi.content).mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    queryClient.clear();
    container.remove();
    vi.restoreAllMocks();
  });

  it("keeps a bounded flex-col chain around the scroll region in rendered and raw Markdown modes", async () => {
    const resource = markdownResource();
    vi.mocked(fileResourcesApi.resolve).mockResolvedValue(resource);
    vi.mocked(fileResourcesApi.content).mockResolvedValue(markdownContent(resource));

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <TaskWorkspaceFilePanel
              issueId="issue-1"
              payload={{
                kind: "workspace-file",
                path: "tickets/FP-42753/FINDINGS.md",
                workspace: "project",
                projectId: "6b05ad3b-ab2b-45a8-9c0b-c8950f01a647",
                workspaceId: "97053533-a785-4e08-ae77-1f86367e7fb1",
                line: null,
                column: null,
              }}
            />
          </ThemeProvider>
        </QueryClientProvider>,
      );
    });

    // Wait for React Query to settle both resolve and content queries.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const panelRoot = container.firstElementChild as HTMLElement;
    expect(panelRoot).not.toBeNull();
    const header = panelRoot.querySelector("header");
    expect(header?.className.split(/\s+/)).toContain("shrink-0");

    const renderedRegion = container.querySelector<HTMLElement>(
      '[role="region"][aria-label="FINDINGS.md rendered Markdown"]',
    );
    expect(renderedRegion).not.toBeNull();
    assertBoundedFlexChain(panelRoot, renderedRegion!);

    const rawButton = container.querySelector<HTMLButtonElement>('button[aria-label="Show raw Markdown"]');
    expect(rawButton).not.toBeNull();
    await act(async () => {
      rawButton!.click();
    });

    const rawRegion = container.querySelector<HTMLElement>(
      '[role="region"][aria-label="FINDINGS.md source"]',
    );
    expect(rawRegion).not.toBeNull();
    assertBoundedFlexChain(panelRoot, rawRegion!);
  });

  it("keeps a bounded flex-col chain around the scroll region for plain text files", async () => {
    const resource: ResolvedWorkspaceResource = {
      ...markdownResource(),
      title: "service.ts",
      displayPath: "src/service.ts",
      contentType: "text/plain; charset=utf-8",
    };
    vi.mocked(fileResourcesApi.resolve).mockResolvedValue(resource);
    vi.mocked(fileResourcesApi.content).mockResolvedValue({
      resource,
      content: {
        encoding: "utf8",
        data: Array.from({ length: 100 }, (_, i) => `const line${i + 1} = ${i + 1};`).join("\n"),
      },
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <TaskWorkspaceFilePanel
              issueId="issue-1"
              payload={{
                kind: "workspace-file",
                path: "src/service.ts",
                workspace: "project",
                projectId: "6b05ad3b-ab2b-45a8-9c0b-c8950f01a647",
                workspaceId: "97053533-a785-4e08-ae77-1f86367e7fb1",
                line: null,
                column: null,
              }}
            />
          </ThemeProvider>
        </QueryClientProvider>,
      );
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const panelRoot = container.firstElementChild as HTMLElement;
    const sourceRegion = container.querySelector<HTMLElement>(
      '[role="region"][aria-label="service.ts source"]',
    );
    expect(sourceRegion).not.toBeNull();
    assertBoundedFlexChain(panelRoot, sourceRegion!);
  });
});
