import type { WhisperSummary } from "./whispers";

export type WorkerStatus = "idle" | "working" | "attention" | "error" | "stopped";

export type MovementMode = "hold" | "wander";

export type ActivityTool =
  | "read"
  | "edit"
  | "write"
  | "bash"
  | "grep"
  | "glob"
  | "task"
  | "todo"
  | "web"
  | "terminal"
  | "unknown";

export type ConfigurableWorkerStatus = Exclude<WorkerStatus, "stopped">;

/** Every agent CLI Arcane recognises, in the order they are tried. See docs/adding-a-runtime.md. */
export const agentRuntimeIds = ["claude", "opencode", "codex", "omp", "antigravity"] as const;
export type AgentRuntimeId = (typeof agentRuntimeIds)[number];

export interface PromptSignature {
  id: string;
  runtime: AgentRuntimeId;
  all: string[];
}

export interface StatusRuleMatch {
  displayName?: string;
  projectId?: string;
  runtimeId?: string;
  command?: string;
  lastLine?: string;
}

export type StatusRuleOutcome =
  | {
      status: "idle";
      activityText?: never;
      activityTool?: never;
    }
  | {
      status: Exclude<ConfigurableWorkerStatus, "idle">;
      activityText?: string;
      activityTool?: ActivityTool;
    };

export interface StatusRule {
  id: string;
  match: StatusRuleMatch;
  set: StatusRuleOutcome;
}

export type AvatarType = string;

export interface ProjectConfig {
  path: string;
  shortName: string;
  label?: string;
  source?: "config" | "discovered";
}

export interface RuntimeConfig {
  command: string[];
  label: string;
  freshnessWindowMs?: number;
}

export interface ShortcutConfig {
  label: string;
  project: string;
  runtime: string;
  command?: string[];
  avatar?: AvatarType;
  hotkeys?: string[];
}

export interface DiscoveryRule {
  name: string;
  type: "worktrees" | "directories" | "glob";
  path: string;
  match?: string;
  exclude?: string[];
  maxDepth?: number;
}

export interface ResolvedConfig {
  projects: Record<string, ProjectConfig>;
  runtimes: Record<string, RuntimeConfig>;
  shortcuts: ShortcutConfig[];
  discovery: DiscoveryRule[];
  keybindings: {
    leaveTerminalFocus: string[];
  };
  avatars: {
    disabled: AvatarType[];
  };
  /** Which map to show: the name of `assets/maps/<map>.json`. */
  map: string;
  audio: {
    enableSound: boolean;
  };
  status: {
    interactiveCommands: string[];
    rules: StatusRule[];
    promptSignatures: PromptSignature[];
  };
  backend: {
    tmux: {
      socketName: string;
      sessionName: string;
      pollIntervalMs: number;
    };
  };
  terminal: {
    /** Opens a terminal window; the command to run in it is appended. */
    externalCommand: string[];
  };
  whispers: {
    /** False keeps every Whisper in the inbox, so no message can start a model turn. */
    directDelivery: boolean;
  };
  server: {
    host: string;
    port: number;
    allowedHosts: string[];
  };
}

export interface TmuxRef {
  session: string;
  window: string;
  pane: string;
}

export interface WorkerPosition {
  x: number;
  y: number;
}

export interface Worker {
  id: string;
  name: string;
  displayName?: string;
  projectId: string;
  projectPath: string;
  runtimeId: string;
  runtimeLabel: string;
  command: string[];
  status: WorkerStatus;
  activityText?: string;
  activityTool?: ActivityTool;
  activityPath?: string;
  avatarType: AvatarType;
  movementMode: MovementMode;
  silenced: boolean;
  position: WorkerPosition;
  tmuxRef: TmuxRef;
  /** When the server last saw this worker go from working to idle. */
  completedAt?: string;
  /** When someone last opened this worker's terminal after a completion. */
  completionReviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface WorkerSpawnOptions {
  displayName?: string;
  spawnNearWorkerIds?: string[];
  /** Avatar for the new Character; overrides any shortcut Avatar and must be available. */
  avatarType?: AvatarType;
  /** Initial prompt, passed to the runtime command as its final argument. */
  prompt?: string;
}

export type WorkerSpawnInput =
  | ({ shortcutIndex: number } & WorkerSpawnOptions)
  | ({ projectId: string; runtimeId: string; command?: string[] } & WorkerSpawnOptions);

export type WsServerEvent =
  | { type: "init"; workers: Worker[]; config: ResolvedConfig }
  | { type: "whispers"; summary: WhisperSummary }
  | { type: "worker-created"; worker: Worker }
  | { type: "worker-updated"; worker: Worker }
  | { type: "worker-removed"; workerId: string };

export interface BroadcastInputResult {
  requestedCount: number;
  deliveredWorkerIds: string[];
  skippedWorkerIds: string[];
  failed: Array<{
    workerId: string;
    error: string;
  }>;
}

export interface StopWorkerResult {
  workerId: string;
  removed: boolean;
  alreadyStopped: boolean;
}

export interface VoiceLineCatalog {
  avatarType: string;
  files: string[];
}
