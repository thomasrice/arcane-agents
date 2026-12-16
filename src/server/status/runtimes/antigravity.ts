import type { Worker } from "../../../shared/types";
import type { RuntimeAdapter, RuntimeSignals } from "./adapter";
import { findLastMatchingIndex, stripTerminalControlSequences, truncateWithEllipsis } from "./terminalText";

// Antigravity CLI (`agy`) is Google's agent CLI with its own TUI. Values mirror
// omp's: a long-lived runtime process with the same capture/freshness profile.
const captureLines = 420;
const freshnessWindowMs = 10_000;
const spawnGraceMs = 5_000;

const agySignalWindowLines = 240;
const agyFreshLineWindow = 12;

// The bottom line of every agy screen is a status footer: a hint on the left
// ("? for shortcuts" at rest, "esc to cancel" mid-turn) and
// "<mode> · <model> · <effort>" on the right, followed by live counts while
// anything runs in the background ("· 1 task(s) · /tasks", "· 1 subagent(s)").
// The right-hand half identifies the pane as agy; the left-hand hint says
// whether a turn is running.
const agyFooterSettings = /·[^·]+·\s*(?:none|low|medium|high|xhigh|max)(?:\s*·\s*(?:\d+ (?:task|subagent)\(s\)|\/tasks))*$/i;
const agyCancelHint = /^esc to cancel\b/i;
// Queuing a message mid-turn replaces the whole footer with this hint.
const agyQueuedFooter = /^Press up to edit queued messages$/i;
// A live turn draws a Braille spinner line just above the input box:
// "⡿ Generating...", "⣯ Running command... 5s".
const agySpinnerLine = /^[⠀-⣿]\s+\S/;
// Question, permission and folder-trust selectors all end with this hint, e.g.
// "↑/↓ Navigate · enter Select · esc Skip" or "↑/↓ Navigate · tab Amend · …".
// Menus the user opens (/config, /model, /resume) say "Keyboard: ↑/↓ Navigate"
// instead, so the line start keeps them out.
const agySelectorHint = /^↑\/↓ Navigate · /i;
// The tray between the input box and the footer lists what is still running:
// "● [10:54:05] sleep 40; echo finished running" or "● Agent(self: Name) · …".
const agyTaskRow = /^● \[\d{2}:\d{2}:\d{2}\] (.+) running$/;
const agySubagentRow = /^● Agent\((?:[^:)]*: )?([^)]*)\)/;
const agyRule = /^─{10,}$/;
// Chrome agy draws between the last reply and the input box: notices ("┃ …")
// and the right-aligned "1 artifact · /artifact to review" reminder.
const agyNoticeLine = /^┃|· \/artifact to review$/;

interface AgySignals {
  /** A turn is running: the footer reads "esc to cancel" or a fresh spinner shows. */
  active: boolean;
  /** The footer is visible with no turn running and no selector open. */
  atRest: boolean;
  /** A selector is open, or the finished reply ends by asking a question. */
  awaitingInput: boolean;
  /** At rest, but agy will wake itself when these commands or subagents finish. */
  backgroundWork: string[];
  spinnerLine: string | undefined;
}

export const antigravityAdapter: RuntimeAdapter = {
  id: "antigravity",
  displayName: "Antigravity",
  captureLines,
  freshnessWindowMs,
  spawnGraceMs,
  matches(worker, commandLower, wrappedRuntime) {
    return wrappedRuntime === "antigravity" || isLikelyAntigravitySession(worker, commandLower);
  },
  detect(output): RuntimeSignals {
    const signals = detectAgySignals(output);
    return {
      prompt: signals.atRest,
      active: signals.active,
      activityText: signals.active
        ? extractAgyActivityText(signals.spinnerLine)
        : describeBackgroundWork(signals.backgroundWork),
      activeTask: undefined,
      awaitingInput: signals.awaitingInput,
      backgroundWork: signals.backgroundWork.length > 0
    };
  }
};

const agyTokenMatcher = /\bagy\b/;

export function isLikelyAntigravitySession(worker: Worker, commandLower: string): boolean {
  const runtimeIdLower = worker.runtimeId.toLowerCase();
  if (agyTokenMatcher.test(runtimeIdLower) || runtimeIdLower.includes("antigravity")) {
    return true;
  }

  const runtimeBinary = worker.command[0]?.toLowerCase() ?? "";
  if (agyTokenMatcher.test(runtimeBinary) || runtimeBinary.includes("antigravity")) {
    return true;
  }

  return agyTokenMatcher.test(commandLower) || commandLower.includes("antigravity");
}

