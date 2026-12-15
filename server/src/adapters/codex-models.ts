import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { ensurePathInEnv } from "@paperclipai/adapter-utils/server-utils";
import { codexHomeDir } from "@paperclipai/adapter-codex-local/server";
import { unprocessable } from "../errors.js";
import type { AdapterModel } from "./types.js";
import { models as codexFallbackModels } from "@paperclipai/adapter-codex-local";
import { readConfigFile } from "../config-file.js";

const OPENAI_MODELS_ENDPOINT = "https://api.openai.com/v1/models";
const OPENAI_MODELS_TIMEOUT_MS = 5000;
const OPENAI_MODELS_CACHE_TTL_MS = 60_000;

let cached: { keyFingerprint: string; expiresAt: number; models: AdapterModel[] } | null = null;

function fingerprint(apiKey: string): string {
  return `${apiKey.length}:${apiKey.slice(-6)}`;
}

function dedupeModels(models: AdapterModel[]): AdapterModel[] {
  const seen = new Set<string>();
  const deduped: AdapterModel[] = [];
  for (const model of models) {
    const id = model.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    deduped.push({ id, label: model.label.trim() || id });
  }
  return deduped;
}

function mergedWithFallback(models: AdapterModel[]): AdapterModel[] {
  return dedupeModels([
    ...models,
    ...codexFallbackModels,
  ]).sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true, sensitivity: "base" }));
}

function resolveOpenAiApiKey(): string | null {
  const envKey = process.env.OPENAI_API_KEY?.trim();
  if (envKey) return envKey;

  const config = readConfigFile();
  if (config?.llm?.provider !== "openai") return null;
  const configKey = config.llm.apiKey?.trim();
  return configKey && configKey.length > 0 ? configKey : null;
}

async function fetchOpenAiModels(apiKey: string): Promise<AdapterModel[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OPENAI_MODELS_TIMEOUT_MS);
  try {
    const response = await fetch(OPENAI_MODELS_ENDPOINT, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
    });
    if (!response.ok) return [];

    const payload = (await response.json()) as { data?: unknown };
    const data = Array.isArray(payload.data) ? payload.data : [];
    const models: AdapterModel[] = [];
    for (const item of data) {
      if (typeof item !== "object" || item === null) continue;
      const id = (item as { id?: unknown }).id;
      if (typeof id !== "string" || id.trim().length === 0) continue;
      models.push({ id, label: id });
    }
    return dedupeModels(models);
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function listCodexModels(): Promise<AdapterModel[]> {
  let apiKey: string | null;
  try {
    apiKey = resolveOpenAiApiKey();
  } catch {
    return dedupeModels(codexFallbackModels);
  }
  const fallback = dedupeModels(codexFallbackModels);
  if (!apiKey) return fallback;

  const now = Date.now();
  const keyFingerprint = fingerprint(apiKey);
  if (cached && cached.keyFingerprint === keyFingerprint && cached.expiresAt > now) {
    return cached.models;
  }

  const fetched = await fetchOpenAiModels(apiKey);
  if (fetched.length > 0) {
    const merged = mergedWithFallback(fetched);
    cached = {
      keyFingerprint,
      expiresAt: now + OPENAI_MODELS_CACHE_TTL_MS,
      models: merged,
    };
    return merged;
  }

  if (cached && cached.keyFingerprint === keyFingerprint && cached.models.length > 0) {
    return cached.models;
  }

  return fallback;
}

async function refreshWithApiKey(apiKey: string): Promise<AdapterModel[]> {
  const models = await fetchOpenAiModels(apiKey);
  if (!models.length) throw unprocessable("OpenAI could not refresh the model list.");
  return mergedWithFallback(models);
}

function parseCodexAuth(raw: string) {
  try {
    return JSON.parse(raw) as {
      OPENAI_API_KEY?: string;
      last_refresh?: string;
      tokens?: { access_token?: string; account_id?: string; id_token?: string };
    };
  } catch {
    return null;
  }
}

export async function refreshCodexModels(
  credential?: { token: string; method: "api_key" | "subscription" },
): Promise<AdapterModel[]> {
  if (credential?.method === "api_key") return refreshWithApiKey(credential.token);
  if (!credential) {
    const apiKey = process.env.CODEX_API_KEY?.trim() || resolveOpenAiApiKey();
    if (apiKey) return refreshWithApiKey(apiKey);
  }

  const raw = credential ? credential.token : await readFile(path.join(codexHomeDir(), "auth.json"), "utf8").catch(() => "");
  const auth = parseCodexAuth(raw);
  if (!credential && typeof auth?.OPENAI_API_KEY === "string" && auth.OPENAI_API_KEY.trim()) {
    return refreshWithApiKey(auth.OPENAI_API_KEY.trim());
  }

  const { access_token, account_id, id_token } = auth?.tokens ?? {};
  if (typeof access_token !== "string" || !access_token.trim() ||
      typeof account_id !== "string" || !account_id.trim() ||
      typeof id_token !== "string" || !id_token.trim()) {
    throw unprocessable("Sign in to Codex before refreshing models.");
  }

  // Codex prints bundled models even offline. Only a fresh account cache proves
  // discovery. The temporary login must never consume a single-use refresh token.
  const login = {
    auth_mode: "chatgpt",
    last_refresh: auth?.last_refresh,
    tokens: { access_token, account_id, id_token, refresh_token: "" },
  };
  try {
    const home = await mkdtemp(path.join(tmpdir(), "paperclip-catalog-"));
    try {
      await writeFile(path.join(home, "auth.json"), JSON.stringify(login), { mode: 0o600 });
      await writeFile(path.join(home, "config.toml"), 'cli_auth_credentials_store = "file"\n');
      await promisify(execFile)("codex", ["debug", "models"], {
        cwd: home,
        timeout: 15_000,
        maxBuffer: 8 * 1024 * 1024,
        env: ensurePathInEnv({ ...process.env, CODEX_HOME: home, OPENAI_API_KEY: undefined, CODEX_API_KEY: undefined }),
      });
      const catalog = JSON.parse(await readFile(path.join(home, "models_cache.json"), "utf8")) as {
        identity: string; models: { slug: string; visibility: string }[];
      };
      const models = catalog.models
        .filter(({ visibility, slug }) => visibility === "list" && typeof slug === "string" && slug.trim())
        .map(({ slug }) => ({ id: slug, label: slug }));
      if (catalog.identity && models.length) return mergedWithFallback(models);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  } catch {
    // Never forward CLI output or account details to the picker.
  }
  throw unprocessable("Could not refresh the Codex model list. Check the connection and Codex login.");
}

export function resetCodexModelsCacheForTests() {
  cached = null;
}
