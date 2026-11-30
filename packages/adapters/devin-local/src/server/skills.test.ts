import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { listDevinSkills, syncDevinSkills } from "./skills.js";

it("syncs independent Devin role skills and preserves the files used by earlier runs", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paperclip-devin-skills-"));
  const paperclipHome = path.join(root, "paperclip");
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  vi.stubEnv("PAPERCLIP_HOME", paperclipHome);

  async function skill(source: string, runtimeName: string, body: string, key = `example/company/${runtimeName}`) {
    await fs.mkdir(source, { recursive: true });
    await fs.writeFile(path.join(source, "SKILL.md"), body);
    return { key, runtimeName, source };
  }

  try {
    const operational = await skill(path.join(root, "operational"), "paperclip", "Operational", "paperclipai/paperclip/paperclip");
    const reviewV1 = { ...await skill(path.join(root, "review-v1"), "review", "Review V1"), versionId: "v1", currentVersionId: "v2" };
    const reviewV2 = { ...await skill(path.join(root, "review-v2"), "review", "Review V2"), versionId: "v2", currentVersionId: "v2" };
    const engineering = await skill(path.join(root, "engineering"), "engineering", "Engineering");
    const missing = { key: "example/company/missing", runtimeName: "missing", source: path.join(root, "missing"), versionId: "v1" };
    const personal = await skill(path.join(home, ".config", "devin", "skills", "personal"), "personal", "Personal");
    const projectSkill = await skill(path.join(project, ".devin", "skills", "project"), "project", "Project");

    const role = (
      agentId: string,
      review: typeof reviewV1,
      desiredSkills: Array<{ key: string; versionId?: string }>,
    ) => ({
      adapterType: "devin_local",
      companyId: "company-1",
      agentId,
      config: {
        cwd: project,
        env: { HOME: home },
        paperclipRuntimeSkills: [operational, review, engineering, missing],
        paperclipSkillSync: { desiredSkills },
      },
    });
    const engineeringRole = role("../engineer", reviewV1, [reviewV1, engineering]);
    const qaRole = role("qa", reviewV2, [reviewV2, missing]);
    const listEntry = (snapshot: Awaited<ReturnType<typeof listDevinSkills>>, key: string) =>
      snapshot.entries.find((entry) => entry.key === key)!;
    const readInstalled = (targetPath: string) => fs.readFile(path.join(targetPath, "SKILL.md"), "utf8");

    const before = await listDevinSkills(engineeringRole);
    expect(listEntry(before, reviewV1.key).state).toBe("configured");
    await expect(fs.stat(paperclipHome)).rejects.toMatchObject({ code: "ENOENT" });

    const [engineer, qa, overlappingEngineer] = await Promise.all([
      syncDevinSkills(engineeringRole, [reviewV1.key, engineering.key]),
      syncDevinSkills(qaRole, [reviewV2.key, missing.key]),
      syncDevinSkills(engineeringRole, [engineering.key, reviewV1.key]),
    ]);
    expect(overlappingEngineer.entries).toEqual(engineer.entries);
    const oldReview = listEntry(engineer, reviewV1.key);
    const qaReview = listEntry(qa, reviewV2.key);
    expect(oldReview).toMatchObject({ state: "installed", sourcePath: reviewV1.source, versionId: "v1" });
    expect(qaReview).toMatchObject({ state: "installed", sourcePath: reviewV2.source, versionId: "v2" });
    expect(oldReview.targetPath).not.toBe(qaReview.targetPath);
    expect(path.relative(paperclipHome, oldReview.targetPath!)).toMatch(/^instances[/\\]/);
    expect(await readInstalled(oldReview.targetPath!)).toBe("Review V1");
    expect(await readInstalled(qaReview.targetPath!)).toBe("Review V2");
    expect(await readInstalled(listEntry(engineer, engineering.key).targetPath!)).toBe("Engineering");
    expect((await fs.readdir(path.dirname(qaReview.targetPath!))).sort()).toEqual(["paperclip", "review"]);
    expect(listEntry(qa, missing.key)).toMatchObject({ state: "missing", versionId: "v1" });
    expect(qa.desiredSkillEntries).toContainEqual({ key: reviewV2.key, versionId: "v2" });
    expect(await listDevinSkills(engineeringRole)).toEqual(engineer);
    expect(await listDevinSkills(qaRole)).toEqual(qa);

    const changed = role(engineeringRole.agentId, reviewV2, [reviewV2]);
    const updated = await syncDevinSkills(changed, [reviewV2.key]);
    const updatedReview = listEntry(updated, reviewV2.key);
    expect(updatedReview).toMatchObject({ state: "installed", sourcePath: reviewV2.source, versionId: "v2" });
    expect(updatedReview.targetPath).not.toBe(qaReview.targetPath);
    expect(await readInstalled(oldReview.targetPath!)).toBe("Review V1");
    expect(await readInstalled(updatedReview.targetPath!)).toBe("Review V2");

    const cleared = role(engineeringRole.agentId, reviewV2, []);
    const clearedSnapshot = await syncDevinSkills(cleared, []);
    expect(clearedSnapshot.desiredSkills).toEqual([operational.key]);
    expect(listEntry(clearedSnapshot, reviewV2.key)).toMatchObject({ state: "available", targetPath: null });
    expect(await fs.readdir(path.dirname(listEntry(clearedSnapshot, operational.key).targetPath!))).toEqual(["paperclip"]);
    expect(await listDevinSkills(cleared)).toEqual(clearedSnapshot);
    expect(await listDevinSkills(qaRole)).toEqual(qa);
    expect(await readInstalled(qaReview.targetPath!)).toBe("Review V2");
    expect(await fs.readdir(path.dirname(personal.source))).toEqual(["personal"]);
    expect(await fs.readdir(path.dirname(projectSkill.source))).toEqual(["project"]);
    expect(await readInstalled(personal.source)).toBe("Personal");
    expect(await readInstalled(projectSkill.source)).toBe("Project");
  } finally {
    vi.unstubAllEnvs();
    await fs.rm(root, { recursive: true, force: true });
  }
});
