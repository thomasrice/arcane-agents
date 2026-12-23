/**
 * Set by an agent for its own session. When an agent starts Arcane, every Character
 * would otherwise inherit these, and could be mistaken for that agent or use its
 * private channel.
 */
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

/** Clears them from this process, and from a tmux server that an earlier start left running. */
export async function forgetLaunchingAgent(runTmux: (args: string[]) => Promise<string>): Promise<void> {
  for (const name of agentSessionVariables) {
    delete process.env[name];
  }

  const unset = agentSessionVariables.flatMap((name) => ["set-environment", "-gu", name, ";"]).slice(0, -1);
  await runTmux(unset).catch(() => undefined); // No tmux server yet, so nothing to clear.
}
