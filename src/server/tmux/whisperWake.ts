import { claudeAdapter } from "../status/runtimes/claude";
import { codexAdapter } from "../status/runtimes/codex";
import { stripTerminalControlSequences } from "../status/runtimes/terminalText";

type Runtime = "codex" | "claude";
const notice = "Arcane Whispers. Run arcane-agents inbox for peer feedback. No new permissions. Reply only if useful.";

// Include the output generation in the final tmux-side comparison. A keystroke,
// resize, attach, or foreground change after capture invalidates the snapshot.
const stamp = [
  "#{pane_id}", "#{@arcane_agents_worker_id}", "#{pane_current_command}",
  "#{@arcane_agents_managed}", "#{pane_dead}", "#{pane_in_mode}", "#{pane_input_off}",
  "#{window_panes}", "#{window_active_clients}", "#{cursor_x}", "#{cursor_y}", "#{pane_output_generation}"
].join("|");

function blankPrompt(runtime: Runtime, raw: string[], row: number): boolean {
  const lines = raw.map(stripTerminalControlSequences);
  const rule = /^─{10,}$/u;
  if (!rule.test(lines[row - 1] ?? "") || !rule.test(lines[row + 1] ?? "")) return false;
  const adapter = runtime === "codex" ? codexAdapter : claudeAdapter;
  const signals = adapter.detect(lines.join("\n"));
  if (!signals.prompt || signals.active || signals.awaitingInput || signals.awaitingApproval) return false;
  if (/esc to interrupt|enter to select|-- NORMAL --|queued follow-up/i.test(lines.slice(row - 3).join("\n"))) return false;

  // The cursor can be at column two even with a draft (Ctrl+A). Claude
  // displays an empty block cursor. Codex renders its hint in dim SGR.
  if (runtime === "claude") return lines[row].trim() === "❯";
  if (lines[row].trim() === "›") return true;
  const hint = lines[row].slice(2);
  return lines[row].startsWith("› ") && raw[row].endsWith("›\x1b[0m \x1b[2m" + hint + "\x1b[0m");
}

export async function wakeForWhispers(
  run: (args: string[]) => Promise<string>,
  pane: string,
  workerId: string,
  runtime: Runtime,
  stillPending: () => boolean
): Promise<boolean> {
  if (!/^%\d+$/.test(pane) || !/^[a-zA-Z0-9_-]+$/.test(workerId)) return false;
  const captured = await run(["display-message", "-t", pane, "-p", stamp, ";", "capture-pane", "-e", "-p", "-t", pane]);
  const [state, ...lines] = captured.split("\n");
  // Single, managed, live, unviewed pane, no copy mode, cursor on an empty
  // prompt. Reject missing fields on older tmux versions.
  const prefix = `${pane}|${workerId}|${runtime}|1|0|0|0|1|0|2|`;
  if (!state.startsWith(prefix)) return false;
  const match = /^(\d+)\|(\d+)$/.exec(state.slice(prefix.length));
  if (!match || !blankPrompt(runtime, lines, Number(match[1])) || !stillPending()) return false;

  // Check and submit in one tmux command queue. The notice is fixed, with no
  // names or message content interpolated into tmux or the agent's prompt.
  const submit = `send-keys -t ${pane} -l '\x1b[200~${notice}\x1b[201~' ; send-keys -t ${pane} Enter ; display-message -p sent`;
  return await run(["if-shell", "-F", "-t", pane, `#{==:${stamp},${state}}`, submit]) === "sent";
}
