// @vitest-environment jsdom

import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceFileContent } from "@paperclipai/shared";
import { fileResourcesApi } from "@/api/file-resources";
import { ThemeProvider } from "@/context/ThemeContext";
import { queryKeys } from "@/lib/queryKeys";
import { TaskWorkspaceFilePanel } from "./TaskWorkspaceFilePanel";

vi.mock("@/api/file-resources", () => ({
  fileResourcesApi: { resolve: vi.fn(), content: vi.fn() },
}));

const payload = {
  kind: "workspace-file",
  path: "docs/plan.md",
  workspace: "execution",
  projectId: null,
  workspaceId: null,
  line: null,
  column: null,
} as const;

const file: WorkspaceFileContent = {
  resource: {
    kind: "file",
    provider: "git_worktree",
    title: "plan.md",
    displayPath: payload.path,
    workspaceLabel: "Execution workspace",
    workspaceKind: "execution_workspace",
    workspaceId: "workspace-1",
    contentType: "text/markdown",
    previewKind: "text",
    capabilities: { preview: true, download: false, listChildren: false },
  },
  content: {
    encoding: "utf8",
    data: "# Test plan\n\n## P1 (*deployed*, `2026-11-30`)\n\nResults\n\n### P1 (deployed, 2026-11-30)",
  },
};

const firstSection = "p1-deployed-2026-11-30";
const secondSection = `${firstSection}-1`;

describe("TaskWorkspaceFilePanel heading navigation", () => {
  let queryClient: QueryClient;
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    queryClient = new QueryClient();
    container = document.createElement("div");
    // The preview should ignore the same heading when it appears outside it.
    container.innerHTML = `<h2 tabindex="-1">P1 (deployed, 2026-11-30)</h2>`;
    document.body.appendChild(container);
    root = createRoot(container.appendChild(document.createElement("div")));
    vi.mocked(fileResourcesApi.resolve).mockResolvedValue(file.resource);
    vi.mocked(fileResourcesApi.content).mockResolvedValue(file);
  });

  afterEach(() => {
    flushSync(() => root.unmount());
    container.remove();
    queryClient.clear();
    vi.resetAllMocks();
    vi.restoreAllMocks();
  });

  function renderPanel(section?: string, line: number | null = null) {
    flushSync(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <TaskWorkspaceFilePanel issueId="issue-1" payload={{ ...payload, section, line }} />
          </ThemeProvider>
        </QueryClientProvider>,
      );
    });
  }

  function renderedPreview() {
    return container.querySelector<HTMLElement>('[aria-label="plan.md rendered Markdown"]');
  }

  function expectFocusedSection(slug: string) {
    const heading = renderedPreview()?.querySelector(`[data-section-slug="${slug}"]`);
    expect(heading).toBeDefined();
    expect(document.activeElement).toBe(heading);
    expect(heading?.getAttribute("tabindex")).toBe("-1");
  }

  it("lands on formatted and duplicate headings after load, reusing the file data after Raw", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, this.dataset.sectionSlug ? 460 : 20, 100, 0);
    });
    const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
    container.scrollTop = 80;
    renderPanel(firstSection);
    expect(renderedPreview()).toBeNull();
    await vi.waitFor(() => expectFocusedSection(firstSection));
    expect(renderedPreview()?.scrollTop).toBe(440);
    expect(container.scrollTop).toBe(80);
    expect(scrollIntoView).not.toHaveBeenCalled();

    flushSync(() => container.querySelector<HTMLButtonElement>('[aria-label="Show raw Markdown"]')!.click());
    expect(renderedPreview()).toBeNull();
    renderPanel(secondSection);
    await vi.waitFor(() => expectFocusedSection(secondSection));
    expect(fileResourcesApi.resolve).toHaveBeenCalledTimes(1);
    expect(fileResourcesApi.content).toHaveBeenCalledTimes(1);

    const preview = renderedPreview()!;
    preview.scrollTop = 123;
    const rawButton = container.querySelector<HTMLButtonElement>('[aria-label="Show raw Markdown"]')!;
    rawButton.focus();
    queryClient.setQueryData(queryKeys.issues.fileResourceContent("issue-1", payload), {
      ...file,
      content: { ...file.content, data: `${file.content.data}\n\nUpdated results.` },
    });
    await vi.waitFor(() => expect(preview.textContent).toContain("Updated results."));
    expect(preview.scrollTop).toBe(123);
    expect(document.activeElement).toBe(rawButton);
  });

  it("opens at the top and announces a missing section", async () => {
    renderPanel(firstSection);
    await vi.waitFor(() => expectFocusedSection(firstSection));
    renderedPreview()!.scrollTop = 120;
    renderPanel("renamed-heading");
    expect(renderedPreview()?.scrollTop).toBe(0);
    await vi.waitFor(() => {
      expect(container.querySelector('[role="status"]')?.textContent).toBe('Section "renamed-heading" was not found.');
    });
  });

  it("shows the highlighted source line when the link also supplies a section", async () => {
    renderPanel(firstSection, 3);
    await vi.waitFor(() => {
      const line = container.querySelector('[aria-label="plan.md source"] [data-line-number="3"]');
      expect(line?.className).toContain("bg-(--code-highlight-bg-resolved)");
    });
    expect(renderedPreview()).toBeNull();
    expect(container.querySelector('[role="status"]')).toBeNull();
  });
});
