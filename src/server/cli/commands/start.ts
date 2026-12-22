import { bootstrap } from "../../bootstrapApp";
import { getArcaneAgentsPaths } from "../../config/loadConfig";
import { ensureStarterConfig, type WriteStarterConfigResult } from "../starterConfig";

// Set by an agent's own session. When an agent starts Arcane, every Character would
// otherwise inherit these and could be mistaken for that agent, or use its private channel.
const agentSessionVariables = [
  "AI_AGENT",
  "ARCANE_AGENTS_WORKER_ID",
  "CLAUDECODE",
  "CLAUDE_PID",
  "CLAUDE_CODE_CHILD_NOTES_DIR",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_EXECPATH",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_SSE_PORT",
  "CODEX_SESSION_ID",
  "CODEX_THREAD_ID"
];

function forgetLaunchingAgent(): void {
  for (const name of agentSessionVariables) {
    delete process.env[name];
  }
}

export async function runStart(sessionName?: string): Promise<number> {
  if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = "production";
  }

  forgetLaunchingAgent();

  const paths = getArcaneAgentsPaths(sessionName);
  let configResult: WriteStarterConfigResult;
  try {
    configResult = ensureStarterConfig(paths);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`[arcane-agents] failed to prepare config: ${detail}`);
    return 1;
  }

  if (configResult.outcome === "written") {
    console.log(`[arcane-agents] no config found; wrote starter config to ${paths.configPath}`);
    console.log("[arcane-agents] next: edit it with 'arcane-agents config edit'.");
  }

  await bootstrap(sessionName);
  return 0;
}
