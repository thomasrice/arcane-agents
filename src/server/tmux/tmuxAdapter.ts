import { randomUUID } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import type { ResolvedConfig, TmuxRef } from "../../shared/types";
import { conflictError } from "../http/appError";
import type { Whisper } from "../../shared/whispers";
import { detectClipboardCopyCommand } from "../platform/clipboard";
import { findExecutable, shellQuote } from "../platform/shell";
import { wakeForWhispers } from "./whisperWake";

const execFileAsync = promisify(execFile);

interface TmuxConnectionOptions {
  socketName: string;
}

interface FriendlyTmuxDefaultsOptions {
  copyCommand?: string;
}

interface SpawnTmuxInput {
  workerId: string;
  windowName: string;
  projectPath: string;
  command: string[];
  projectId: string;
  runtimeId: string;
  runtimeLabel: string;
}

interface PaneState {
  currentCommand: string;
  isDead: boolean;
  currentPath?: string;
  panePid?: number;
}

interface SendInputOptions {
  submit?: boolean;
}

export interface ManagedWindow {
  window: string;
  pane: string;
  workerId?: string;
  projectId?: string;
  runtimeId?: string;
  runtimeLabel?: string;
  projectPath?: string;
}

export class TmuxAdapter {
  private managedDefaultsConfigured = false;

  constructor(private readonly config: ResolvedConfig["backend"]["tmux"], private readonly arcaneSession = "default") {}

  async spawnWorker(input: SpawnTmuxInput): Promise<TmuxRef> {
    const target = `${this.config.sessionName}:${input.windowName}`;
    const commandLine = input.command.map(shellQuote).join(" ");
    const env = ["-e", `ARCANE_AGENTS_WORKER_ID=${input.workerId}`, "-e", `ARCANE_AGENTS_SESSION=${this.arcaneSession}`];

    if (await this.hasManagedSession()) {
      await this.runTmux([
        "new-window",
        "-d",
        "-t",
        this.config.sessionName,
        "-n",
        input.windowName,
        "-c",
        input.projectPath,
        ...env,
        commandLine
      ]);
    } else {
      this.managedDefaultsConfigured = false;
      await this.runTmux([
        "new-session",
        "-d",
        "-s",
        this.config.sessionName,
        "-n",
        input.windowName,
        "-c",
        input.projectPath,
        ...env,
        commandLine
      ]);
    }

    await this.ensureManagedDefaults();

    await this.setWindowMetadata(target, {
      "@arcane_agents_managed": "1",
      "@arcane_agents_worker_id": input.workerId,
      "@arcane_agents_project_id": input.projectId,
      "@arcane_agents_runtime_id": input.runtimeId,
      "@arcane_agents_runtime_label": input.runtimeLabel,
      "@arcane_agents_project_path": input.projectPath
    });

    const [,, paneOutput] = await Promise.all([
      this.runTmux(["set-option", "-w", "-t", target, "automatic-rename", "off"]),
      this.runTmux(["set-option", "-w", "-t", target, "allow-rename", "off"]),
      this.runTmux(["list-panes", "-t", target, "-F", "#{pane_id}"])
    ]);
    const pane = firstLine(paneOutput);
    if (!pane) {
      throw new Error(`Unable to resolve tmux pane for ${target}.`);
    }

    return {
      session: this.config.sessionName,
      window: input.windowName,
      pane
    };
  }

  async stop(ref: TmuxRef): Promise<void> {
    await this.stopGracefully(ref);
  }

  async ensureManagedDefaults(): Promise<void> {
    if (this.managedDefaultsConfigured) {
      return;
    }

    if (!(await this.hasManagedSession())) {
      return;
    }

    const copyCommand = await detectClipboardCopyCommand();
    for (const command of buildFriendlyTmuxDefaults({ copyCommand })) {
      await this.runTmux(command).catch(() => undefined);
    }

    this.managedDefaultsConfigured = true;
  }

  async windowExists(ref: TmuxRef): Promise<boolean> {
    try {
      await this.runTmux(["has-session", "-t", this.target(ref)]);
      return true;
    } catch {
      return false;
    }
  }

