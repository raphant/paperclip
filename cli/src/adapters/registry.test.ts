import { printAcpxStreamEvent } from "@paperclipai/adapter-utils/acpx-engine/cli";
import { expect, it } from "vitest";
import { getCLIAdapter } from "./registry.js";

it("formats Devin CLI run output with the shared ACP formatter", () => {
  expect(getCLIAdapter("devin_local")).toEqual({
    type: "devin_local",
    formatStdoutEvent: printAcpxStreamEvent,
  });
});
