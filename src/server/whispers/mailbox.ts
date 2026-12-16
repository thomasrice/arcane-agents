import type Database from "better-sqlite3";
import { whisperMaxLength, whisperPageSize, type Whisper, type WhisperDraft, type WhisperSummary } from "../../shared/whispers";
import { conflictError, notFoundError, validationError } from "../http/appError";
import { resolveWorker } from "../resolveWorker";

interface Participant {
  id: string;
  name: string;
  displayName?: string;
  pane: string;
}

const columns = `id, coalesce(thread_id, id) AS threadId, reply_to AS replyTo,
  sender_id AS senderId, sender_name AS senderName,
  recipient_id AS recipientId, recipient_name AS recipientName,
  via_operator AS viaOperator, body, sent_at AS sentAt, read_at AS readAt`;

type MessageRow = Omit<Whisper, "viaOperator"> & { viaOperator: number };

function fromRow(row: MessageRow): Whisper {
  return { ...row, viaOperator: row.viaOperator === 1 };
}

// The server and local CLI share the session's SQLite database. A Character
// can be renamed or removed, so each envelope also keeps the names at send time.
export class Mailbox {
  constructor(private readonly db: Database.Database) {}

  initialise(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS whispers (
        id INTEGER PRIMARY KEY,
        thread_id INTEGER REFERENCES whispers(id),
        reply_to INTEGER REFERENCES whispers(id),
        sender_id TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        recipient_id TEXT NOT NULL,
        recipient_name TEXT NOT NULL,
        via_operator INTEGER NOT NULL,
        body TEXT NOT NULL,
        sent_at TEXT NOT NULL,
        read_at TEXT,
        notified_at TEXT,
        CHECK (sender_id <> recipient_id)
      );
      CREATE INDEX IF NOT EXISTS whispers_inbox ON whispers(recipient_id, id) WHERE read_at IS NULL;
      CREATE INDEX IF NOT EXISTS whispers_sent ON whispers(sender_id, id);
      CREATE INDEX IF NOT EXISTS whispers_received ON whispers(recipient_id, id);
      CREATE TABLE IF NOT EXISTS whisper_wake (
        worker_id TEXT PRIMARY KEY REFERENCES workers(id) ON DELETE CASCADE,
        through_id INTEGER NOT NULL DEFAULT 0,
        last_wake INTEGER NOT NULL DEFAULT 0
      );
    `);
  }

  exists(): boolean {
    return Boolean(this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'whispers'").get());
  }

  participants(): Participant[] {
    return this.db.prepare<[], Participant>(`
      SELECT id, name, display_name AS displayName, tmux_pane AS pane FROM workers
    `).all();
  }

  requireCharacter(id: string, pane?: string): Participant {
    const character = this.db.prepare<[string], Participant>(`
      SELECT id, name, display_name AS displayName, tmux_pane AS pane FROM workers WHERE id = ?
    `).get(id);
    if (!character) throw notFoundError("This Character is no longer in this Arcane session.");
    if (pane && character.pane !== pane) {
      throw conflictError("This pane no longer belongs to the Arcane Character.");
    }
    return character;
  }

  resolve(query: string): Participant {
    try {
      return resolveWorker(this.participants(), query);
    } catch (error) {
      throw validationError(error instanceof Error ? error.message : "Unknown recipient.");
    }
  }

  send(senderId: string, draft: WhisperDraft, source: "operator" | { pane?: string }): Whisper {
    const body = draft.body.replace(/\r\n?/g, "\n").trim();
    if (!body || body.length > whisperMaxLength) {
      throw validationError(`A Whisper must contain 1–${whisperMaxLength} characters.`);
    }
    const viaOperator = source === "operator";
    return this.db.transaction(() => {
      const sender = this.requireCharacter(senderId, viaOperator ? undefined : source.pane);
      let recipient: Participant;
      let parent: MessageRow | undefined;
      if ("replyTo" in draft) {
        parent = this.db.prepare<[number, string], MessageRow>(`
          SELECT ${columns} FROM whispers WHERE id = ? AND recipient_id = ?
        `).get(draft.replyTo, sender.id);
        if (!parent) throw notFoundError(`No message #${draft.replyTo} addressed to this Character.`);
        // A new Character with the old name must never receive a stale reply.
        recipient = this.requireCharacter(parent.senderId);
      } else {
        recipient = viaOperator ? this.requireCharacter(draft.to) : this.resolve(draft.to);
      }
      if (recipient.id === sender.id) throw validationError("Choose a different Character to whisper to.");
      const row = this.db.prepare<unknown[], MessageRow>(`
        INSERT INTO whispers(thread_id, reply_to, sender_id, sender_name, recipient_id,
          recipient_name, via_operator, body, sent_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${columns}
      `).get(parent?.threadId ?? null, parent?.id ?? null, sender.id, sender.displayName ?? sender.name,
        recipient.id, recipient.displayName ?? recipient.name, Number(viaOperator), body, new Date().toISOString());
      if (!row) throw new Error("Could not save Whisper.");
      return fromRow(row);
    }).immediate();
  }

  unread(id: string, from?: string): Whisper[] {
    return this.db.prepare<unknown[], MessageRow>(`
      SELECT ${columns} FROM whispers
      WHERE recipient_id = ? AND read_at IS NULL AND (? IS NULL OR sender_id = ?)
      ORDER BY id LIMIT ?
    `).all(id, from ?? null, from ?? null, whisperPageSize).map(fromRow);
  }

  history(id: string, peer?: string, before?: number): Whisper[] {
    return this.db.prepare<unknown[], MessageRow>(`
      SELECT ${columns} FROM whispers
      WHERE ((sender_id = ? AND (? IS NULL OR recipient_id = ?))
         OR (recipient_id = ? AND (? IS NULL OR sender_id = ?)))
        AND (? IS NULL OR id < ?)
      ORDER BY id DESC LIMIT ?
    `).all(id, peer ?? null, peer ?? null, id, peer ?? null, peer ?? null, before ?? null, before ?? null, whisperPageSize)
      .map(fromRow).reverse();
  }

  // Acknowledge exactly the page printed by the CLI. Concurrent arrivals
  // and messages from other senders stay unread.
  markRead(id: string, messages: Whisper[]): void {
    if (!messages.length) return;
    this.db.prepare(`
      UPDATE whispers SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL
        AND id IN (${messages.map(() => "?").join(",")})
    `).run(new Date().toISOString(), id, ...messages.map((m) => m.id));
  }

  notify(id: string): number {
    // Most PostToolUse calls have nothing to report. Avoid taking the writer
    // lock on the status database for that common path.
    if (!this.db.prepare(`
      SELECT 1 FROM whispers WHERE recipient_id = ? AND read_at IS NULL AND notified_at IS NULL LIMIT 1
    `).get(id)) return 0;
    return this.db.prepare(`
      UPDATE whispers SET notified_at = ? WHERE recipient_id = ?
        AND read_at IS NULL AND notified_at IS NULL
    `).run(new Date().toISOString(), id).changes;
  }

  summary(): WhisperSummary {
    const latest = this.db.prepare("SELECT coalesce(max(id), 0) FROM whispers").pluck().get() as number;
    const counts = this.db.prepare<[], { recipient: string; count: number }>(`
      SELECT recipient_id AS recipient, count(*) AS count FROM whispers
      WHERE read_at IS NULL AND recipient_id IN (SELECT id FROM workers)
      GROUP BY recipient_id ORDER BY recipient_id
    `).all();
    const autoWake = this.db.prepare("SELECT worker_id FROM whisper_wake ORDER BY worker_id").pluck().all() as string[];
    return { latest, unread: Object.fromEntries(counts.map((row) => [row.recipient, row.count])), autoWake };
  }

  setAutoWake(id: string, enabled: boolean): void {
    this.requireCharacter(id);
    if (enabled) this.db.prepare("INSERT OR IGNORE INTO whisper_wake(worker_id) VALUES (?)").run(id);
    else this.db.prepare("DELETE FROM whisper_wake WHERE worker_id = ?").run(id);
  }

  // A successful prompt covers the entire pending batch, including after a
  // server restart. Only an inbox read actually consumes the messages.
  pendingWake(id: string): number | undefined {
    return this.db.prepare(`
      SELECT m.id FROM whisper_wake w JOIN whispers m ON m.recipient_id = w.worker_id
      WHERE w.worker_id = ? AND w.last_wake < ? AND m.id > w.through_id AND m.read_at IS NULL
      ORDER BY m.id DESC LIMIT 1
    `).pluck().get(id, Date.now() - 60_000) as number | undefined;
  }

  recordWake(id: string, through: number): void {
    this.db.prepare("UPDATE whisper_wake SET through_id = ?, last_wake = ? WHERE worker_id = ?")
      .run(through, Date.now(), id);
  }
}
