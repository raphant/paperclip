export const type = "devin_local";
export const label = "Devin CLI";
export const DEFAULT_DEVIN_LOCAL_COMMAND = "devin";

export const models = [
  { id: "swe-2-flash-medium", label: "SWE-2 Flash (Medium)" },
  { id: "claude-opus-5-5-medium", label: "Claude Opus 5.5 (Medium)" },
  { id: "claude-sonnet-5-5-medium", label: "Claude Sonnet 5.5 (Medium)" },
  { id: "gpt-6-sol-medium", label: "GPT-6 Sol (Medium)" },
  { id: "gemini-4-carbon-medium", label: "Gemini 4 Carbon (Medium)" },
];

export const agentConfigurationDoc = `# devin_local agent configuration

Devin CLI runs on the Paperclip host and uses that user's existing Devin login.
Run \`devin auth login\` on that host to sign in.

- command: optional Devin CLI executable name or absolute path. Defaults to devin.
- model: optional Devin model ID. Defaults to the model selected by Devin CLI.
- thinkingEffort: optional medium, high, or max.
- cwd: optional absolute working directory. A project workspace can supply this instead.
- instructionsFilePath: optional absolute path to role-specific Markdown instructions.
- Assign skills in Agent Settings. With Beta skills enabled, open the skill in Skill Studio and select the agents using it to pin each agent to a revision.
- timeoutSec: optional run timeout in seconds.
- env: optional environment variables for the local run.
`;
