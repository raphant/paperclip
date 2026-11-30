import type { AdapterConfigSchema } from "@paperclipai/adapter-utils";
import { DEFAULT_DEVIN_LOCAL_COMMAND, models } from "../index.js";

export function getConfigSchema(): AdapterConfigSchema {
  return {
    fields: [
      { key: "command", label: "Devin CLI command", type: "text", default: DEFAULT_DEVIN_LOCAL_COMMAND },
      { key: "model", label: "Model", type: "combobox", options: models.map(({ id, label }) => ({ value: id, label })) },
      {
        key: "thinkingEffort",
        label: "Thinking level",
        type: "select",
        options: [
          { value: "medium", label: "Medium" },
          { value: "high", label: "High" },
          { value: "max", label: "Max" },
        ],
      },
      { key: "cwd", label: "Working directory", type: "text" },
      { key: "instructionsFilePath", label: "Instructions file", type: "text" },
      { key: "timeoutSec", label: "Run timeout (seconds)", type: "number" },
    ],
  };
}
