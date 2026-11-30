import type { AdapterEnvironmentTestContext, AdapterExecutionContext } from "@paperclipai/adapter-utils";
import { beforeEach, expect, it, vi } from "vitest";

const { runDevinMetadata, executeDevinAcp, createAcpxEngineExecutor } = vi.hoisted(() => {
  const executeDevinAcp = vi.fn();
  return {
    runDevinMetadata: vi.fn(),
    executeDevinAcp,
    createAcpxEngineExecutor: vi.fn(() => executeDevinAcp),
  };
});

vi.mock("./command.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("./command.js")>(),
  runDevinMetadata,
}));
vi.mock("@paperclipai/adapter-utils/acpx-engine/execute", () => ({ createAcpxEngineExecutor }));

import { getConfigSchema, execute, testEnvironment } from "./index.js";
import { buildDevinAcpConfig } from "./acp.js";

const baseContext = {
  companyId: "fixture-company",
  adapterType: "devin_local",
  environmentName: "Fixture host",
  config: {},
} satisfies AdapterEnvironmentTestContext;

const sandbox = { kind: "remote", transport: "sandbox", remoteCwd: "/workspace" } as const;
const enterpriseAuth = [
  "\x1b[32mLogged in (via Devin)\x1b[0m",
  "  File: /fixture/private/credentials.toml",
  "  Name: Alice Example",
  "  Email: alice@example.test",
  "  User ID: user_internal_fixture",
  "  Tier: Devin Enterprise",
  "  Team ID: team_internal_fixture",
  "  Team membership: Approved",
  "  Primary org: Example Company (org_internal_fixture)",
  "  MCP servers: enforced (allowlist: 14 entries, registries: 2)",
  "  Access token: fixture_token",
].join("\n");

beforeEach(() => {
  runDevinMetadata.mockReset();
  executeDevinAcp.mockClear();
});

it("keeps Devin's ACP command, permissions, session behavior and capability settings fixed", async () => {
  const config = {
    agent: "other",
    agentCommand: "raw override",
    mode: "oneshot",
    permissionMode: "dangerous",
    nonInteractivePermissions: "fail",
    warmHandleIdleMs: 99,
    effort: "high",
  };

  expect(buildDevinAcpConfig(config)).toMatchObject({
    agent: "devin",
    agentCommand: "devin acp --process-model in-process",
    mode: "persistent",
    permissionMode: "approve-all",
    nonInteractivePermissions: "deny",
    warmHandleIdleMs: 0,
    effort: "high",
  });
  expect(buildDevinAcpConfig({ command: "/fixture/Devins's CLI/devin" }).agentCommand)
    .toBe(`'/fixture/Devins'"'"'s CLI/devin' acp --process-model in-process`);
  expect(() => buildDevinAcpConfig({ command: "devin --cloud" })).toThrow(/executable name/);
  expect(getConfigSchema().fields.map(({ key }) => key)).not.toContain("agentCommand");

  await execute({ config } as unknown as AdapterExecutionContext);
  expect(createAcpxEngineExecutor).toHaveBeenCalledWith(expect.objectContaining({
    adapterType: "devin_local",
    terminal: false,
    thinkingConfigKey: "thought_level",
  }));
  expect(executeDevinAcp).toHaveBeenCalledWith({ config: buildDevinAcpConfig(config) });
});

it("rejects both readiness and execution before looking for Devin on the host", async () => {
  const remote = { ...baseContext, executionTarget: sandbox, config: { command: "invalid command" } };
  await expect(testEnvironment(remote)).resolves.toMatchObject({
    status: "fail",
    checks: [{ code: "devin_remote_target_unsupported", level: "error" }],
  });
  await expect(execute(remote as unknown as AdapterExecutionContext)).rejects.toThrow("local Paperclip host");
  await expect(execute({
    config: {},
    executionTransport: {
      remoteExecution: { host: "fixture.test", username: "fixture", port: 22, remoteCwd: "/workspace" },
    },
  } as unknown as AdapterExecutionContext)).rejects.toThrow("local Paperclip host");
  expect(runDevinMetadata).not.toHaveBeenCalled();
  expect(executeDevinAcp).not.toHaveBeenCalled();
});

