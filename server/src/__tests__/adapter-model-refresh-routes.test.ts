import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { models as codexFallbackModels } from "@paperclipai/adapter-codex-local";
import { models as openCodeFallbackModels } from "@paperclipai/adapter-opencode-local";
import type { ServerAdapterModule } from "../adapters/index.js";

vi.mock("acpx/runtime", () => ({
  createAcpRuntime: vi.fn(),
  createAgentRegistry: vi.fn(),
  createRuntimeStore: vi.fn(),
  isAcpRuntimeError: vi.fn(() => false),
}));

const mockAccessService = vi.hoisted(() => ({
  canUser: vi.fn(),
  hasPermission: vi.fn(),
  ensureMembership: vi.fn(),
  setPrincipalPermission: vi.fn(),
}));

const mockCompanySkillService = vi.hoisted(() => ({
  listRuntimeSkillEntries: vi.fn(),
  resolveRequestedSkillKeys: vi.fn(),
}));

const mockSecretService = vi.hoisted(() => ({
  normalizeAdapterConfigForPersistence: vi.fn(async (_companyId: string, config: Record<string, unknown>) => config),
  resolveAdapterConfigForRuntime: vi.fn(async (_companyId: string, config: Record<string, unknown>) => ({ config })),
}));
const mockEnvironmentService = vi.hoisted(() => ({
  getById: vi.fn(),
}));
const mockListOpenCodeModels = vi.hoisted(() => vi.fn());

const mockAgentInstructionsService = vi.hoisted(() => ({
  materializeManagedBundle: vi.fn(),
  getBundle: vi.fn(),
  readFile: vi.fn(),
  updateBundle: vi.fn(),
  writeFile: vi.fn(),
  deleteFile: vi.fn(),
  exportFiles: vi.fn(),
  ensureManagedBundle: vi.fn(),
}));

const mockBudgetService = vi.hoisted(() => ({
  upsertPolicy: vi.fn(),
}));

const mockHeartbeatService = vi.hoisted(() => ({
  cancelActiveForAgent: vi.fn(),
}));

const mockIssueApprovalService = vi.hoisted(() => ({
  linkManyForApproval: vi.fn(),
}));

const mockApprovalService = vi.hoisted(() => ({
  create: vi.fn(),
  getById: vi.fn(),
}));

const mockInstanceSettingsService = vi.hoisted(() => ({
  getGeneral: vi.fn(async () => ({ censorUsernameInLogs: false })),
}));

const mockLogActivity = vi.hoisted(() => vi.fn());

function registerModuleMocks() {
  vi.doMock("@paperclipai/adapter-opencode-local/server", async () => {
    const actual = await vi.importActual<typeof import("@paperclipai/adapter-opencode-local/server")>("@paperclipai/adapter-opencode-local/server");
    return {
      ...actual,
      listOpenCodeModels: mockListOpenCodeModels,
    };
  });

  vi.doMock("../services/index.js", () => ({
    agentService: () => ({
      getById: async (id: string) => ({
        id, companyId: "company-1", adapterType: "codex_local",
        runtimeConfig: { aiConnection: { mode: "responsible_user", provider: "openai", method: "api_key" } },
      }),
    }),
    agentInstructionsService: () => mockAgentInstructionsService,
    accessService: () => mockAccessService,
    approvalService: () => mockApprovalService,
    builtInAgentService: () => ({ ensureCompanyDefaultAgentGrants: vi.fn() }),
    companySkillService: () => mockCompanySkillService,
    budgetService: () => mockBudgetService,
    heartbeatService: () => mockHeartbeatService,
    issueApprovalService: () => mockIssueApprovalService,
    issueService: () => ({}),
    logActivity: mockLogActivity,
    secretService: () => mockSecretService,
    syncInstructionsBundleConfigFromFilePath: vi.fn((_agent, config) => config),
    workspaceOperationService: () => ({}),
  }));

  vi.doMock("../services/instance-settings.js", () => ({
    instanceSettingsService: () => mockInstanceSettingsService,
  }));

  vi.doMock("../services/environments.js", () => ({
    environmentService: () => mockEnvironmentService,
  }));
}

const refreshableAdapterType = "refreshable_adapter_route_test";

