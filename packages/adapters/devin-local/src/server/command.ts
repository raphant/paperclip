import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { projectAcpxInheritedHostEnvironment } from "@paperclipai/adapter-utils/acpx-engine/execute";
import { asString, ensurePathInEnv, parseObject } from "@paperclipai/adapter-utils/server-utils";
import { DEFAULT_DEVIN_LOCAL_COMMAND } from "../index.js";

const execFileAsync = promisify(execFile);
const METADATA_TIMEOUT_MS = 5_000;
const METADATA_MAX_BYTES = 1024 * 1024;

export const DEVIN_LOCAL_ONLY = "Devin CLI runs only on the local Paperclip host.";
export const DEVIN_LOCAL_ONLY_CHECK = {
  code: "devin_remote_target_unsupported",
  message: DEVIN_LOCAL_ONLY,
};
export const INVALID_DEVIN_COMMAND = "Set the Devin command to an executable name or absolute path.";

export function devinHostEnvironment() {
  return projectAcpxInheritedHostEnvironment(process.env, "devin", true);
}

export function resolveDevinCommand(value: unknown): string {
  const command = asString(value, "").trim() || DEFAULT_DEVIN_LOCAL_COMMAND;
  if (/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(command)) return command;
  if (path.isAbsolute(command) && !/[\x00-\x1f\x7f]/.test(command)) return command;
  throw new Error(INVALID_DEVIN_COMMAND);
}

/** Metadata probes run without a shell or a log sink. The caller selects safe fields from stdout. */
export async function runDevinMetadata(
  command: string,
  args: string[],
  cwd?: string,
  envConfig?: unknown,
): Promise<string> {
  const env = Object.fromEntries(
    Object.entries(parseObject(envConfig)).filter((entry): entry is [string, string] =>
      typeof entry[1] === "string"),
  );
  const { stdout } = await execFileAsync(command, args, {
    cwd,
    env: ensurePathInEnv({ ...devinHostEnvironment(), ...env, NO_COLOR: "1" }),
    encoding: "utf8",
    timeout: METADATA_TIMEOUT_MS,
    maxBuffer: METADATA_MAX_BYTES,
    killSignal: "SIGKILL",
    windowsHide: true,
  });
  return stdout;
}