it("reports a verified enterprise account using only validated display fields", async () => {
  runDevinMetadata.mockResolvedValueOnce("devin 3000.15.14 (cfa79668e1a5)\n").mockResolvedValueOnce(enterpriseAuth);
  const result = await testEnvironment({ ...baseContext, config: { cwd: process.cwd() } });
  expect(result.status).toBe("pass");
  expect(result.checks.map(({ message }) => message)).toEqual([
    "Testing Devin CLI on Fixture host.",
    "The configured working directory exists.",
    "Devin CLI 3000.15.14 is installed.",
    "Signed in to Devin CLI as Alice Example (alice@example.test).",
    "Account tier is Devin Enterprise.",
    "Team membership is Approved.",
    "Primary organization is Example Company.",
    "Allowlist enforced (14 entries).",
  ]);
  expect(runDevinMetadata.mock.calls.map(([, args]) => args)).toEqual([["--version"], ["auth", "status"]]);
});

it("distinguishes a personal account without requiring an organization", async () => {
  runDevinMetadata.mockResolvedValueOnce("devin 3000.15.14\n").mockResolvedValueOnce([
    "Logged in (via Devin)",
    "  Name: Bob Example",
    "  Email: bob@example.test",
    "  Tier: Devin Pro",
    "  MCP servers: allowed (no restrictions)",
  ].join("\n"));
  const result = await testEnvironment(baseContext);
  expect(result.status).toBe("pass");
  expect(result.checks.map(({ message }) => message)).toEqual([
    "Testing Devin CLI on Fixture host.",
    "Devin CLI 3000.15.14 is installed.",
    "Signed in to Devin CLI as Bob Example (bob@example.test).",
    "Account tier is Devin Pro.",
    "No allowlist restrictions reported.",
  ]);
});

it("reports a signed-out CLI even if status exits normally", async () => {
  runDevinMetadata.mockResolvedValueOnce("devin 3000.15.14\n").mockResolvedValueOnce("Not logged in.\n");
  await expect(testEnvironment(baseContext)).resolves.toMatchObject({
    status: "fail",
    checks: expect.arrayContaining([expect.objectContaining({ code: "devin_auth_required" })]),
  });
});

it("identifies an enterprise organization when the CLI supplies only its ID", async () => {
  runDevinMetadata.mockResolvedValueOnce("devin 3000.15.14").mockResolvedValueOnce([
    "Logged in (via Devin)",
    "Primary org: org-0123456789abcdef0123456789abcdef",
  ].join("\n"));

  const readiness = await testEnvironment(baseContext);
  expect(readiness.checks).toContainEqual({
    code: "devin_primary_org",
    level: "info",
    message: "Primary organization is org-…89abcdef.",
  });
});

it("keeps probe errors and unexpected account field values out of readiness results", async () => {
  runDevinMetadata.mockResolvedValueOnce("devin 3000.15.14\n").mockResolvedValueOnce([
    "Logged in (via Devin)",
    "Name: /fixture/private/credentials.toml",
    "Email: Bearer fixture_token",
    "Tier: fixture_token",
    "Primary org: https://fixture.test/?key=fixture_token",
    "MCP servers: enforced (allowlist: fixture_token)",
  ].join("\n"));
  const result = await testEnvironment(baseContext);
  expect(result.checks.map(({ message }) => message)).toEqual([
    "Testing Devin CLI on Fixture host.",
    "Devin CLI 3000.15.14 is installed.",
    "Signed in to Devin CLI.",
    "Devin CLI did not report an MCP allowlist.",
  ]);

  runDevinMetadata.mockRejectedValueOnce(new Error("/fixture/private/credentials.toml fixture_token"));
  const failed = await testEnvironment(baseContext);
  expect(failed.status).toBe("fail");
  expect(JSON.stringify(failed)).not.toMatch(/credentials\.toml|fixture_token/);
});
