import type { AdapterExecutionContext, AdapterExecutionResult } from "@paperclipai/adapter-utils";
import { readAdapterExecutionTarget } from "@paperclipai/adapter-utils/execution-target";
import { buildDevinAcpConfig, executeDevinAcp } from "./acp.js";
import { DEVIN_LOCAL_ONLY } from "./command.js";

export async function execute(ctx: AdapterExecutionContext): Promise<AdapterExecutionResult> {
  const target = readAdapterExecutionTarget({
    executionTarget: ctx.executionTarget,
    legacyRemoteExecution: ctx.executionTransport?.remoteExecution,
  });
  if (ctx.executionTarget?.kind === "remote" || target?.kind === "remote") {
    throw new Error(DEVIN_LOCAL_ONLY);
  }
  return executeDevinAcp({ ...ctx, config: buildDevinAcpConfig(ctx.config) });
}
