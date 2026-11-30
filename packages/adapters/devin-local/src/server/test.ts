import os from "node:os";
import { stripVTControlCharacters } from "node:util";
import type {
  AdapterEnvironmentCheck,
  AdapterEnvironmentTestContext,
  AdapterEnvironmentTestResult,
} from "@paperclipai/adapter-utils";
import { asString, ensureAbsoluteDirectory } from "@paperclipai/adapter-utils/server-utils";
import { type } from "../index.js";
import { DEVIN_LOCAL_ONLY_CHECK, INVALID_DEVIN_COMMAND, resolveDevinCommand, runDevinMetadata } from "./command.js";

const ACCOUNT_TIERS = [
  "Devin Enterprise", "Enterprise SaaS", "Enterprise Hybrid", "Enterprise (self-hosted)",
  "Enterprise (self-serve)", "Devin Teams", "Devin Pro", "Devin Max", "Devin Free",
  "Devin Trial", "Enterprise", "Teams", "Pro", "Max", "Free", "Trial", "Personal",
];

function displayName(value: string): string | undefined {
  return /^\p{L}[\p{L}\p{M} .’'-]{0,79}$/u.test(value) &&
    !/[\p{L}\p{M}]{25,}/u.test(value) ? value : undefined;
}

function displayEmail(value: string): string | undefined {
  return value.length <= 254 &&
    /^[a-z0-9][a-z0-9.!#+_%-]{0,63}@(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}$/i.test(value)
    ? value
    : undefined;
}

function organizationName(value: string): string | undefined {
  const name = value.replace(/ +\([^()]+\)$/, "");
  // Some enterprise logins supply only an organization ID. Show a recognizable suffix.
  if (/^org-[a-f0-9]{32}$/i.test(name)) return `org-…${name.slice(-8)}`;
  return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,&’'-]{0,79}$/u.test(name) &&
    !/[\p{L}\p{N}]{25,}/u.test(name) &&
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(name)
    ? name
    : undefined;
}

function mcpAllowlist(value: string): string | undefined {
  const enforced = /^enforced \(allowlist: (\d{1,5}) entr(?:y|ies)(?:, registries: \d{1,5})?\)$/i.exec(value);
  const allowlist = enforced ?? /^allowlist: (\d{1,5}) entr(?:y|ies)$/i.exec(value);
  if (allowlist) {
    const count = Number(allowlist[1]);
    return `Allowlist enforced (${count} ${count === 1 ? "entry" : "entries"}).`;
  }
  if (/^allowed \(no restrictions\)$/i.test(value)) return "No allowlist restrictions reported.";
  if (/^disabled$/i.test(value)) return "MCP servers are disabled.";
  return undefined;
}

export function parseDevinAuthStatus(stdout: string): {
  signedIn: boolean;
  accountVerified: boolean;
  user?: string;
  tier?: string;
  membership?: string;
  organization?: string;
  mcp?: string;
} {
  const lines = stripVTControlCharacters(stdout).split(/\r?\n/).map((line) => line.trim());
  const signedIn = lines.some((line) => /^(?:logged|signed) in(?:[.!]?$|\s*(?:\(via\s|as\s|with\s))/i.test(line)) &&
    !lines.some((line) => /^(?:not (?:logged|signed) in|failed to load credentials)\b/i.test(line));
  if (!signedIn) return { signedIn: false, accountVerified: false };

  const fields = new Map<string, string>();
  for (const line of lines) {
    const field = /^(Name|Email|Tier|Plan|Team membership|Primary org(?:anization)?|MCP servers|MCP allowlist):\s*(.+)$/i.exec(line);
    if (field) fields.set(field[1].toLowerCase(), field[2]);
  }

  const name = displayName(fields.get("name") ?? "");
  const email = displayEmail(fields.get("email") ?? "");
  const user = name && email ? `${name} (${email})` : name ?? email;
  const reportedTier = [fields.get("tier"), fields.get("plan")];
  const tier = ACCOUNT_TIERS.find((supported) =>
    reportedTier.some((value) => value?.toLowerCase() === supported.toLowerCase()));
  const membership = ["Approved", "Pending", "Rejected"].find((status) =>
    fields.get("team membership")?.toLowerCase() === status.toLowerCase());
  const accountVerified = !lines.some((line) =>
    /^(?:account verification failed|failed to verify account membership|failed to fetch from server)\b/i.test(line));

  return {
    signedIn,
    accountVerified,
    user,
    tier,
    membership,
    organization: organizationName(fields.get("primary org") ?? fields.get("primary organization") ?? ""),
    mcp: mcpAllowlist(fields.get("mcp servers") ?? fields.get("mcp allowlist") ?? ""),
  };
}

function result(checks: AdapterEnvironmentCheck[]): AdapterEnvironmentTestResult {
  return {
    adapterType: type,
    status: checks.some(({ level }) => level === "error") ? "fail"
      : checks.some(({ level }) => level === "warn") ? "warn" : "pass",
    checks,
    testedAt: new Date().toISOString(),
  };
}

export async function testEnvironment(ctx: AdapterEnvironmentTestContext): Promise<AdapterEnvironmentTestResult> {
  if (ctx.executionTarget?.kind === "remote") {
    return result([{ ...DEVIN_LOCAL_ONLY_CHECK, level: "error" }]);
  }

  const checks: AdapterEnvironmentCheck[] = [{
    code: "devin_host",
    level: "info",
    message: `Testing Devin CLI on ${ctx.environmentName ?? os.hostname()}.`,
  }];
  const cwd = asString(ctx.config.cwd, "").trim() || undefined;
  let command: string;
  try {
    command = resolveDevinCommand(ctx.config.command);
  } catch {
    checks.push({ code: "devin_command_invalid", level: "error", message: INVALID_DEVIN_COMMAND });
    return result(checks);
  }
  if (cwd) {
    try {
      await ensureAbsoluteDirectory(cwd);
      checks.push({ code: "devin_cwd", level: "info", message: "The configured working directory exists." });
    } catch {
      checks.push({ code: "devin_cwd_invalid", level: "error", message: "Set the working directory to an existing absolute directory on the Paperclip host." });
      return result(checks);
    }
  }

  try {
    const stdout = await runDevinMetadata(command, ["--version"], cwd, ctx.config.env);
    const version = /^\s*(?:devin(?: CLI)?\s+)?(\d{1,6}\.\d{1,6}\.\d{1,6}(?:[-+][a-z0-9.-]{1,24})?)(?: +\([a-f0-9]{7,40}\))?[ \t]*$/im.exec(stripVTControlCharacters(stdout))?.[1];
    if (!version) throw new Error("Unrecognized Devin CLI version.");
    checks.push({ code: "devin_version", level: "info", message: `Devin CLI ${version} is installed.` });
  } catch {
    checks.push({
      code: "devin_version_unavailable",
      level: "error",
      message: "Could not check the Devin CLI version.",
      hint: "Install Devin CLI on the Paperclip host and make it available on PATH.",
    });
    return result(checks);
  }

  let auth: ReturnType<typeof parseDevinAuthStatus>;
  try {
    auth = parseDevinAuthStatus(await runDevinMetadata(command, ["auth", "status"], cwd, ctx.config.env));
  } catch {
    checks.push({ code: "devin_auth_unavailable", level: "error", message: "Could not check Devin CLI sign-in status." });
    return result(checks);
  }
  if (!auth.signedIn) {
    checks.push({
      code: "devin_auth_required",
      level: "error",
      message: "Devin CLI sign-in is required on the Paperclip host.",
      hint: "Run devin auth login as the user who runs Paperclip.",
    });
    return result(checks);
  }

  checks.push({
    code: "devin_signed_in",
    level: "info",
    message: auth.user ? `Signed in to Devin CLI as ${auth.user}.` : "Signed in to Devin CLI.",
  });
  if (!auth.accountVerified) {
    checks.push({ code: "devin_account_unverified", level: "warn", message: "Devin CLI could not verify account details." });
  }
  if (auth.tier) {
    checks.push({ code: "devin_account_tier", level: "info", message: `Account tier is ${auth.tier}.` });
  }
  if (auth.membership) {
    checks.push({
      code: "devin_team_membership",
      level: auth.membership === "Approved" ? "info" : "warn",
      message: `Team membership is ${auth.membership}.`,
    });
  }
  if (auth.organization) {
    checks.push({ code: "devin_primary_org", level: "info", message: `Primary organization is ${auth.organization}.` });
  }
  checks.push({
    code: "devin_mcp_allowlist",
    level: "info",
    message: auth.mcp ?? "Devin CLI did not report an MCP allowlist.",
  });
  return result(checks);
}
