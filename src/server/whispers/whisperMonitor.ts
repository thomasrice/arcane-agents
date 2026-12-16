import type { WhisperSummary } from "../../shared/whispers";
import type { WorkerRepository } from "../persistence/workerRepository";
import type { WorkerStatusDecision } from "../status/decide";
import type { TmuxAdapter } from "../tmux/tmuxAdapter";
import type { RealtimeHub } from "../ws/realtimeHub";

const settleMs = 5_000;

function idleRuntime(decision?: WorkerStatusDecision): "claude" | "codex" | undefined {
  if (decision?.status !== "idle") return;
  const f = decision.facts;
  if ((f.runtime !== "claude" && f.runtime !== "codex") || f.command !== f.runtime) return;
  if (Math.min(f.workerAgeMs, f.outputQuietForMs, f.commandQuietForMs) < settleMs) return;
  if (!f.runtimePromptSignal || f.runtimeActiveSignal || f.hasActiveRuntimeProcess || f.hasActiveClaudeTask ||
      f.hasParsedNeedsInput || f.hasParsedError) return;
  return f.runtime;
}

// CLI writes share SQLite with the server. Reuse the existing status poll so
// inboxes also update while a Character stays idle and no browser is attached.
export class WhisperMonitor {
  private previous = "";
  private readonly startedAt = Date.now();
  private readonly checking = new Set<string>();

  constructor(
    private readonly workers: WorkerRepository,
    private readonly hub: RealtimeHub,
    private readonly tmux: TmuxAdapter
  ) {}

  refresh(): WhisperSummary {
    const summary = this.workers.mailbox.summary();
    const snapshot = JSON.stringify(summary);
    if (snapshot !== this.previous) {
      this.previous = snapshot;
      this.hub.broadcast({ type: "whispers", summary });
    }
    return summary;
  }

  poll(decisionFor: (workerId: string) => WorkerStatusDecision | undefined): void {
    const { autoWake, unread } = this.refresh();
    if (Date.now() - this.startedAt < settleMs) return;
    for (const id of autoWake) {
      if (!unread[id] || this.checking.has(id)) continue;
      const runtime = idleRuntime(decisionFor(id));
      if (!runtime) continue;
      const through = this.workers.mailbox.pendingWake(id);
      const worker = through && this.workers.getWorker(id);
      if (!through || !worker || worker.status !== "idle") continue;
      const pane = worker.tmuxRef.pane;
      this.checking.add(id);
      void this.tmux.wakeForWhispers(pane, id, runtime, () => {
        const current = this.workers.getWorker(id);
        return current?.status === "idle" && current.tmuxRef.pane === pane &&
          this.workers.mailbox.pendingWake(id) === through;
      }).then((sent) => {
        if (sent) this.workers.mailbox.recordWake(id, through);
      }).catch(() => {
        // The pane can vanish mid-capture. Leave the mail pending.
      }).finally(() => this.checking.delete(id));
    }
  }
}
