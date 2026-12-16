import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { Mailbox } from "../whispers/mailbox";
import type { MovementMode, Worker, WorkerPosition, WorkerStatus } from "../../shared/types";

interface WorkerStatusUpdate {
  status: WorkerStatus;
  activityText?: string;
  activityTool?: Worker["activityTool"];
  activityPath?: string;
}

interface WorkerRow {
  id: string;
  name: string;
  display_name: string | null;
  project_id: string;
  project_path: string;
  runtime_id: string;
  runtime_label: string;
  command_json: string;
  status: WorkerStatus;
  activity_text: string | null;
  activity_tool: Worker["activityTool"] | null;
  activity_path: string | null;
  avatar_type: Worker["avatarType"];
  movement_mode: MovementMode | null;
  silenced: number;
  position_x: number;
  position_y: number;
  tmux_session: string;
  tmux_window: string;
  tmux_pane: string;
  completed_at: string | null;
  completion_reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export class WorkerRepository {
  private readonly db: Database.Database;
  readonly mailbox: Mailbox;

  constructor(dbPath: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.init();
    this.mailbox = new Mailbox(this.db);
    this.mailbox.initialise();
  }

  listWorkers(): Worker[] {
    const rows = this.db
      .prepare("SELECT * FROM workers ORDER BY datetime(created_at) ASC")
      .all() as WorkerRow[];

    return rows.map((row) => this.fromRow(row));
  }

  getWorker(workerId: string): Worker | undefined {
    const row = this.db.prepare("SELECT * FROM workers WHERE id = ?").get(workerId) as WorkerRow | undefined;
    return row ? this.fromRow(row) : undefined;
  }

  saveWorker(worker: Worker): void {
    this.db
      .prepare(
        `
        INSERT INTO workers (
          id, name, display_name, project_id, project_path, runtime_id, runtime_label,
          command_json, status, activity_text, activity_tool, activity_path, avatar_type, movement_mode, silenced,
          position_x, position_y, tmux_session, tmux_window, tmux_pane,
          completed_at, completion_reviewed_at, created_at, updated_at
        ) VALUES (
          @id, @name, @display_name, @project_id, @project_path, @runtime_id, @runtime_label,
          @command_json, @status, @activity_text, @activity_tool, @activity_path, @avatar_type, @movement_mode, @silenced,
          @position_x, @position_y, @tmux_session, @tmux_window, @tmux_pane,
          @completed_at, @completion_reviewed_at, @created_at, @updated_at
        )
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          display_name = excluded.display_name,
          project_id = excluded.project_id,
          project_path = excluded.project_path,
          runtime_id = excluded.runtime_id,
          runtime_label = excluded.runtime_label,
          command_json = excluded.command_json,
          status = excluded.status,
          activity_text = excluded.activity_text,
          activity_tool = excluded.activity_tool,
          activity_path = excluded.activity_path,
          avatar_type = excluded.avatar_type,
          movement_mode = excluded.movement_mode,
          silenced = excluded.silenced,
          position_x = excluded.position_x,
          position_y = excluded.position_y,
          tmux_session = excluded.tmux_session,
          tmux_window = excluded.tmux_window,
          tmux_pane = excluded.tmux_pane,
          completed_at = excluded.completed_at,
          completion_reviewed_at = excluded.completion_reviewed_at,
          updated_at = excluded.updated_at
      `
      )
      .run(this.toRow(worker));
  }

  updateStatus(workerId: string, update: WorkerStatusUpdate): Worker | undefined {
    const worker = this.getWorker(workerId);
    if (!worker) {
      return undefined;
    }

    const now = new Date().toISOString();
    // Recorded server-side so a finished job stays "ready" until someone opens
    // its terminal, even if no browser was watching when it finished.
    // Silenced workers never announce completions, so none is recorded for them.
    const completed = !worker.silenced && worker.status === "working" && update.status === "idle";
    const updated: Worker = {
      ...worker,
      status: update.status,
      activityText: update.activityText,
      activityTool: update.activityTool,
      activityPath: update.activityPath,
      completedAt: completed ? now : worker.completedAt,
      updatedAt: now
    };

    this.saveWorker(updated);
    return updated;
  }

  updatePosition(workerId: string, position: WorkerPosition): Worker | undefined {
    const worker = this.getWorker(workerId);
    if (!worker) {
      return undefined;
    }

    const updated: Worker = {
      ...worker,
      position,
      updatedAt: new Date().toISOString()
    };

    this.saveWorker(updated);
    return updated;
  }

  updateMovementMode(workerId: string, movementMode: MovementMode): Worker | undefined {
    const worker = this.getWorker(workerId);
    if (!worker) {
      return undefined;
    }

    const updated: Worker = {
      ...worker,
      movementMode,
      updatedAt: new Date().toISOString()
    };

    this.saveWorker(updated);
    return updated;
  }

  updateSilenced(workerId: string, silenced: boolean): Worker | undefined {
    const worker = this.getWorker(workerId);
    if (!worker) {
      return undefined;
    }

    const updated: Worker = {
      ...worker,
      silenced,
      updatedAt: new Date().toISOString()
    };

    this.saveWorker(updated);
    return updated;
  }

  markCompletionReviewed(workerId: string): Worker | undefined {
    const worker = this.getWorker(workerId);
    if (!worker) {
      return undefined;
    }

    const updated: Worker = {
      ...worker,
      completionReviewedAt: new Date().toISOString()
    };

    this.saveWorker(updated);
    return updated;
  }

  deleteWorker(workerId: string): boolean {
    const result = this.db.prepare("DELETE FROM workers WHERE id = ?").run(workerId);
    return result.changes > 0;
  }

  close(): void {
    this.db.close();
  }

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS workers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        display_name TEXT,
        project_id TEXT NOT NULL,
        project_path TEXT NOT NULL,
        runtime_id TEXT NOT NULL,
        runtime_label TEXT NOT NULL,
        command_json TEXT NOT NULL,
        status TEXT NOT NULL,
        activity_text TEXT,
        activity_tool TEXT,
        activity_path TEXT,
        avatar_type TEXT NOT NULL,
        movement_mode TEXT,
        silenced INTEGER NOT NULL DEFAULT 0,
        position_x REAL NOT NULL,
        position_y REAL NOT NULL,
        tmux_session TEXT NOT NULL,
        tmux_window TEXT NOT NULL,
        tmux_pane TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_workers_status ON workers(status);
      CREATE INDEX IF NOT EXISTS idx_workers_tmux ON workers(tmux_session, tmux_window);
    `);

    this.ensureColumn("workers", "activity_tool", "TEXT");
    this.ensureColumn("workers", "activity_path", "TEXT");
    this.ensureColumn("workers", "display_name", "TEXT");
    this.ensureColumn("workers", "movement_mode", "TEXT");
    this.ensureColumn("workers", "silenced", "INTEGER NOT NULL DEFAULT 0");
    this.ensureColumn("workers", "completed_at", "TEXT");
    this.ensureColumn("workers", "completion_reviewed_at", "TEXT");
  }

  private fromRow(row: WorkerRow): Worker {
    return {
      id: row.id,
      name: row.name,
      displayName: row.display_name ?? undefined,
      projectId: row.project_id,
      projectPath: row.project_path,
      runtimeId: row.runtime_id,
      runtimeLabel: row.runtime_label,
      command: JSON.parse(row.command_json) as string[],
      status: row.status,
      activityText: row.activity_text ?? undefined,
      activityTool: row.activity_tool ?? undefined,
      activityPath: row.activity_path ?? undefined,
      avatarType: row.avatar_type,
      movementMode: row.movement_mode === "wander" ? "wander" : "hold",
      silenced: row.silenced === 1,
      position: {
        x: row.position_x,
        y: row.position_y
      },
      tmuxRef: {
        session: row.tmux_session,
        window: row.tmux_window,
        pane: row.tmux_pane
      },
      completedAt: row.completed_at ?? undefined,
      completionReviewedAt: row.completion_reviewed_at ?? undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  private toRow(worker: Worker): WorkerRow {
    return {
      id: worker.id,
      name: worker.name,
      display_name: worker.displayName ?? null,
      project_id: worker.projectId,
      project_path: worker.projectPath,
      runtime_id: worker.runtimeId,
      runtime_label: worker.runtimeLabel,
      command_json: JSON.stringify(worker.command),
      status: worker.status,
      activity_text: worker.activityText ?? null,
      activity_tool: worker.activityTool ?? null,
      activity_path: worker.activityPath ?? null,
      avatar_type: worker.avatarType,
      movement_mode: worker.movementMode,
      silenced: worker.silenced ? 1 : 0,
      position_x: worker.position.x,
      position_y: worker.position.y,
      tmux_session: worker.tmuxRef.session,
      tmux_window: worker.tmuxRef.window,
      tmux_pane: worker.tmuxRef.pane,
      completed_at: worker.completedAt ?? null,
      completion_reviewed_at: worker.completionReviewedAt ?? null,
      created_at: worker.createdAt,
      updated_at: worker.updatedAt
    };
  }

  private ensureColumn(tableName: string, columnName: string, type: string): void {
    try {
      this.db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${type}`);
    } catch {
      // column already exists
    }
  }
}
