import fs from "node:fs";
import type { Worker } from "../../../shared/types";
import { applySessionOverrides, getArcaneAgentsPaths, loadResolvedConfig } from "../../config/loadConfig";
import { apiBaseUrl } from "../serverApi";

interface SpawnArgs {
  project?: string;
  runtime?: string;
  name?: string;
  avatar?: string;
  prompt?: string;
  promptFile?: string;
  command?: string[];
  json: boolean;
}

const valueOptions = {
  "--project": "project",
  "--runtime": "runtime",
  "--name": "name",
  "--avatar": "avatar",
  "--prompt": "prompt",
  "--prompt-file": "promptFile"
} as const satisfies Record<string, keyof SpawnArgs>;

// Creates a Character on the running server, so it appears on the map like one
// spawned from the UI. Prints the new Character and a link that selects it.
export async function runSpawn(args: string[], sessionName: string | undefined): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    printSpawnHelp();
    return 0;
  }

  try {
    const parsed = parseSpawnArgs(args);
    const config = applySessionOverrides(loadResolvedConfig(getArcaneAgentsPaths(sessionName)), sessionName);
    const baseUrl = apiBaseUrl(config);
    const worker = await postSpawn(baseUrl, {
      projectId: parsed.project,
      runtimeId: parsed.runtime,
      command: parsed.command,
      displayName: parsed.name,
      avatarType: parsed.avatar,
      prompt: parsed.promptFile !== undefined ? readPromptFile(parsed.promptFile) : parsed.prompt
    });
    const url = `${baseUrl}/?worker=${encodeURIComponent(worker.id)}`;

    if (parsed.json) {
      console.log(JSON.stringify({ ...worker, url }, null, 2));
    } else {
      console.log(`Spawned ${worker.displayName ?? worker.name} (${worker.id}) as ${worker.avatarType}`);
      console.log(url);
    }
    return 0;
  } catch (error) {
    console.error(`[arcane-agents] ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

function parseSpawnArgs(args: string[]): SpawnArgs & { project: string; runtime: string } {
  const parsed: SpawnArgs = { json: false };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--") {
      parsed.command = args.slice(index + 1);
      if (parsed.command.length === 0) throw new Error("Expected a command after '--'.");
      break;
    }
    if (arg === "--json") {
      parsed.json = true;
      continue;
    }
    if (arg in valueOptions) {
      const value = args[index + 1];
      if (value === undefined || (value.startsWith("--") && value !== "-")) {
        throw new Error(`Missing value for ${arg}.`);
      }
      parsed[valueOptions[arg as keyof typeof valueOptions]] = value;
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument '${arg}'. See 'arcane-agents spawn --help'.`);
  }

  if (!parsed.project || !parsed.runtime) throw new Error("--project and --runtime are required.");
  if (parsed.prompt !== undefined && parsed.promptFile !== undefined) {
    throw new Error("Use either --prompt or --prompt-file, not both.");
  }
  return { ...parsed, project: parsed.project, runtime: parsed.runtime };
}

function readPromptFile(promptFile: string): string {
  return fs.readFileSync(promptFile === "-" ? 0 : promptFile, "utf8");
}

async function postSpawn(baseUrl: string, body: Record<string, unknown>): Promise<Worker> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/workers/spawn`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error(`Could not reach Arcane Agents at ${baseUrl}. Is it running?`);
  }

  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const message = (payload as { error?: string } | undefined)?.error ?? response.statusText;
    throw new Error(`Spawn failed (HTTP ${response.status}): ${message}`);
  }
  return payload as Worker;
}

export function printSpawnHelp(): void {
  console.log(`Usage:
  arcane-agents spawn --project <id> --runtime <id> [options] [-- <command...>]

Creates a Character on the running Arcane Agents server and prints a link to it.

Options:
  --name <name>          Display name for the Character.
  --avatar <avatar>      Avatar to use (a folder name in assets/characters).
  --prompt <text>        Initial prompt, passed to the runtime as its final argument.
  --prompt-file <path>   Read the initial prompt from a file ('-' for stdin).
  --json                 Print the created Character as JSON, with its link.
  -- <command...>        Run this command instead of the runtime's configured one.

When a prompt is given the Terminal stays open as a login shell after the runtime exits.

Example:
  arcane-agents spawn --project personal-assistant --runtime claude \\
    --name Vesper --avatar gothic-witch --prompt-file task.md -- dc --model opus`);
}