  async listCodexPanes(): Promise<string> {
    return this.runTmux([
      "list-panes", "-s", "-t", this.config.sessionName,
      "-F", "#{pane_id}\t#{@arcane_agents_worker_id}\t#{pane_pid}\t#{pane_title}",
      "-f", "#{&&:#{==:#{pane_current_command},codex},#{@arcane_agents_managed}}"
    ]);
  }

  async listManagedWindows(): Promise<ManagedWindow[]> {
    if (!(await this.hasManagedSession())) {
      return [];
    }

    const output = await this.runTmux([
      "list-panes",
      "-a",
      "-F",
      "#{window_name}\t#{pane_id}\t#{@arcane_agents_managed}\t#{@arcane_agents_worker_id}\t#{@arcane_agents_project_id}\t#{@arcane_agents_runtime_id}\t#{@arcane_agents_runtime_label}\t#{@arcane_agents_project_path}"
    ]);

    const seenWindows = new Set<string>();
    const windows: ManagedWindow[] = [];

    for (const line of output.split("\n")) {
      if (!line.trim()) {
        continue;
      }

      const [window, pane, managedFlag, workerId, projectId, runtimeId, runtimeLabel, projectPath] = line.split("\t");
      if (managedFlag !== "1") {
        continue;
      }

      if (seenWindows.has(window)) {
        continue;
      }

      seenWindows.add(window);
      windows.push({
        window,
        pane,
        workerId: normalizeOption(workerId),
        projectId: normalizeOption(projectId),
        runtimeId: normalizeOption(runtimeId),
        runtimeLabel: normalizeOption(runtimeLabel),
        projectPath: normalizeOption(projectPath)
      });
    }

    return windows;
  }

