import fs from "node:fs";
import path from "node:path";
import type { DirectDelivery, WhisperSummary } from "../../shared/whispers";
import type { WorkerRepository } from "../persistence/workerRepository";
import type { WorkerStatusDecision } from "../status/decide";
import type { TmuxAdapter } from "../tmux/tmuxAdapter";
import type { RealtimeHub } from "../ws/realtimeHub";
import type { Mailbox } from "./mailbox";
import { deliverToPrompt, type DeliverableRuntime } from "./promptDelivery";

type DecisionFor = (id: string) => WorkerStatusDecision | undefined;

function idleRuntime(decision?: WorkerStatusDecision): DeliverableRuntime | undefined {
  if (decision?.status !== "idle") return;
  const f = decision.facts;
  if ((f.runtime !== "claude" && f.runtime !== "codex") || f.command !== f.runtime) return;
  if (Math.min(f.workerAgeMs, f.outputQuietForMs, f.commandQuietForMs) < 1_000) return;
  if (!f.runtimePromptSignal || f.runtimeActiveSignal || f.hasActiveRuntimeProcess || f.hasActiveClaudeTask ||
      f.hasParsedNeedsInput || f.hasParsedError) return;
  return f.runtime;
}

export class WhisperMonitor {
  private previous = "";
  private decisionFor?: DecisionFor;
  private readonly checking = new Set<string>();

  constructor(
    private readonly workers: WorkerRepository,
    private readonly mailbox: Mailbox,
    private readonly hub: RealtimeHub,
    private readonly tmux: TmuxAdapter,
    private readonly directDelivery: DirectDelivery
  ) {}

  summary(): WhisperSummary {
    return { ...this.mailbox.summary(), directDelivery: this.directDelivery };
  }

  // The CLI writes directly to SQLite. Coalesce the writes for each commit.
  // The status poll also drains the queue if watches are unavailable or missed.
  watch(dbPath: string): () => void {
    let timer: NodeJS.Timeout | undefined;
    let watcher: fs.FSWatcher | undefined;
    const wal = path.basename(dbPath) + "-wal";
    try {
      watcher = fs.watch(path.dirname(dbPath), { persistent: false }, (_, file) => {
        if (file !== wal || timer) return;
        timer = setTimeout(() => {
          timer = undefined;
          this.refresh();
        }, 25);
      });
      watcher.on("error", () => watcher?.close());
    } catch {
      // Watching is optional on filesystems without change notifications.
    }
    return () => {
      watcher?.close();
      clearTimeout(timer);
    };
  }

  refresh(decisionFor?: DecisionFor): void {
    if (decisionFor) this.decisionFor = decisionFor;
    const summary = this.summary();
    const snapshot = JSON.stringify(summary);
    if (snapshot !== this.previous) {
      this.previous = snapshot;
      this.hub.broadcast({ type: "whispers", summary });
    } else if (!decisionFor) {
      return;
    }
    if (this.directDelivery !== "on") return;
    for (const id of Object.keys(summary.unread)) {
      if (!summary.autoWake.includes(id) || this.checking.has(id)) continue;
      const runtime = idleRuntime(this.decisionFor?.(id));
      if (!runtime) continue;
      const worker = this.workers.getWorker(id);
      if (worker?.status !== "idle") continue;
      const message = this.mailbox.nextDelivery(id);
      if (!message) continue;
      const pane = worker.tmuxRef.pane;
      this.checking.add(id);
      void deliverToPrompt((args, stdin) => this.tmux.run(args, stdin), pane, message, runtime, () => {
        const current = this.workers.getWorker(id);
        return current?.status === "idle" && current.tmuxRef.pane === pane &&
          this.mailbox.nextDelivery(id)?.id === message.id;
      }).then((sent) => {
        if (!sent) return;
        this.mailbox.recordDelivery(message);
        this.refresh();
      }).catch(() => {
        // The pane can vanish mid-capture. Leave the mail pending.
      }).finally(() => this.checking.delete(id));
    }
  }
}
