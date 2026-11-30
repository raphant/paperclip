import { ChoosePathButton } from "../../components/PathInstructionsModal";
import { DraftInput, Field } from "../../components/agent-config-primitives";
import type { AdapterConfigFieldsProps } from "../types";

export function DevinLocalConfigFields({
  section,
  isCreate,
  values,
  set,
  config,
  eff,
  mark,
  hideInstructionsFile,
  managedSandboxOnly,
}: AdapterConfigFieldsProps) {
  if (hideInstructionsFile || managedSandboxOnly || (section && section !== "configuration")) return null;

  return (
    <Field label="Agent instructions file" hint="Absolute path to a Markdown file that Paperclip prepends to the Devin prompt.">
      <div className="flex items-center gap-2">
        <DraftInput
          value={
            isCreate
              ? values!.instructionsFilePath ?? ""
              : eff("adapterConfig", "instructionsFilePath", String(config.instructionsFilePath ?? ""))
          }
          onCommit={(value) =>
            isCreate
              ? set!({ instructionsFilePath: value })
              : mark("adapterConfig", "instructionsFilePath", value || undefined)
          }
          immediate
          className="w-full rounded-md border border-border px-2.5 py-1.5 bg-transparent outline-none text-sm font-mono placeholder:text-muted-foreground/40"
          placeholder="/absolute/path/to/AGENTS.md"
        />
        <ChoosePathButton />
      </div>
    </Field>
  );
}
