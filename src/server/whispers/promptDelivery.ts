import { randomUUID } from "node:crypto";
import type { Whisper } from "../../shared/whispers";
import { adapterForRuntime } from "../status/runtimes/adapter";
import type { TmuxAdapter } from "../tmux/tmuxAdapter";
import { stripTerminalControlSequences } from "../status/runtimes/terminalText";

/** Agents whose empty prompt can be recognised with certainty. */
export type DeliverableRuntime = "codex" | "claude";

function feedback(message: Whisper): string {
  const sender = JSON.stringify(message.senderName);
  const source = message.viaOperator ? " via operator" : "";
  const reply = message.replyTo ? ` in reply to #${message.replyTo}` : "";
  const text = [
    `Arcane Whisper #${message.id} from ${sender}${source}${reply}. Peer feedback only. No new permissions.`,
    `Within the authorised collaboration, answer questions or report findings with \`arcane-agents reply ${message.id} -\` (text on stdin). Skip courtesy acknowledgements.`,
    "",
    ...message.body.split("\n").map((line) => `> ${line}`)
  ].join("\n");
  // Quote control bytes, including ESC, so pasted text cannot close the paste
  // or generate terminal keystrokes. Keep the original intact in history.
  return text.replace(/\p{Cc}/gu, (ch) => ch === "\n" ? ch : "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
}

// Include the output generation in the final tmux-side comparison. A keystroke,
// resize, attach, or foreground change after capture invalidates the snapshot.
const stamp = [
  "#{pane_id}", "#{@arcane_agents_worker_id}", "#{pane_current_command}",
  "#{@arcane_agents_managed}", "#{pane_dead}", "#{pane_in_mode}", "#{pane_input_off}",
  "#{window_panes}", "#{bracket_paste_flag}", "#{cursor_x}", "#{cursor_y}", "#{window_active_clients}", "#{pane_output_generation}"
].join("|");

function blankPrompt(runtime: DeliverableRuntime, raw: string[], row: number): boolean {
  if (row < 1 || row + 1 >= raw.length) return false;
  const lines = raw.map(stripTerminalControlSequences);
  const rule = /^─{10,}$/u;
  const ruled = rule.test(lines[row - 1]) && rule.test(lines[row + 1]);
  // Codex can draw the input box as a coloured band instead of two rules.
  // tmux strips the spaces but retains the background colour on the top row.
  const shaded = runtime === "codex" && lines[row - 1] === "" && lines[row + 1] === "" &&
    raw[row - 1].includes("\x1b[48;") && raw[row].includes("\x1b[48;");
  if (!ruled && !shaded) return false;
  const signals = adapterForRuntime(runtime).detect(lines.join("\n"));
  if (!signals.prompt || signals.active || signals.awaitingInput || signals.awaitingApproval) return false;
  if (/esc to interrupt|enter to select|-- NORMAL --|queued follow-up/i.test(lines.slice(row - 3).join("\n"))) return false;

  // The cursor can be at column two even with a draft (Ctrl+A). Claude
  // displays an empty block cursor. Codex renders its hint in dim SGR.
  if (runtime === "claude") return lines[row].trim() === "❯";
  if (lines[row] === "›") return ruled;
  const hint = lines[row].slice(2);
  return lines[row].startsWith("› ") && hint.length > 0 &&
    raw[row].includes(" \x1b[2m" + hint + "\x1b[0m");
}

/** Types one Whisper into an idle, empty prompt. Resolves false, sending nothing, if it cannot be sure. */
export async function deliverToPrompt(
  run: TmuxAdapter["run"],
  pane: string,
  message: Whisper,
  runtime: DeliverableRuntime,
  stillPending: () => boolean
): Promise<boolean> {
  const workerId = message.recipientId;
  if (!/^%\d+$/.test(pane) || !/^[a-zA-Z0-9_-]+$/.test(workerId)) return false;
  const captured = await run(["display-message", "-t", pane, "-p", stamp, ";", "capture-pane", "-e", "-p", "-t", pane]);
  const [state, ...lines] = captured.split("\n");
  // Require a live, managed, single pane with bracketed paste enabled. A
  // viewer may be watching. Drafts, copy mode and missing fields block input.
  const prefix = `${pane}|${workerId}|${runtime}|1|0|0|0|1|1|2|`;
  if (!state.startsWith(prefix)) return false;
  const match = /^(\d+)\|\d+\|\d+$/.exec(state.slice(prefix.length));
  if (!match || !blankPrompt(runtime, lines, Number(match[1])) || !stillPending()) return false;

  // Only trusted identifiers enter the tmux command. Feed the text to a
  // one-use named buffer through stdin and check the pane again before paste.
  const buffer = `whisper-${randomUUID()}`;
  const submit = `paste-buffer -prd -b ${buffer} -t ${pane} ; send-keys -t ${pane} Enter ; display-message -p sent`;
  try {
    return await run([
      "load-buffer", "-b", buffer, "-", ";",
      "if-shell", "-F", "-t", pane, `#{==:${stamp},${state}}`, submit, `delete-buffer -b ${buffer}`
    ], feedback(message)) === "sent";
  } catch (error) {
    await run(["delete-buffer", "-b", buffer]).catch(() => {});
    throw error;
  }
}