async function createApp() {
  const [{ agentRoutes }, { errorHandler }] = await Promise.all([
    vi.importActual<typeof import("../routes/agents.js")>("../routes/agents.js"),
    vi.importActual<typeof import("../middleware/index.js")>("../middleware/index.js"),
  ]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).actor = {
      type: "board",
      userId: "local-board",
      companyIds: ["company-1"],
      source: "local_implicit",
      isInstanceAdmin: false,
    };
    next();
  });
  app.use("/api", agentRoutes({} as any));
  app.use(errorHandler);
  return app;
}

async function requestApp(
  app: express.Express,
  buildRequest: (baseUrl: string) => request.Test,
) {
  const { createServer } = await vi.importActual<typeof import("node:http")>("node:http");
  const server = createServer(app);
  try {
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected HTTP server to listen on a TCP port");
    }
    return await buildRequest(`http://127.0.0.1:${address.port}`);
  } finally {
    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    }
  }
}

async function unregisterTestAdapter(type: string) {
  const { unregisterServerAdapter } = await import("../adapters/index.js");
  unregisterServerAdapter(type);
}

describe("adapter model refresh route", () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.doUnmock("../routes/agents.js");
    vi.doUnmock("../routes/authz.js");
    vi.doUnmock("../middleware/index.js");
    registerModuleMocks();
    vi.clearAllMocks();
    mockCompanySkillService.listRuntimeSkillEntries.mockResolvedValue([]);
    mockCompanySkillService.resolveRequestedSkillKeys.mockResolvedValue([]);
    mockAccessService.canUser.mockResolvedValue(true);
    mockAccessService.hasPermission.mockResolvedValue(true);
    mockAccessService.ensureMembership.mockResolvedValue(undefined);
    mockAccessService.setPrincipalPermission.mockResolvedValue(undefined);
    mockLogActivity.mockResolvedValue(undefined);
    mockEnvironmentService.getById.mockReset();
    mockEnvironmentService.getById.mockResolvedValue(null);
    mockListOpenCodeModels.mockReset();
    mockListOpenCodeModels.mockResolvedValue([{ id: "dynamic-opencode-model", label: "dynamic-opencode-model" }]);
    await unregisterTestAdapter(refreshableAdapterType);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await unregisterTestAdapter(refreshableAdapterType);
  });

  function codexModels(app: express.Express, query = "") {
    return requestApp(app, (url) => request(url).get(`/api/companies/company-1/adapters/codex_local/models${query}`));
  }

  async function mockOpenAiConnection() {
    const connections = await import("../services/ai-connections.js");
    const select = vi.fn().mockResolvedValue({ attribution: { method: "api_key" } });
    vi.spyOn(connections, "aiConnectionService").mockReturnValue({
      select, credential: async () => "managed-key",
    } as any);
    return select;
  }

  it("shares the last successful managed Codex refresh across the company's pickers", async () => {
    await mockOpenAiConnection();
    const fetchModels = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ data: [{ id: "account-model" }] }))
      .mockResolvedValue(new Response(null, { status: 401 }));
    const app = await createApp();
    const refresh = () => codexModels(app, "?agentId=agent-1&refresh=1");
    const result = await refresh();
    expect(result.status).toBe(200);
    expect(fetchModels).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      headers: { Authorization: "Bearer managed-key" },
    }));
    expect(result.body).toContainEqual({ id: "account-model", label: "account-model" });
    expect(result.body).toEqual(expect.arrayContaining(codexFallbackModels));
    expect((await codexModels(app)).body).toEqual(result.body);
    expect((await refresh()).status).toBe(422);
    expect((await codexModels(app, "?agentId=agent-2")).body).toEqual(result.body);
  });

  it("does not use the host key when the agent's OpenAI grant is revoked", async () => {
    const { forbidden } = await import("../errors.js");
    const select = await mockOpenAiConnection();
    select.mockRejectedValueOnce(forbidden("Grant revoked"));
    vi.stubEnv("CODEX_API_KEY", "host-key");
    const fetchModels = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data: [] }));
    const app = await createApp();
    expect((await codexModels(app, "?agentId=agent-1&refresh=1")).status).toBe(403);
    expect(fetchModels).not.toHaveBeenCalled();
  });

  it("rejects missing subscription tokens and bundled CLI output without a fresh catalog", async () => {
    vi.resetModules();
    const { promisify } = await import("node:util");
    const bundled = vi.fn(async () => ({ stdout: JSON.stringify({ models: [{ slug: "bundled", visibility: "list" }] }) }));
    vi.doMock("node:child_process", async (original) => ({
      ...await original<typeof import("node:child_process")>(),
      execFile: Object.assign(vi.fn(), { [promisify.custom]: bundled }),
    }));
    try {
      const { refreshCodexModels } = await import("../adapters/codex-models.js");
      await expect(refreshCodexModels({ method: "subscription", token: "{}" })).rejects.toThrow("Sign in to Codex");
      const token = JSON.stringify({ tokens: { access_token: "test", account_id: "a", id_token: "test" } });
      await expect(refreshCodexModels({ method: "subscription", token })).rejects.toThrow("Could not refresh");
      expect(bundled).toHaveBeenCalledOnce();
    } finally {
      vi.doUnmock("node:child_process");
    }
  });

  it("prefers declared models to discovery and a company's previous refresh", async () => {
    const { refreshAdapterModels } = await import("../adapters/index.js");
    vi.stubEnv("CODEX_API_KEY", "host-key");
    const fetchModels = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data: [{ id: "live" }] }));
    const app = await createApp();
    const live = await codexModels(app, "?refresh=1");
    expect(live.status).toBe(200);
    const declared = [{ id: "gateway", label: "Gateway" }];
    vi.stubEnv("PAPERCLIP_ADAPTER_MODELS", JSON.stringify({ codex_local: declared }));
    expect((await codexModels(app)).body).toEqual(declared);
    expect((await codexModels(app, "?refresh=1")).body).toEqual(declared);
    expect(await refreshAdapterModels("codex_local")).toEqual(declared);
    vi.stubEnv("PAPERCLIP_ADAPTER_MODELS", "");
    expect((await codexModels(app)).body).toEqual(live.body);
    expect(fetchModels).toHaveBeenCalledOnce();
  });

  it("dispatches Codex refresh to a registered replacement", async () => {
    const { registerServerAdapter, requireServerAdapter } = await import("../adapters/index.js");
    const models = [{ id: "plugin-codex", label: "Plugin" }];
    registerServerAdapter({ ...requireServerAdapter("codex_local"), refreshModels: async () => models });
    try {
      const app = await createApp();
      expect((await codexModels(app, "?refresh=1")).body).toEqual(models);
      expect((await codexModels(app)).body).toEqual(models);
    } finally {
      await unregisterTestAdapter("codex_local");
    }
  });

  it("uses refreshModels when refresh=1 is requested", async () => {
    const listModels = vi.fn(async () => [{ id: "stale-model", label: "stale-model" }]);
    const refreshModels = vi.fn(async () => [{ id: "fresh-model", label: "fresh-model" }]);
    const { registerServerAdapter } = await import("../adapters/index.js");
    const adapter: ServerAdapterModule = {
      type: refreshableAdapterType,
      execute: async () => ({ exitCode: 0, signal: null, timedOut: false }),
      testEnvironment: async () => ({
        adapterType: refreshableAdapterType,
        status: "pass",
        checks: [],
        testedAt: new Date(0).toISOString(),
      }),
      listModels,
      refreshModels,
    };
    registerServerAdapter(adapter);

    const app = await createApp();
    const res = await requestApp(app, (baseUrl) =>
      request(baseUrl).get(`/api/companies/company-1/adapters/${refreshableAdapterType}/models?refresh=1`),
    );

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual([{ id: "fresh-model", label: "fresh-model" }]);
    expect(refreshModels).toHaveBeenCalledTimes(1);
    expect(listModels).not.toHaveBeenCalled();
  });

  it("skips OpenCode model discovery for non-local environments", async () => {
    mockEnvironmentService.getById.mockResolvedValue({
      id: "env-1",
      companyId: "company-1",
      name: "Remote SSH",
      driver: "ssh",
      config: {},
    });

    const app = await createApp();
    const res = await requestApp(app, (baseUrl) =>
      request(baseUrl).get("/api/companies/company-1/adapters/opencode_local/models?environmentId=env-1"),
    );

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual(openCodeFallbackModels);
    expect(mockListOpenCodeModels).not.toHaveBeenCalled();
  });

  it("keeps OpenCode model discovery enabled for local environments", async () => {
    mockEnvironmentService.getById.mockResolvedValue({
      id: "env-1",
      companyId: "company-1",
      name: "Local",
      driver: "local",
      config: {},
    });

    const app = await createApp();
    const res = await requestApp(app, (baseUrl) =>
      request(baseUrl).get("/api/companies/company-1/adapters/opencode_local/models?environmentId=env-1"),
    );

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual([{ id: "dynamic-opencode-model", label: "dynamic-opencode-model" }]);
    expect(mockListOpenCodeModels).toHaveBeenCalledTimes(1);
  });
});