function detectAgySignals(output: string): AgySignals {
  const rawLines = output.split("\n").slice(-agySignalWindowLines).map((line) => normalizeAgyLine(line));
  const lines = rawLines.filter((line) => line.length > 0);

  const newestIndex = lines.length - 1;
  const footerIndex = findLastMatchingIndex(lines, (line) => agyFooterSettings.test(line) || agyQueuedFooter.test(line));
  const footerIsFresh = footerIndex >= 0 && newestIndex - footerIndex <= agyFreshLineWindow;
  const footer = footerIsFresh ? lines[footerIndex] : undefined;

  const spinnerIndex = findLastMatchingIndex(lines, (line) => agySpinnerLine.test(line));
  const spinnerIsFresh = spinnerIndex >= 0 && newestIndex - spinnerIndex <= agyFreshLineWindow;
  const selectorIndex = findLastMatchingIndex(lines, (line) => agySelectorHint.test(line));
  const selectorIsFresh = selectorIndex >= 0 && newestIndex - selectorIndex <= agyFreshLineWindow;

  // The selector replaces the input box, so while one is open the footer still
  // says "esc to cancel" but nothing is running until it is answered.
  const selectorOpen = selectorIsFresh && selectorIndex > spinnerIndex;
  const turnHint = footer !== undefined && (agyCancelHint.test(footer) || agyQueuedFooter.test(footer));
  const active = !selectorOpen && (turnHint || (spinnerIsFresh && footer !== undefined));
  const atRest = footer !== undefined && !active && !selectorOpen;

  return {
    active,
    atRest,
    awaitingInput: selectorOpen || (atRest && replyEndsWithQuestion(rawLines)),
    // The footer is agy's very last line; anything below it means agy has exited
    // and the tray is only scrollback.
    backgroundWork: atRest && footerIndex === newestIndex ? readBackgroundWork(lines.slice(0, footerIndex)) : [],
    spinnerLine: spinnerIsFresh ? lines[spinnerIndex] : undefined
  };
}

/** Labels of the tray rows directly above the footer, newest first as drawn. */
function readBackgroundWork(linesAboveFooter: string[]): string[] {
  const labels: string[] = [];
  let index = linesAboveFooter.length - 1;
  while (index >= 0 && !/^[>●]/.test(linesAboveFooter[index] ?? "")) {
    index -= 1;
  }
  for (; index >= 0; index -= 1) {
    const line = linesAboveFooter[index] ?? "";
    const label = line.match(agyTaskRow)?.[1] ?? line.match(agySubagentRow)?.[1];
    if (label === undefined) {
      break;
    }
    labels.unshift(label);
  }
  // The same glyph marks tool rows in the conversation; only rows sitting under
  // the input box's lower rule belong to the tray.
  return agyRule.test(linesAboveFooter[index] ?? "") ? labels : [];
}

/**
 * Whether the paragraph just above the input box is a reply ending in "?".
 * Paragraphs are separated by blank lines, so this needs the unfiltered lines.
 */
function replyEndsWithQuestion(rawLines: string[]): boolean {
  const inputIndex = findLastMatchingIndex(rawLines, (line) => line === ">" || line.startsWith("> "));
  if (inputIndex < 1 || !agyRule.test(rawLines[inputIndex - 1] ?? "")) {
    return false;
  }

  let end = inputIndex - 2;
  while (end >= 0 && (rawLines[end] === "" || agyNoticeLine.test(rawLines[end] ?? ""))) {
    end -= 1;
  }
  if (!/\?[)"'”’*]*$/.test(rawLines[end] ?? "")) {
    return false;
  }

  let start = end;
  while (start > 0 && rawLines[start - 1] !== "") {
    start -= 1;
  }
  // "> …" is the user's own prompt echoed back; "⎿ …" is agy's
  // "Interrupted · What should Antigravity CLI do instead?" marker.
  return !rawLines.slice(start, end + 1).some((line) => /^[>⎿]/.test(line));
}

function describeBackgroundWork(labels: string[]): string | undefined {
  if (labels.length === 0) {
    return undefined;
  }
  return truncateWithEllipsis(labels.length === 1 ? `Waiting on ${labels[0]}` : `Waiting on ${labels.length} background tasks`, 72);
}

function extractAgyActivityText(spinnerLine: string | undefined): string {
  const task = spinnerLine
    ?.replace(/^[⠀-⣿]+\s*/, "")
    .replace(/\s+(?:\d+m\s*)?\d+s$/, "")
    .replace(/\.{3}$|…$/, "")
    .trim();
  return task ? truncateWithEllipsis(task, 72) : "Responding";
}

function normalizeAgyLine(line: string): string {
  return stripTerminalControlSequences(line)
    .replace(/\s+/g, " ")
    .trim();
}
