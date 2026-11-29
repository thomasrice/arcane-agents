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
// "<mode> · <model> · <effort>" on the right. The right-hand half identifies the
// pane as agy; the left-hand hint says whether a turn is running.
const agyFooterSettings = /·[^·]+·\s*(?:low|medium|high|xhigh|max)$/i;
const agyCancelHint = /^esc to cancel\b/i;
// A live turn draws a Braille spinner line just above the input box:
// "⡿ Generating...", "⣯ Running command... 5s".
const agySpinnerLine = /^[⠀-⣿]\s+\S/;
// Question, permission and folder-trust selectors all end with this hint, e.g.
// "↑/↓ Navigate · enter Select · esc Skip" or "↑/↓ Navigate · enter Confirm".
const agySelectorHint = /^↑\/↓ Navigate · enter \w+/i;

interface AgySignals {
  /** A turn is running: the footer reads "esc to cancel" or a fresh spinner shows. */
  active: boolean;
  /** The footer is visible with no turn running and no selector open. */
  atRest: boolean;
  /** A question, permission or trust selector is waiting for an answer. */
  awaitingInput: boolean;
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
      activityText: signals.active ? extractAgyActivityText(signals.spinnerLine) : undefined,
      activeTask: undefined,
      awaitingInput: signals.awaitingInput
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
  const lines = output
    .split("\n")
    .slice(-agySignalWindowLines)
    .map((line) => normalizeAgyLine(line))
    .filter((line) => line.length > 0);

  const newestIndex = lines.length - 1;
  const footerIndex = findLastMatchingIndex(lines, (line) => agyFooterSettings.test(line));
  const footerIsFresh = footerIndex >= 0 && newestIndex - footerIndex <= agyFreshLineWindow;
  const footer = footerIsFresh ? lines[footerIndex] : undefined;

  const spinnerIndex = findLastMatchingIndex(lines, (line) => agySpinnerLine.test(line));
  const spinnerIsFresh = spinnerIndex >= 0 && newestIndex - spinnerIndex <= agyFreshLineWindow;
  const selectorIndex = findLastMatchingIndex(lines, (line) => agySelectorHint.test(line));
  const selectorIsFresh = selectorIndex >= 0 && newestIndex - selectorIndex <= agyFreshLineWindow;

  // The selector replaces the input box, so while one is open the footer still
  // says "esc to cancel" but nothing is running until it is answered.
  const awaitingInput = selectorIsFresh && selectorIndex > spinnerIndex;
  const active =
    !awaitingInput && (Boolean(footer && agyCancelHint.test(footer)) || (spinnerIsFresh && footer !== undefined));

  return {
    active,
    atRest: footer !== undefined && !active && !awaitingInput,
    awaitingInput,
    spinnerLine: spinnerIsFresh ? lines[spinnerIndex] : undefined
  };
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
