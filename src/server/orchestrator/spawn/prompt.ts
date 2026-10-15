import fs from "node:fs";
import path from "node:path";
import { getArcaneAgentsPaths } from "../../config/loadConfig";

// The launcher reads the prompt from a file at start-up, so prompt length is not
// bounded by tmux's command-message limit, and passes it after every runtime
// argument (including the --session-id that withClaudeSessionId appends later).
// When the runtime exits the Terminal drops to a login shell instead of closing.
const promptLauncherScript = 'prompt=$(cat -- "$1") && shift && "$@" "$prompt"; exec "${SHELL:-/bin/bash}" -l';

export function withPrompt(
  workerId: string,
  command: string[],
  prompt: string | undefined,
  promptsDir = path.join(getArcaneAgentsPaths().stateDir, "prompts")
): string[] {
  if (prompt === undefined) {
    return [...command];
  }

  fs.mkdirSync(promptsDir, { recursive: true });
  const promptPath = path.join(promptsDir, `${workerId}.md`);
  fs.writeFileSync(promptPath, prompt);
  return ["bash", "-c", promptLauncherScript, "arcane-prompt", promptPath, ...command];
}
