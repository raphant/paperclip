import { fileURLToPath } from "node:url";
import type { AdapterSkillContext, AdapterSkillSnapshot } from "@paperclipai/adapter-utils";
import { prepareDevinSkillWorkspace } from "@paperclipai/adapter-utils/devin-skills";
import { buildRuntimeMountedSkillSnapshot } from "@paperclipai/adapter-utils/server-utils";
import { type } from "../index.js";

const moduleDir = fileURLToPath(new URL(".", import.meta.url));

async function buildDevinSkillSnapshot(
  ctx: AdapterSkillContext,
  desiredSkills?: string[],
): Promise<AdapterSkillSnapshot> {
  const workspace = await prepareDevinSkillWorkspace({
    ...ctx,
    moduleDir,
    desiredSkills,
    stage: desiredSkills !== undefined,
  });
  const snapshot = buildRuntimeMountedSkillSnapshot({
    adapterType: type,
    availableEntries: workspace.availableEntries,
    desiredSkills: workspace.desiredSkills,
    configuredDetail: "Paperclip prepares this skill in the agent's Devin workspace at the next run.",
  });
  return {
    ...snapshot,
    mode: "persistent",
    entries: snapshot.entries.map((entry) => {
      const targetPath = workspace.mountedPaths.get(entry.key);
      return targetPath ? {
        ...entry,
        state: "installed",
        targetPath,
        locationLabel: "Paperclip-managed Devin skill workspace",
        detail: null,
      } : entry;
    }),
  };
}

export async function listDevinSkills(ctx: AdapterSkillContext): Promise<AdapterSkillSnapshot> {
  return buildDevinSkillSnapshot(ctx);
}

export async function syncDevinSkills(ctx: AdapterSkillContext, desiredSkills: string[]): Promise<AdapterSkillSnapshot> {
  return buildDevinSkillSnapshot(ctx, desiredSkills);
}
