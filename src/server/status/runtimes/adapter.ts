import type { ActivityTool, AgentRuntimeId, Worker } from "../../../shared/types";
import { agentRuntimeIds } from "../../../shared/types";
import { antigravityAdapter } from "./antigravity";
import { claudeAdapter } from "./claude";
import { codexAdapter } from "./codex";
import { genericAdapter } from "./generic";
import { ompAdapter } from "./omp";
import { openCodeAdapter } from "./openCode";

export type RuntimeAdapterId = AgentRuntimeId | "generic";

/**
 * The per-poll signal set a runtime adapter derives from ONE normalisation pass
 * over the captured pane output. Collapses the old per-runtime
 * {claude,openCode,codex}Signals triples into a single shape.
 *
 * `activeTask` is a Claude-only extension (its transcript-independent bullet
 * task summary); every other adapter leaves it undefined.
 */
export interface RuntimeSignals {
  prompt: boolean;
  active: boolean;
  activityText: string | undefined;
  activeTask: string | undefined;
  /** Runtime-native prompt that requires a user response before work can continue. */
  awaitingInput?: boolean;
  /**
   * The parked prompt is specifically a native approval / permission dialog
   * (routes to attention), as opposed to the ordinary at-rest input prompt.
   */
  awaitingApproval?: boolean;
  /**
   * The turn has ended but commands or subagents it started are still running,
   * and the agent resumes by itself when they finish.
   */
  backgroundWork?: boolean;
}

/**
 * One adapter owns everything runtime-specific: how the agent is recognised, how
 * its screen is read, and where it departs from the default status policy. The
 * decision logic (decide.ts) works only from these fields and never names a
 * runtime. Reason codes are derived from the id, for example "codex-prompt-idle".
 */
export interface RuntimeAdapter {
  id: RuntimeAdapterId;
  displayName: string;
  /** Tested against the lowercase runtime id, launch binary and foreground command. */
  namePattern: RegExp | undefined;
  /** Tested against a lowercase "command args" line, to see through shells and interpreters. */
  processPattern: RegExp | undefined;
  captureLines: number;
  freshnessWindowMs: number;
  /** A new worker without active signals reads idle for this long after creation. */
  spawnGraceMs: number | undefined;
  /** The spawn grace ends early once the agent's own process is running. */
  processEndsSpawnGrace?: boolean;
  /** Reason code for an active turn; "<id>-active-signal" unless set. */
  activeReasonCode?: string;
  /** Activity shown for an active turn when the screen offers no better label. */
  activeFallback: { text: string; tool: ActivityTool } | undefined;
  /** Shown while it waits for an answer, when `activityText` describes something else. */
  awaitingInputText?: string;
  /** False when the input prompt stays visible mid-turn, so it cannot prove rest. Default true. */
  promptProvesIdle?: boolean;
  /** False when starting the CLI should not briefly read as working. Default true. */
  launchCountsAsWork?: boolean;
  /** Recognised from screen output only when no other adapter recognises it. */
  sniffLast?: boolean;
  /** Chooses between the previous and next activity labels, to avoid losing detail. */
  preferActivityText?(previous: string | undefined, next: string | undefined): string | undefined;
  detect(output: string): RuntimeSignals;
}

const adaptersById: Record<AgentRuntimeId, RuntimeAdapter> = {
  claude: claudeAdapter,
  opencode: openCodeAdapter,
  codex: codexAdapter,
  omp: ompAdapter,
  antigravity: antigravityAdapter
};

// agentRuntimeIds is in priority order, for a worker more than one adapter matches.
const agentAdapters = agentRuntimeIds.map((id) => adaptersById[id]);
const sniffOrder = [...agentAdapters.filter((a) => !a.sniffLast), ...agentAdapters.filter((a) => a.sniffLast)];

export function adapterForRuntime(id: AgentRuntimeId): RuntimeAdapter {
  return adaptersById[id];
}

export function isAgentRuntimeId(value: string): value is AgentRuntimeId {
  return agentRuntimeIds.some((id) => id === value);
}

/** Whether a worker's configured runtime, launch binary or foreground command names this agent. */
export function isNamedAfter(adapter: RuntimeAdapter, worker: Worker, commandLower: string): boolean {
  const names = [worker.runtimeId.toLowerCase(), worker.command[0]?.toLowerCase() ?? "", commandLower];
  return names.some((name) => adapter.namePattern?.test(name));
}

/** Identify an agent from a process's command and arguments. */
export function classifyAgentRuntime(command: string, args: string): AgentRuntimeId | undefined {
  const line = `${command.trim()} ${args.trim()}`.trim().toLowerCase();
  return agentRuntimeIds.find((id) => adaptersById[id].processPattern?.test(line));
}

/**
 * Resolve the single adapter that governs a worker.
 *
 * Definite classification (runtimeId / wrapped process / foreground command)
 * comes first. When `output` is supplied and nothing definite matched, native
 * pane signals are sniffed next. A configured prompt-signature runtime is only
 * the fallback after native signals, so an active harness cannot be reclassified
 * by persistent custom prompt chrome. Capture-time resolution normally omits
 * both `output` and `configuredRuntime`, so it uses definite classification.
 */
export function resolveRuntimeAdapter(
  worker: Worker,
  commandLower: string,
  wrappedRuntime: AgentRuntimeId | undefined,
  output?: string,
  configuredRuntime?: AgentRuntimeId
): RuntimeAdapter {
  const named = agentAdapters.find(
    (adapter) => wrappedRuntime === adapter.id || isNamedAfter(adapter, worker, commandLower)
  );
  if (named) {
    return named;
  }

  const sniffed = output === undefined ? undefined : sniffOrder.find((adapter) => hasRuntimeSignal(adapter.detect(output)));
  if (sniffed) {
    return sniffed;
  }

  return configuredRuntime === undefined ? genericAdapter : adaptersById[configuredRuntime];
}

function hasRuntimeSignal(signals: RuntimeSignals): boolean {
  return signals.prompt || signals.active || Boolean(signals.awaitingInput) || Boolean(signals.awaitingApproval);
}

export { antigravityAdapter, claudeAdapter, codexAdapter, genericAdapter, ompAdapter, openCodeAdapter };
