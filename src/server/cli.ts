#!/usr/bin/env node

import { getArcaneAgentsPaths } from "./config/loadConfig";
import { runConfig } from "./cli/commands/config";
import { runDoctor } from "./cli/commands/doctor";
import { runInit } from "./cli/commands/init";
import { runSessions } from "./cli/commands/sessions";
import { runStatus } from "./cli/commands/status";
import { runSetup } from "./cli/commands/setup";
import { runWhispers, whisperCommands } from "./cli/commands/whispers";
import { runSpawn } from "./cli/commands/spawn";
import { runList, runRead } from "./cli/commands/characters";
import { runSkill } from "./cli/commands/skill";
import { readPackageVersion, resolveAppRoot, setAppRoot } from "./utils/appRoot";

function extractSessionFlag(args: string[]): { sessionName: string | undefined; remainingArgs: string[] } {
  const remaining = [...args];
  let sessionName: string | undefined;

  for (let i = 0; i < remaining.length; i++) {
    // Arguments after "--" belong to a command passed through (spawn), not to us.
    if (remaining[i] === "--") {
      break;
    }

    if (remaining[i] === "--session" || remaining[i] === "-s") {
      const value = remaining[i + 1];
      if (!value || value.startsWith("-")) {
        console.error("[arcane-agents] --session requires a name argument.");
        process.exit(1);
      }
      sessionName = value;
      remaining.splice(i, 2);
      break;
    }

    const eqMatch = remaining[i].match(/^(?:--session|-s)=(.+)$/);
    if (eqMatch) {
      sessionName = eqMatch[1];
      remaining.splice(i, 1);
      break;
    }
  }

  if (sessionName !== undefined && !/^[a-zA-Z0-9_-]+$/.test(sessionName)) {
    console.error("[arcane-agents] session name must only contain letters, digits, hyphens, and underscores.");
    process.exit(1);
  }

  return { sessionName, remainingArgs: remaining };
}

async function runCli(): Promise<number> {
  setAppRoot(resolveAppRoot());

  const { sessionName, remainingArgs: args } = extractSessionFlag(process.argv.slice(2));
  const firstArg = args[0];

  if (firstArg === "--help" || firstArg === "-h") {
    printHelp();
    return 0;
  }

  if (firstArg === "--version" || firstArg === "-v") {
    printVersion();
    return 0;
  }

  const [command = "start", ...commandArgs] = args;
  switch (command) {
    case "start":
      return (await import("./cli/commands/start")).runStart(sessionName);
    case "init":
      return runInit(commandArgs);
    case "setup":
      return runSetup(commandArgs);
    case "config":
      return runConfig(commandArgs);
    case "doctor":
      return await runDoctor();
    case "sessions":
      return runSessions(commandArgs);
    case "status":
      return runStatus(commandArgs, sessionName);
    case "spawn":
      return runSpawn(commandArgs, sessionName);
    case "list":
      return runList(commandArgs, sessionName);
    case "read":
      return runRead(commandArgs, sessionName);
    case "skill":
      return runSkill(commandArgs);
    case "whisper":
    case "inbox":
    case "history":
    case "wait":
    case "reply":
    case "whisper-hook":
      return runWhispers(command, commandArgs, sessionName);
    case "help":
      printHelp();
      return 0;
    case "version":
      printVersion();
      return 0;
    default:
      console.error(`[arcane-agents] unknown command '${command}'.`);
      printHelp();
      return 1;
  }
}

function printHelp(): void {
  const paths = getArcaneAgentsPaths();

  console.log(`Arcane Agents CLI

Usage:
  arcane-agents [start] [--session <name>]
  arcane-agents init [--force]
  arcane-agents setup
  arcane-agents config [path|show|edit]
  arcane-agents sessions [list|delete <name>]
  arcane-agents status learn-prompt <worker> [options]
  arcane-agents spawn --project <id> --runtime <id> [options] [-- <command...>]
  arcane-agents list [characters|projects|runtimes] [--json]
  arcane-agents read <character> [--lines <count>]
  arcane-agents skill [install]
  arcane-agents doctor
  arcane-agents --help
  arcane-agents --version

Commands:
  start      Start the Arcane Agents server
  init       Write ~/.config/arcane-agents/config.yaml from config.example.yaml
  setup      Guided first-run setup for tmux, config, and dependency checks
  config     Print, show, or edit config files
  sessions   List or delete named sessions
  status     Inspect or calibrate worker status detection
  spawn      Create a Character on the running server, optionally with a prompt
  list       List Characters, or the projects and runtimes you can spawn
  read       Print the end of a Character's Terminal
  skill      Print the guide for AI agents, or install it as a skill
  doctor     Check dependencies and runtime command availability
  help       Show this help message
  version    Print CLI version

${whisperCommands}
  arcane-agents whisper --help                  See examples, stdin, and read behaviour

Options:
  --session <name>, -s <name>
             Run with a named session (separate DB and tmux session).
             Default session uses the standard paths for backwards compatibility.

Config paths:
  primary: ${paths.configPath}
  local override: ${paths.localOverridePath}
`);
}

function printVersion(): void {
  console.log(readPackageVersion());
}

void runCli()
  .then((exitCode) => {
    if (exitCode !== 0) {
      process.exitCode = exitCode;
    }
  })
  .catch((error: unknown) => {
    console.error("[arcane-agents] fatal startup error", error);
    process.exitCode = 1;
  });
