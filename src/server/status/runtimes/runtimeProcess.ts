import type { AgentRuntimeId } from "../../../shared/types";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const maxProcessTreeDepth = 5;

const wrappedShellCommands = new Set(["bash", "zsh", "sh"]);
const interpreterHostCommands = new Set(["node", "bun", "deno", "python", "python3"]);

export type KnownAgentRuntime = AgentRuntimeId;

export interface AgentRuntimeProcess {
  pid: number;
  runtime: KnownAgentRuntime;
  command: string;
  args: string;
}

/**
 * Resolve the agent runtime backing the pane's foreground command.
 *
 * tmux reports the foreground executable (`bun`, for example), but `pane_pid`
 * remains the shell that launched it. Interpreter commands therefore try the
 * pane's own argv first, then descend from the pane pid when it is still a shell.
 */
export async function resolvePaneAgentRuntimeProcess(
  panePid: number | undefined,
  commandLower: string
): Promise<AgentRuntimeProcess | undefined> {
  if (!panePid) {
    return undefined;
  }

  if (wrappedShellCommands.has(commandLower)) {
    return findAgentRuntimeProcess(panePid);
  }

  if (!interpreterHostCommands.has(commandLower)) {
    return undefined;
  }

  const details = await describeProcess(panePid);
  if (!details) {
    return undefined;
  }

  const runtimeProcess = toAgentRuntimeProcess(panePid, details);
  if (runtimeProcess) {
    return runtimeProcess;
  }

  return wrappedShellCommands.has(details.command.toLowerCase()) ? findAgentRuntimeProcess(panePid) : undefined;
}

export async function findAgentRuntimeProcess(panePid: number): Promise<AgentRuntimeProcess | undefined> {
  return findAgentRuntimeProcessAtDepth(panePid, 0);
}

/**
 * Classify the pane's OWN process (a single `ps` on `panePid`) as a known agent
 * runtime.
 *
 * The wrapped-shell path ({@link findAgentRuntimeProcess}) descends the CHILDREN
 * of a shell pane. When an agent CLI is launched directly, the pane's foreground
 * command is the interpreter that hosts it (`node`/`bun`/`deno`/`python`…) and
 * the pane pid IS that interpreter — there is no shell to descend from, and the
 * bare command name ("node") hides which agent it is. Reading the interpreter's
 * own argv (e.g. `node …/@openai/codex/bin/codex.js` or `node …/claude`) and
 * classifying it recovers the runtime.
 *
 * Returns undefined for a plain interpreter process (a random node/python
 * script), so only genuine agent runtimes produce an AgentRuntimeProcess.
 */
export async function classifyPaneProcess(panePid: number): Promise<AgentRuntimeProcess | undefined> {
  const details = await describeProcess(panePid);
  return details ? toAgentRuntimeProcess(panePid, details) : undefined;
}

function toAgentRuntimeProcess(
  pid: number,
  details: { command: string; args: string }
): AgentRuntimeProcess | undefined {
  const runtime = classifyAgentRuntime(details.command, details.args);
  return runtime ? { pid, runtime, command: details.command, args: details.args } : undefined;
}

async function findAgentRuntimeProcessAtDepth(parentPid: number, depth: number): Promise<AgentRuntimeProcess | undefined> {
  if (depth >= maxProcessTreeDepth) {
    return undefined;
  }

  try {
    const { stdout } = await execFileAsync("pgrep", ["-P", String(parentPid)], {
      maxBuffer: 1024 * 16
    });

    const childPids = stdout
      .trim()
      .split("\n")
      .map((line) => Number.parseInt(line.trim(), 10))
      .filter((pid) => Number.isFinite(pid) && pid > 0);

    for (const childPid of childPids) {
      const details = await describeProcess(childPid);
      if (details) {
        const runtime = classifyAgentRuntime(details.command, details.args);
        if (runtime) {
          return {
            pid: childPid,
            runtime,
            command: details.command,
            args: details.args
          };
        }
      }

      const nestedMatch = await findAgentRuntimeProcessAtDepth(childPid, depth + 1);
      if (nestedMatch) {
        return nestedMatch;
      }
    }
  } catch {
    return undefined;
  }

  return undefined;
}

async function describeProcess(pid: number): Promise<{ command: string; args: string } | undefined> {
  try {
    const { stdout } = await execFileAsync("ps", ["-o", "comm=", "-o", "args=", "-p", String(pid)], {
      maxBuffer: 1024 * 16
    });
    const line = stdout.trim();
    if (!line) {
      return undefined;
    }

    const [command = "", ...argsParts] = line.split(/\s+/);
    return {
      command: command.trim(),
      args: argsParts.join(" ").trim()
    };
  } catch {
    return undefined;
  }
}

function classifyAgentRuntime(command: string, args: string): KnownAgentRuntime | undefined {
  const commandLower = command.trim().toLowerCase();
  const argsLower = args.trim().toLowerCase();
  const commandAndArgs = `${commandLower} ${argsLower}`.trim();

  if (
    commandLower === "claude" ||
    commandAndArgs.includes("/claude") ||
    /\bclaude(?:-code)?\b/.test(commandAndArgs)
  ) {
    return "claude";
  }

  if (commandLower === "opencode" || commandAndArgs.includes("opencode")) {
    return "opencode";
  }

  if (
    commandLower === "codex" ||
    commandAndArgs.includes("@openai/codex") ||
    commandAndArgs.includes("/bin/codex") ||
    /\bcodex\b/.test(commandAndArgs)
  ) {
    return "codex";
  }

  // oh-my-pi ships the `omp` binary; its package/path carries "oh-my-pi".
  if (commandLower === "omp" || commandAndArgs.includes("oh-my-pi") || /\bomp\b/.test(commandAndArgs)) {
    return "omp";
  }

  // Antigravity CLI ships the `agy` binary.
  if (commandLower === "agy" || commandAndArgs.includes("antigravity") || /\bagy\b/.test(commandAndArgs)) {
    return "antigravity";
  }

  return undefined;
}
