import type { UIAdapterModule } from "../types";
import { buildDevinLocalConfig, parseDevinStdoutLine } from "@paperclipai/adapter-devin-local/ui";
import { DevinLocalConfigFields } from "./config-fields";

export const devinLocalUIAdapter: UIAdapterModule = {
  type: "devin_local",
  label: "Devin CLI",
  parseStdoutLine: parseDevinStdoutLine,
  ConfigFields: DevinLocalConfigFields,
  buildAdapterConfig: buildDevinLocalConfig,
};
