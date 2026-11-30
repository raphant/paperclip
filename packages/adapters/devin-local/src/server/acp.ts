import { fileURLToPath } from "node:url";
import { createAcpxEngineExecutor } from "@paperclipai/adapter-utils/acpx-engine/execute";
import { shellQuote } from "@paperclipai/adapter-utils/ssh";
import { DEFAULT_DEVIN_LOCAL_COMMAND, type } from "../index.js";
import { resolveDevinCommand } from "./command.js";

export function buildDevinAcpConfig(config: Record<string, unknown>): Record<string, unknown> {
  const command = resolveDevinCommand(config.command);
  const executable = command === DEFAULT_DEVIN_LOCAL_COMMAND ? command : shellQuote(command);
  return {
    ...config,
    agent: "devin",
    agentCommand: `${executable} acp --process-model in-process`,
    mode: "persistent",
    permissionMode: "approve-all",
    nonInteractivePermissions: "deny",
    // Resume the session in a fresh process so every run gets its own API key and run ID.
    warmHandleIdleMs: 0,
  };
}

export const executeDevinAcp = createAcpxEngineExecutor({
  adapterType: type,
  moduleDir: fileURLToPath(new URL(".", import.meta.url)),
  terminal: false,
  thinkingConfigKey: "thought_level",
});
