import type { ResolvedConfig, Worker } from "../../../shared/types";
import { applySessionOverrides, getArcaneAgentsPaths, loadResolvedConfig } from "../../config/loadConfig";
import { resolveWorker } from "../../resolveWorker";
import { stripTerminalControlSequences } from "../../status/runtimes/terminalText";
import { apiBaseUrl, requestServer } from "../serverApi";

const listHelp = `Usage:
  arcane-agents list [characters|projects|runtimes] [--json]

Shows what is on the running Arcane Agents server. Lists Characters by default.
Use the project and runtime IDs with 'arcane-agents spawn'.`;

const readHelp = `Usage:
  arcane-agents read <character> [--lines <count>]

Prints the last lines of a Character's Terminal, given its name or ID (default 100, at most 3000).
Reading does not affect the Character or mark its work as reviewed.`;

export async function runList(args: string[], sessionName: string | undefined): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(listHelp);
    return 0;
  }

  const json = args.includes("--json");
  const [kind = "characters", ...extra] = args.filter((arg) => arg !== "--json");
  if (extra.length > 0 || !["characters", "projects", "runtimes"].includes(kind)) {
    console.error(listHelp);
    return 1;
  }

  return report(async () => {
    const { config, live } = await connectToSession(sessionName);
    if (kind === "characters") {
      const response = await requestServer<{ workers: Worker[] }>(config, "/api/workers");
      const workers = response.workers.map((worker) => ({ ...worker, status: displayStatus(worker) }));
      print(json, workers, workers.map(describeCharacter), "No Characters yet.");
      return;
    }

    if (kind === "projects") {
      const projects = Object.entries(live.projects).map(([id, { path, label }]) => ({ id, path, label }));
      print(json, projects, projects.map(({ id, path }) => [id, path]), "No projects configured.");
    } else {
      const runtimes = Object.entries(live.runtimes).map(([id, { command, label }]) => ({ id, command, label }));
      print(json, runtimes, runtimes.map(({ id, command }) => [id, command.join(" ")]), "No runtimes configured.");
    }
  });
}

export async function runRead(args: string[], sessionName: string | undefined): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(readHelp);
    return 0;
  }

  const linesAt = args.indexOf("--lines");
  const lines = linesAt < 0 ? 100 : Number(args[linesAt + 1]);
  const [query, ...extra] = linesAt < 0 ? args : args.filter((_, index) => index !== linesAt && index !== linesAt + 1);
  if (query === undefined || extra.length > 0 || !Number.isInteger(lines) || lines < 1) {
    console.error(readHelp);
    return 1;
  }

  return report(async () => {
    const { config } = await connectToSession(sessionName);
    const { workers } = await requestServer<{ workers: Worker[] }>(config, "/api/workers");
    const worker = resolveWorker(workers, query);
    const { text } = await requestServer<{ text: string }>(config, `/api/workers/${encodeURIComponent(worker.id)}/text`);
    console.log(stripTerminalControlSequences(text).trimEnd().split("\n").slice(-lines).join("\n"));
  });
}

/**
 * The running server's config, which unlike the file includes discovered projects.
 * Sessions differ only by port, so a named session is checked against what answered.
 */
export async function connectToSession(sessionName: string | undefined): Promise<{ config: ResolvedConfig; live: ResolvedConfig }> {
  const config = applySessionOverrides(loadResolvedConfig(getArcaneAgentsPaths(sessionName)), sessionName);
  const live = await requestServer<ResolvedConfig>(config, "/api/config");
  if (sessionName !== undefined && live.backend.tmux.sessionName !== config.backend.tmux.sessionName) {
    throw new Error(
      `The server at ${apiBaseUrl(config)} is not running session '${sessionName}'. Set ARCANE_AGENTS_API_PORT to that session's port.`
    );
  }
  return { config, live };
}

/** The status shown on the map: a finished Character nobody has looked at is "ready". */
function displayStatus(worker: Worker): string {
  const unreviewed = worker.completedAt !== undefined && worker.completedAt > (worker.completionReviewedAt ?? "");
  return worker.status === "idle" && unreviewed ? "ready" : worker.status;
}

function describeCharacter(worker: Omit<Worker, "status"> & { status: string }): string[] {
  return [worker.id, worker.displayName ?? worker.name, worker.status, worker.projectId, worker.runtimeId, worker.activityText ?? ""];
}

function print(json: boolean, data: unknown, rows: string[][], empty: string): void {
  if (json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }

  const clean = rows.map((row) => row.map((cell) => stripTerminalControlSequences(cell).replace(/\s+/g, " ")));
  const widths = clean[0]?.map((_, column) => Math.max(...clean.map((row) => row[column].length))) ?? [];
  console.log(clean.map((row) => row.map((cell, column) => cell.padEnd(widths[column])).join("  ").trimEnd()).join("\n") || empty);
}

async function report(action: () => Promise<void>): Promise<number> {
  try {
    await action();
    return 0;
  } catch (error) {
    console.error(`[arcane-agents] ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}
