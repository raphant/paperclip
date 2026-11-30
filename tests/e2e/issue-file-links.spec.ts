import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type APIResponse } from "@playwright/test";

const file = "tickets/2026PI4IP/FP-42020/test_plan.FP-42020.md";
const section = "p1-deployed-2026-11-30";
const heading = "P1 (deployed, 2026-11-30)";
const settings = "/api/instance/settings/experimental";

async function body(response: APIResponse) {
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

for (const layout of ["classic", "task", "mobile"] as const) {
  test(`a saved comment opens its test plan section in the ${layout} issue layout`, async ({ page, request }, testInfo) => {
    const previous = await body(await request.get(settings));
    const classic = layout === "classic";
    await body(await request.patch(settings, { data: { enableExperimentalFileViewer: true, enableClassicTaskInterface: classic } }));
    try {
      await page.setViewportSize(layout === "mobile" ? { width: 390, height: 844 } : { width: 1440, height: 1000 });
      await page.addInitScript(() => localStorage.setItem("paperclip:panel-visible", "false"));
      const cwd = testInfo.outputPath("workspace");
      await mkdir(path.dirname(path.join(cwd, file)), { recursive: true });
      await writeFile(path.join(cwd, file), "# Test plan\n\n## Test setup\n\n" + "Earlier evidence.\n\n".repeat(100) + "### " + heading + "\n\nPassed.\n");
      const company = await body(await request.post("/api/companies", { data: { name: `Evidence ${randomUUID()}` } }));
      const project = await body(await request.post(`/api/companies/${company.id}/projects`, {
        data: { name: "Evidence", workspace: { name: "Test files", cwd, sourceType: "non_git_path" } },
      }));
      const issue = await body(await request.post(`/api/companies/${company.id}/issues`, {
        data: { title: "Check the deployed fix", status: "backlog", projectId: project.id, workMode: "planning" },
      }));
      const comment = await body(await request.post(`/api/issues/${issue.id}/comments`, {
        data: { body: `[P1 results and evidence](${file}#${section})\n\n[Test plan P1 result](${file}#${section})\n\n[Setup steps](${file}#test-setup)` },
      }));
      const issuePath = `/${company.issuePrefix}/issues/${issue.identifier}`;
      await page.goto(`${issuePath}#comment-${comment.id}`);
      const link = page.getByRole("link", { name: "P1 results and evidence", exact: true });
      await expect(link).toBeVisible();
      const href = await link.evaluate((el: HTMLAnchorElement) => el.href);
      const destination = new URL(href);
      expect(destination.pathname).toBe(issuePath);
      expect(destination.searchParams.get("file")).toBe(file);
      expect(destination.searchParams.get("section")).toBe(section);
      expect(destination.searchParams.get("projectId")).toBe(project.id);
      expect(destination.hash).toBe(`#comment-${comment.id}`);
      const target = page.getByRole("heading", { name: heading, exact: true });
      await link.focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(href);
      await expect(target).toBeInViewport();
      await expect(target).toBeFocused();
      if (layout === "task") {
        await page.getByRole("button", { name: "Show raw Markdown" }).click();
        await page.getByRole("link", { name: "Setup steps" }).click();
        await expect(page.getByRole("heading", { name: "Test setup" })).toBeFocused();
        await expect(page.getByRole("tab", { name: file, exact: true })).toHaveCount(1);
        await page.goBack();
        await expect(target).toBeFocused();
      }
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`/issues/${issue.identifier}#comment-${comment.id}$`));
      await expect(target).toBeHidden();
      await expect(link).toBeFocused();

      const closeName = classic ? "Close file viewer" : "Close " + path.basename(file);
      const other = page.getByRole("link", { name: "Test plan P1 result", exact: true });
      await other.click();
      await expect(target).toBeInViewport();
      await page.getByRole("button", { name: closeName, exact: true }).click();
      await expect(other).toBeFocused();
      await expect(target).toBeHidden();

      const copied = await page.context().newPage();
      await copied.goto(href);
      const copiedHeading = copied.getByRole("heading", { name: heading, exact: true });
      await expect(copiedHeading).toBeInViewport();
      await copied.reload();
      await expect(copiedHeading).toBeInViewport();
      await copied.getByRole("button", { name: closeName, exact: true }).click();
      await expect(copied).toHaveURL(new URL(issuePath + destination.hash, href).href);
      await expect(copiedHeading).toBeHidden();
      await copied.close();
    } finally {
      await body(await request.patch(settings, { data: {
        enableExperimentalFileViewer: previous.enableExperimentalFileViewer,
        enableClassicTaskInterface: previous.enableClassicTaskInterface,
      } }));
    }
  });
}
