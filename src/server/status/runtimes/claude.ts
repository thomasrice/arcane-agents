import type { RuntimeAdapter, RuntimeSignals } from "./adapter";
import {
  findLastMatchingIndex,
  recentNonEmptyLinesNewestFirst,
  stripTerminalControlSequences,
  truncateWithEllipsis
} from "./terminalText";

const captureLines = 60;
const freshnessWindowMs = 10_000;
const spawnGraceMs = 5_000;

const claudeSignalWindowLines = 120;
const claudePromptFreshLineWindow = 8;
const claudeActiveFreshLineWindow = 12;

interface ClaudeSignals {
  prompt: boolean;
  active: boolean;
  awaitingInput: boolean;
}

export const claudeAdapter: RuntimeAdapter = {
  id: "claude",
  displayName: "Claude",
  captureLines,
  freshnessWindowMs,
  spawnGraceMs,
  namePattern: /claude/,
  processPattern: /\/claude|\bclaude\b/,
  activeReasonCode: "claude-progress-signal",
  // Claude labels its own progress, so there is nothing to fall back to.
  activeFallback: undefined,
  // Its input box stays on screen mid-turn; only a configured signature proves rest.
  promptProvesIdle: false,
  // Its "•" rows look like Codex's, so any other runtime's signal wins a sniff.
  sniffLast: true,
  detect(output): RuntimeSignals {
    const lines = recentClaudeLines(output);
    const signals = detectClaudeSignalsFromLines(lines);
    return {
      prompt: signals.prompt,
      active: signals.active,
      awaitingInput: signals.awaitingInput,
      activityText: extractClaudeRuntimeActivityText(output),
      activeTask: extractClaudeActiveTaskFromLines(lines)
    };
  }
};

function detectClaudeSignalsFromLines(lines: string[]): ClaudeSignals {
  const newestIndex = lines.length - 1;
  const latestPromptIndex = findLastMatchingIndex(lines, isClaudePromptLine);
  const latestProgressIndex = findLastMatchingIndex(lines, isClaudeProgressLine);
  const latestInputPromptIndex = findLastMatchingIndex(lines, isClaudeInputPromptLine);
  // The current Claude UI keeps the input box and mode footer on screen WHILE
  // working, so chrome lines can never gate the active signal (they are always
  // newer than the spinner). Ordering is instead anchored to the last ECHOED
  // command ("❯ <text>"): a live spinner belongs to the turn started by the
  // newest echo; spinner lines above an echo are a previous turn's residue.
  const latestEchoIndex = findLastMatchingIndex(lines, isClaudeEchoedCommandLine);

  return {
    prompt:
      latestPromptIndex >= 0 &&
      newestIndex >= 0 &&
      newestIndex - latestPromptIndex <= claudePromptFreshLineWindow,
    awaitingInput:
      endsWithClaudeDialogFooter(lines) ||
      (latestInputPromptIndex >= 0 && latestInputPromptIndex > Math.max(latestPromptIndex, latestEchoIndex)),
    active:
      latestProgressIndex >= 0 &&
      newestIndex >= 0 &&
      newestIndex - latestProgressIndex <= claudeActiveFreshLineWindow &&
      (latestEchoIndex < 0 || latestProgressIndex >= latestEchoIndex)
  };
}

function isClaudeEchoedCommandLine(line: string): boolean {
  return /^❯\s+\S/u.test(line);
}

function extractClaudeActiveTaskFromLines(lines: string[]): string | undefined {
  const latestPromptIndex = findLastMatchingIndex(lines, isClaudePromptLine);
  const lowerBound = latestPromptIndex >= 0 ? latestPromptIndex : 0;

  for (let index = lines.length - 1; index >= lowerBound; index -= 1) {
    const task = extractClaudeTaskText(lines[index] ?? "");
    if (task) {
      return task;
    }
  }

  return undefined;
}

function isGenericClaudeProgressLabel(text: string): boolean {
  const normalized = text
    .trim()
    .replace(/[.…]+$/, "")
    .toLowerCase();

  return /^(?:whirring|thinking|saut[eé]ed|churned|baked|accomplishing|conversation compacted)\b/.test(normalized);
}

function extractClaudeTaskText(line: string): string | undefined {
  const task = extractClaudeBulletText(line);
  if (!task || isGenericClaudeProgressLabel(task)) {
    return undefined;
  }

  return task;
}

