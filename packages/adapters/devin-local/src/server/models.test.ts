import { access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { inspectAgentModels } from "acpx/runtime";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { models } from "../index.js";
import { runDevinMetadata } from "./command.js";

vi.mock("acpx/runtime", async (importOriginal) => ({
  ...await importOriginal<typeof import("acpx/runtime")>(),
  inspectAgentModels: vi.fn(),
}));

const inspect = vi.mocked(inspectAgentModels);

beforeEach(() => {
  vi.resetModules();
  inspect.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it("uses Devin's advertised ACP choices and cleans up the discovery directory", async () => {
  vi.stubEnv("PAPERCLIP_AGENT_JWT_SECRET", "fixture-only");
  inspect.mockImplementationOnce(async ({ cwd }) => {
    await access(cwd);
    expect(dirname(cwd)).toBe(tmpdir());
    return {
      availableModelIds: ["adaptive", "claude-5-fable-medium", "adaptive"],
      availableModels: [{ modelId: "adaptive", name: "Adaptive" }],
    };
  });
  const { listDevinModels } = await import("./models.js");

  await expect(listDevinModels()).resolves.toEqual([
    { id: "adaptive", label: "Adaptive" },
    { id: "claude-5-fable-medium", label: "claude-5-fable-medium" },
  ]);
  expect(inspect).toHaveBeenCalledExactlyOnceWith({
    agentCommand: ["devin", "acp", "--process-model", "in-process"],
    cwd: expect.any(String),
    agentProcessEnvAllow: expect.arrayContaining(["PATH"]),
    timeoutMs: 5_000,
  });
  expect(inspect.mock.calls[0]![0].agentProcessEnvAllow).not.toContain("PAPERCLIP_AGENT_JWT_SECRET");
  await expect(access(inspect.mock.calls[0]![0].cwd)).rejects.toMatchObject({ code: "ENOENT" });
});

it("shares discovery between callers, refreshes on demand, and expires cached choices", async () => {
  const now = vi.spyOn(Date, "now");
  now.mockReturnValue(1_000);
  inspect
    .mockResolvedValueOnce({ availableModelIds: ["adaptive"] })
    .mockResolvedValueOnce({ availableModelIds: ["claude-5-fable-medium"] })
    .mockResolvedValueOnce({ availableModelIds: ["claude-fable-5-1-medium"] });
  const { listDevinModels, refreshDevinModels } = await import("./models.js");

  const first = listDevinModels();
  expect(listDevinModels()).toBe(first);
  await expect(first).resolves.toEqual([{ id: "adaptive", label: "adaptive" }]);
  await expect(listDevinModels()).resolves.toEqual(await first);
  expect(inspect).toHaveBeenCalledTimes(1);

  const refreshed = refreshDevinModels();
  expect(refreshDevinModels()).toBe(refreshed);
  expect(listDevinModels()).toBe(refreshed);
  await expect(refreshed).resolves.toEqual([{ id: "claude-5-fable-medium", label: "claude-5-fable-medium" }]);
  await expect(listDevinModels()).resolves.toEqual(await refreshed);
  expect(inspect).toHaveBeenCalledTimes(2);

  now.mockReturnValue(61_000);
  await expect(listDevinModels()).resolves.toEqual([{ id: "claude-fable-5-1-medium", label: "claude-fable-5-1-medium" }]);
  expect(inspect).toHaveBeenCalledTimes(3);
});

it("uses the five built-in models when ACP is unavailable", async () => {
  inspect
    .mockResolvedValueOnce({ availableModelIds: ["adaptive"] })
    .mockRejectedValueOnce(new Error("private local login details"))
    .mockResolvedValueOnce({ availableModelIds: [] });
  const { listDevinModels, refreshDevinModels } = await import("./models.js");

  await expect(listDevinModels()).resolves.toHaveLength(1);
  await expect(refreshDevinModels()).resolves.toEqual(models);
  await expect(listDevinModels()).resolves.toEqual(models);
  await expect(refreshDevinModels()).resolves.toEqual(models);
  expect(inspect).toHaveBeenCalledTimes(3);
  await expect(access(inspect.mock.calls[1]![0].cwd)).rejects.toMatchObject({ code: "ENOENT" });
});


it("keeps unrelated server settings out of the readiness process", async () => {
  vi.stubEnv("DEVIN_TEST_SERVER_ONLY", "fixture");
  const presence = await runDevinMetadata(process.execPath, [
    "-p", 'JSON.stringify([Boolean(process.env.PATH), Boolean(process.env.DEVIN_TEST_SERVER_ONLY)])',
  ]);
  expect(JSON.parse(presence)).toEqual([true, false]);
});
