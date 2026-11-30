import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AdapterModel } from "@paperclipai/adapter-utils";
import { inspectAgentModels } from "acpx/runtime";
import { DEFAULT_DEVIN_LOCAL_COMMAND, models } from "../index.js";
import { devinHostEnvironment } from "./command.js";

const MODEL_DISCOVERY_TIMEOUT_MS = 5_000;
const MODEL_CACHE_TTL_MS = 60_000;

let cached: { models: AdapterModel[]; expiresAt: number } | undefined;
let inFlight: Promise<AdapterModel[]> | undefined;

async function discoverDevinModels(): Promise<AdapterModel[]> {
  try {
    await using workspace = await mkdtempDisposable(join(tmpdir(), "paperclip-devin-models-"));
    const menu = await inspectAgentModels({
      agentCommand: [DEFAULT_DEVIN_LOCAL_COMMAND, "acp", "--process-model", "in-process"],
      cwd: workspace.path,
      agentProcessEnvAllow: Object.keys(devinHostEnvironment()),
      timeoutMs: MODEL_DISCOVERY_TIMEOUT_MS,
    });
    if (menu?.availableModelIds.length) {
      const names = new Map(menu.availableModels?.map(({ modelId, name }) => [modelId, name.trim()]));
      return [...new Set(menu.availableModelIds)].map((id) => ({
        id,
        label: names.get(id) || id,
      }));
    }
  } catch {
    // Discovery failures can contain local login details. Return the built-in choices.
  }
  return models;
}

function loadDevinModels(refresh: boolean): Promise<AdapterModel[]> {
  if (inFlight) return inFlight;
  if (!refresh && cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.models);

  inFlight = discoverDevinModels().then((discovered) => {
    cached = { models: discovered, expiresAt: Date.now() + MODEL_CACHE_TTL_MS };
    return discovered;
  }).finally(() => {
    inFlight = undefined;
  });
  return inFlight;
}

export function listDevinModels(): Promise<AdapterModel[]> {
  return loadDevinModels(false);
}

export function refreshDevinModels(): Promise<AdapterModel[]> {
  return loadDevinModels(true);
}