  async openInExternalTerminal(ref: TmuxRef, [launcher, ...launcherArgs]: string[]): Promise<void> {
    const target = this.target(ref);
    const live = await this.windowExists(ref);
    if (!live) {
      throw new Error(`Cannot open terminal: tmux target '${target}' is not available.`);
    }

    await new Promise<void>((resolve, reject) => {
      const guardCommand = ["tmux", ...buildTmuxAttachArgs(target, this.config)].map(shellQuote).join(" ");
      const child = spawn(
        findExecutable(launcher) ?? launcher,
        [...launcherArgs, "sh", "-lc", guardCommand],
        {
          detached: true,
          stdio: "ignore"
        }
      );

      child.once("error", (error) => {
        const reason = error instanceof Error ? error.message : String(error);
        reject(conflictError(`Failed to launch external terminal with '${launcher}': ${reason}. Set terminal.externalCommand in the config to use another terminal.`, "external_terminal_failed"));
      });

      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
  }

  async sendInput(ref: TmuxRef, text: string, options?: SendInputOptions): Promise<void> {
    const target = this.target(ref);
    const exists = await this.windowExists(ref);
    if (!exists) {
      throw new Error(`Cannot send input: tmux target '${target}' is not available.`);
    }

    const normalizedText = text.replace(/\r\n?/g, "\n");
    if (normalizedText.length > 0) {
      const isMultiline = normalizedText.includes("\n");
      if (isMultiline) {
        await this.runTmux(["send-keys", "-t", target, "-l", "\x1b[200~"]);
        await this.runTmux(["send-keys", "-t", target, "-l", normalizedText]);
        await this.runTmux(["send-keys", "-t", target, "-l", "\x1b[201~"]);
      } else {
        await this.runTmux(["send-keys", "-t", target, "-l", normalizedText]);
      }
    }

    if (options?.submit ?? true) {
      await this.runTmux(["send-keys", "-t", target, "Enter"]);
    }
  }

  async wakeForWhispers(pane: string, message: Whisper, runtime: "claude" | "codex", stillPending: () => boolean): Promise<boolean> {
    return wakeForWhispers((args, input) => this.runTmux(args, input), pane, message, runtime, stillPending);
  }

  async capturePane(ref: TmuxRef, lines = 30): Promise<string> {
    return this.runTmux(["capture-pane", "-t", this.target(ref), "-p", "-S", `-${Math.max(1, lines)}`]);
  }

  /** Screen plus scrollback as readable text: wrapped lines are joined (-J). */
  async capturePaneText(ref: TmuxRef, lines: number): Promise<string> {
    return this.runTmux(["capture-pane", "-t", this.target(ref), "-p", "-J", "-S", `-${Math.max(1, lines)}`]);
  }

  async captureVisiblePane(ref: TmuxRef): Promise<string> {
    return this.runTmux(["capture-pane", "-t", this.target(ref), "-p"]);
  }

  async getPaneState(ref: TmuxRef): Promise<PaneState> {
    const output = await this.runTmux([
      "list-panes",
      "-t",
      this.target(ref),
      "-F",
      "#{pane_current_command}\t#{pane_dead}\t#{pane_current_path}\t#{pane_pid}"
    ]);

    const [currentCommand = "", deadFlag = "0", currentPath = "", panePidRaw = ""] = firstLine(output).split("\t");
    const panePid = Number.parseInt(panePidRaw, 10);
    return {
      currentCommand,
      isDead: deadFlag === "1",
      currentPath: currentPath.trim().length > 0 ? currentPath : undefined,
      panePid: Number.isFinite(panePid) && panePid > 0 ? panePid : undefined
    };
  }

  async hasManagedSession(): Promise<boolean> {
    try {
      await this.runTmux(["has-session", "-t", this.config.sessionName]);
      return true;
    } catch {
      return false;
    }
  }

  private target(ref: TmuxRef): string {
    return `${ref.session}:${ref.window}`;
  }

  private async runTmux(args: string[], input?: string): Promise<string> {
    const result = execFileAsync("tmux", buildTmuxArgs(args, this.config), {
      maxBuffer: 1024 * 1024
    });
    if (input !== undefined) {
      // If tmux exits early, the process result reports the command error.
      result.child.stdin?.on("error", () => {}).end(input);
    }
    const { stdout } = await result;
    return stdout.trimEnd();
  }

  private async setWindowMetadata(target: string, metadata: Record<string, string>): Promise<void> {
    await Promise.all(
      Object.entries(metadata).map(([key, value]) => this.runTmux(["set-option", "-w", "-t", target, key, value]))
    );
  }

  private async stopGracefully(ref: TmuxRef): Promise<void> {
    const target = this.target(ref);
    const exists = await this.windowExists(ref);
    if (!exists) {
      return;
    }

    await this.runTmux(["send-keys", "-t", target, "C-c"]).catch(() => undefined);
    await delay(220);

    await this.runTmux(["kill-window", "-t", target]).catch(() => undefined);
  }
}

function firstLine(input: string): string {
  const [line = ""] = input.split("\n");
  return line;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function normalizeOption(value: string | undefined): string | undefined {
  if (!value || value.trim().length === 0) {
    return undefined;
  }
  return value;
}

// Pure argv/command builders for the managed tmux socket. These carry no tmux
// process state, so they stay exported alongside the adapter that consumes them
// (and are reused by the terminal bridge's `tmux attach` spawn).

export function buildTmuxArgs(args: string[], options: TmuxConnectionOptions): string[] {
  return ["-L", options.socketName, ...args];
}

export function buildTmuxAttachArgs(
  target: string,
  options: TmuxConnectionOptions,
  viewSession = `arcane-view-${randomUUID()}`
): string[] {
  // Link the live window, never move or respawn it. A view has its own selected
  // window and cannot navigate through the other Characters' terminals.
  const commands = [
    ["new-session", "-d", "-s", viewSession, "-n", "placeholder"],
    ["link-window", "-k", "-s", target, "-t", `${viewSession}:placeholder`],
    ["set-option", "-t", viewSession, "status", "off"],
    ["set-option", "-t", viewSession, "prefix", "None"],
    ["set-option", "-t", viewSession, "prefix2", "None"],
    ["set-option", "-t", viewSession, "key-table", "arcane-terminal"],
    ["set-option", "-t", viewSession, "detach-on-destroy", "on"],
    // Keep scrolling/selection, without inheriting desktop window/session keys.
    ["bind-key", "-T", "arcane-terminal", "MouseDown1Pane", "send-keys", "-M"],
    ["bind-key", "-T", "arcane-terminal", "MouseDrag1Pane", "if-shell", "-F",
      "#{||:#{pane_in_mode},#{mouse_any_flag}}", "send-keys -M", "copy-mode -M"],
    ["bind-key", "-T", "arcane-terminal", "WheelUpPane", "if-shell", "-F",
      "#{||:#{alternate_on},#{pane_in_mode},#{mouse_any_flag}}", "send-keys -M", "copy-mode -e"],
    ["bind-key", "-T", "arcane-terminal", "WheelDownPane", "send-keys", "-M"],
    // Keyboard scrollback: pass through to alternate-screen TUIs (Claude Code,
    // Codex, vim); otherwise enter copy-mode (-e exits at the bottom) when there
    // is scrollback history, and ignore downward overshoots at the live prompt.
    ["bind-key", "-T", "arcane-terminal", "S-PPage", "if-shell", "-F", "#{alternate_on}",
      "send-keys S-PPage", "if-shell -F \"#{>:#{history_size},0}\" \"copy-mode -eu\""],
    ["bind-key", "-T", "arcane-terminal", "S-NPage", "if-shell", "-F", "#{alternate_on}",
      "send-keys S-NPage"],
    ["bind-key", "-T", "arcane-terminal", "S-Up", "if-shell", "-F", "#{alternate_on}",
      "send-keys S-Up", "if-shell -F \"#{>:#{history_size},0}\" \"copy-mode -e ; send-keys -X scroll-up\""],
    ["bind-key", "-T", "arcane-terminal", "S-Down", "if-shell", "-F", "#{alternate_on}",
      "send-keys S-Down"],
    ["attach-session", "-t", viewSession],
    // Set only after attaching: setting this on an unattached session kills it.
    ["set-option", "-t", viewSession, "destroy-unattached", "on"]
  ];
  return buildTmuxArgs(commands.flatMap((command, index) => index ? [";", ...command] : command), options);
}

export function buildTmuxCommandPrefix(options: TmuxConnectionOptions): string {
  return `tmux -L ${shellQuote(options.socketName)}`;
}

export function buildFriendlyTmuxDefaults(options: FriendlyTmuxDefaultsOptions = {}): string[][] {
  const copyAction = options.copyCommand ? "copy-pipe-and-cancel" : "copy-selection-and-cancel";
  const commands: string[][] = [
    ["set-option", "-g", "mouse", "on"],
    ["set-option", "-s", "escape-time", "0"],
    ["set-window-option", "-g", "history-limit", "100000"],
    // Emit OSC 52 to the attached client on copy so the *viewer's* browser
    // clipboard is set (handled client-side by ClipboardAddon), not only the
    // server's. Set unconditionally — the browser-clipboard path must not
    // depend on a server-side clipboard tool existing. "external" forwards
    // outbound copies but ignores inbound OSC 52 from programs inside panes
    // trying to overwrite tmux buffers.
    ["set-option", "-s", "set-clipboard", "external"],
    ["bind-key", "-T", "copy-mode", "MouseDragEnd1Pane", "send-keys", "-X", copyAction],
    ["bind-key", "-T", "copy-mode-vi", "MouseDragEnd1Pane", "send-keys", "-X", copyAction],
    // Keep Shift+PageUp/PageDown/Up/Down scrolling smoothly once inside copy-mode.
    ["bind-key", "-T", "copy-mode", "S-PPage", "send-keys", "-X", "page-up"],
    ["bind-key", "-T", "copy-mode", "S-NPage", "send-keys", "-X", "page-down"],
    ["bind-key", "-T", "copy-mode", "S-Up", "send-keys", "-X", "scroll-up"],
    ["bind-key", "-T", "copy-mode", "S-Down", "send-keys", "-X", "scroll-down"],
    ["bind-key", "-T", "copy-mode-vi", "S-PPage", "send-keys", "-X", "page-up"],
    ["bind-key", "-T", "copy-mode-vi", "S-NPage", "send-keys", "-X", "page-down"],
    ["bind-key", "-T", "copy-mode-vi", "S-Up", "send-keys", "-X", "scroll-up"],
    ["bind-key", "-T", "copy-mode-vi", "S-Down", "send-keys", "-X", "scroll-down"]
  ];

  if (options.copyCommand) {
    // Also pipe the selection to the server-side clipboard tool, so copying
    // still lands on the host's own clipboard when viewed locally.
    commands.push(["set-option", "-s", "copy-command", options.copyCommand]);
  }

  return commands;
}
