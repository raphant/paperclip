import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  hashSkillDirectory,
  isPaperclipSkillSourceMissing,
  materializePaperclipSkillCopy,
  readPaperclipRuntimeSkillEntries,
  resolveLegacyPaperclipDesiredSkillNames,
  resolvePaperclipInstanceRootForAdapter,
  type PaperclipSkillEntry,
} from "./server-utils.js";

const manifestName = ".paperclip-devin-skills.json";
const projectSkillsPath = path.join(".devin", "skills");

function identityHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

async function optionalStat(file: string) {
  return fs.lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  });
}

export async function prepareDevinSkillWorkspace(input: {
  agentId: string;
  companyId: string;
  config: Record<string, unknown>;
  moduleDir: string;
  stage: boolean;
  desiredSkills?: string[];
}) {
  const availableEntries = await readPaperclipRuntimeSkillEntries(input.config, input.moduleDir);
  const selectionConfig = input.desiredSkills === undefined
    ? input.config
    : { paperclipSkillSync: { desiredSkills: input.desiredSkills } };
  const desiredSkills = resolveLegacyPaperclipDesiredSkillNames(selectionConfig, availableEntries);
  const desiredKeys = new Set(desiredSkills);
  const selected: Array<Pick<PaperclipSkillEntry, "key" | "runtimeName" | "source" | "versionId"> & {
    fingerprint: string;
  }> = [];
  const runtimeNames = new Set<string>();
  for (const [index, entry] of availableEntries.entries()) {
    if (!desiredKeys.has(entry.key) || isPaperclipSkillSourceMissing(entry)) continue;
    const source = path.resolve(entry.source);
    const sourceDir = await optionalStat(source);
    const skillFile = sourceDir?.isDirectory() ? await optionalStat(path.join(source, "SKILL.md")) : null;
    if (!skillFile?.isFile()) {
      availableEntries[index] = {
        ...entry,
        sourceStatus: "missing",
        missingDetail: "The selected skill source has no usable SKILL.md.",
      };
      continue;
    }
    const runtimeName = entry.runtimeName.toLowerCase();
    if (runtimeNames.has(runtimeName)) {
      throw new Error(`More than one selected Devin skill uses the directory name "${entry.runtimeName}".`);
    }
    runtimeNames.add(runtimeName);
    selected.push({
      key: entry.key,
      runtimeName: entry.runtimeName,
      source,
      versionId: entry.versionId ?? null,
      fingerprint: await hashSkillDirectory(source),
    });
  }
  selected.sort((left, right) => left.key.localeCompare(right.key));
  const snapshot = { availableEntries, desiredSkills, root: null, mountedPaths: new Map<string, string>() };
  if (!selected.length) return snapshot;

  const manifest = { version: 1, skills: selected };
  const agentDirectory = path.join(
    resolvePaperclipInstanceRootForAdapter(),
    "devin-skill-workspaces",
    identityHash(input.companyId),
    identityHash(input.agentId),
  );
  const root = path.join(agentDirectory, identityHash(manifest));
  if (!(await optionalStat(path.join(root, manifestName)))?.isFile()) {
    if (!input.stage) return snapshot;
    await fs.mkdir(agentDirectory, { recursive: true, mode: 0o700 });
    const staging = await fs.mkdtemp(path.join(agentDirectory, ".staging-"));
    try {
      const skillsHome = path.join(staging, projectSkillsPath);
      await fs.mkdir(skillsHome, { recursive: true });
      for (const skill of selected) {
        const target = path.join(skillsHome, skill.runtimeName);
        await materializePaperclipSkillCopy(skill.source, target);
        if (!(await optionalStat(path.join(target, "SKILL.md")))?.isFile()
          || await hashSkillDirectory(skill.source) !== skill.fingerprint) {
          throw new Error(`Devin skill "${skill.key}" changed while staging it.`);
        }
      }
      await fs.writeFile(path.join(staging, manifestName), JSON.stringify(manifest));
      // Publish the entire workspace at once. A concurrent run can publish the
      // same selection first, and older runs keep their original workspaces.
      try {
        await fs.rename(staging, root);
      } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        if ((code !== "EEXIST" && code !== "ENOTEMPTY")
          || !(await optionalStat(path.join(root, manifestName)))?.isFile()) throw error;
      }
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
  }

  return {
    ...snapshot,
    root,
    mountedPaths: new Map(selected.map((skill) => [
      skill.key, path.join(root, projectSkillsPath, skill.runtimeName),
    ])),
  };
}