function isClaudeProgressLine(line: string): boolean {
  // Live spinners use the animated glyph set; "•"/"·" bullets are tool/task
  // rows, not spinners, and must not read as live activity on their own.
  const spinnerMatch = line.match(/^(?:\*|✶|✳|✻|✢|✽)\s+(.+?)\s*$/);
  if (!spinnerMatch?.[1]) {
    return false;
  }

  // A thinking/thought parenthetical is live regardless of form.
  if (/\((?:[^)]*(?:thinking|thought\s+for)[^)]*)\)/i.test(line)) {
    return true;
  }

  // "✻ Sautéed for 11m 3s" is a COMPLETED-segment marker the UI leaves in
  // scrollback; the live spinner is the bare label ("✢ Wrangling…",
  // "✻ Waiting for 1 background agent to finish"). Older Claude UIs used
  // ticking duration spinners while live — that variant is retired and its
  // duration form now always reads as completed.
  return !/\bfor\s+\d+[ms]\b/i.test(spinnerMatch[1]);
}

function extractClaudeBulletText(line: string): string | undefined {
  const parentheticalMatch = line.match(/^(?:\*|•|·|✶|✻|✢|✽)\s+(.+?)\s+\((?:[^)]*(?:thinking|thought\s+for)[^)]*)\)\s*$/i);
  const plainProgressMatch = line.match(/^(?:\*|•|·|✶|✻|✢|✽)\s+(.+?)\s*$/);
  return parentheticalMatch?.[1]?.trim() ?? plainProgressMatch?.[1]?.trim();
}

/**
 * The footer of the folder-trust and tool-approval dialogs. An open dialog is always
 * last on screen, and a narrow panel can wrap its footer onto a second line. Anything
 * after it means the dialog is history.
 */
function endsWithClaudeDialogFooter(lines: string[]): boolean {
  const footer = [lines.slice(-1), lines.slice(-2)].map((tail) => tail.join(" "));
  return footer.some((text) => /\b(?:enter to confirm|tab to amend)\b/i.test(text) && /\besc to cancel$/i.test(text)) ||
    footer.some((text) => /^esc to cancel · tab to amend(?: · [\w+ ]+)*$/i.test(text));
}

function isClaudeInputPromptLine(line: string): boolean {
  return /Enter to select.*Esc to cancel/i.test(line);
}

function isClaudePromptLine(line: string): boolean {
  return /^❯$/u.test(line) || /\bbypass permissions\b/i.test(line);
}

function recentClaudeLines(output: string): string[] {
  return output
    .split("\n")
    .map((line) => normalizeClaudeRuntimeLine(line))
    .filter((line) => line.length > 0)
    .slice(-claudeSignalWindowLines);
}

function normalizeClaudeRuntimeLine(line: string): string {
  return stripTerminalControlSequences(line)
    .replace(/\s+/g, " ")
    .trim();
}

function extractClaudeRuntimeActivityText(output: string): string | undefined {
  const linesNewestFirst = recentNonEmptyLinesNewestFirst(output, 100);

  for (const line of linesNewestFirst) {
    const normalized = line.trim();
    const bulletActivity = extractClaudeBulletActivityText(normalized);
    if (bulletActivity) {
      return truncateWithEllipsis(bulletActivity, 72);
    }
  }

  for (const line of linesNewestFirst) {
    const normalized = line.trim();
    if (/^✻\s+.+\bfor\s+\d+s\s*$/i.test(normalized)) {
      return "Thinking";
    }
  }

  return undefined;
}

function extractClaudeBulletActivityText(line: string): string | undefined {
  const bulletMatch = line.match(/^●\s+(.+)$/);
  if (!bulletMatch?.[1]) {
    return undefined;
  }

  let activityText = bulletMatch[1].replace(/\s+/g, " ").trim();
  if (!activityText) {
    return undefined;
  }

  if (/^Bash\(/i.test(activityText)) {
    return undefined;
  }

  activityText = activityText.replace(/\s*\(ctrl\+o to expand\)\s*$/i, "").trim();
  if (!activityText) {
    return undefined;
  }

  const updateMatch = activityText.match(/^Update\((.+)\)$/i);
  if (updateMatch?.[1]) {
    return `Editing ${updateMatch[1].trim()}`;
  }

  return activityText;
}
