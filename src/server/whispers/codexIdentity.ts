import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { applySessionOverrides, getArcaneAgentsPaths, loadResolvedConfig } from "../config/loadConfig";
import { TmuxAdapter } from "../tmux/tmuxAdapter";

const execFileAsync = promisify(execFile);
const cannotIdentify = process.platform !== "linux"
  ? "Codex Characters can only use the Whispers commands on Linux, where Arcane can verify which one is calling. No mailbox was accessed."
  : "Cannot verify which Arcane Character owns this Codex conversation. Check the live terminal and its thread title. No mailbox was accessed.";

interface Client {
  id: string;
  pane: string;
  pid: number;
  title: string;
  home: string;
  resume?: string;
}

interface Binding {
  id: string;
  pane: string;
  threadId: string;
}

interface Thread {
  id: string;
  name: string;
}

// The pane PID is usually a shell. Its foreground process group belongs to
// the interactive Codex client, even with a shared background app-server.
function foregroundClient(line: string): Client | undefined {
  const [pane, id, shellPid, title] = line.split("\t");
  if (!/^%\d+$/.test(pane) || !id || !/^\d+$/.test(shellPid) || !title) return;
  try {
    const stats = fs.readFileSync(`/proc/${shellPid}/stat`, "utf8");
    const pid = Number(stats.slice(stats.lastIndexOf(") ") + 2).split(" ")[5]); // tpgid
    if (!(pid > 0)) return;
    const read = (file: string) => fs.readFileSync(`/proc/${pid}/${file}`, "utf8").split("\0");
    const env = read("environ");
    if (!env.includes(`TMUX_PANE=${pane}`) || !env.includes(`ARCANE_AGENTS_WORKER_ID=${id}`)) return;
    const home = env.find((value) => value.startsWith("CODEX_HOME="))?.slice("CODEX_HOME=".length);
    const argv = read("cmdline");
    const resume = argv.includes("resume") ? argv.find((arg) => /^[a-f0-9-]{36}$/i.test(arg)) : undefined;
    return { pane, id, pid, title: title.replace(/^[\u2800-\u28ff] /u, ""), home: home || path.join(os.homedir(), ".codex"), resume };
  } catch {
    return; // The foreground process may have exited.
  }
}

function titleMatches(title: string, name: string): boolean {
  if (!name) return false;
  if (title === name || title.startsWith(name + " | ")) return true;
  // The TUI clips long titles before appending the project. Only consider a
  // truncated title alongside an exact resume ID or a unique launch match.
  const clipped = /^(.{40,})\.\.\.(?: \| |$)/u.exec(title);
  return !!clipped && name.startsWith(clipped[1]);
}

function matchThreads(home: string, clients: Client[], started: Map<number, number>): Binding[] {
  const files = fs.readdirSync(home).filter((f) => /^state_\d+\.sqlite$/.test(f))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  if (!files.length) return [];
  const state = new Database(path.join(home, files[0]), { readonly: true, timeout: 50 });
  try {
    // Only read thread IDs and names, never conversation text.
    const query = "SELECT id, name FROM threads WHERE originator = 'codex-tui' AND archived = 0";
    const resumed = state.prepare<[string], Thread>(query + " AND id = ?");
    const fresh = state.prepare<[number, number], Thread>(query + " AND created_at_ms BETWEEN ? AND ?");
    const result: Binding[] = [];
    for (const { id, pane, pid, title, resume } of clients) {
      const start = started.get(pid);
      if (!start) continue;
      const candidates = resume ? resumed.all(resume) : fresh.all(start - 2_000, start + 60_000);
      const matches = candidates.filter((thread) => titleMatches(title, thread.name));
      if (matches.length === 1) result.push({ id, pane, threadId: matches[0].id });
    }
    return result;
  } finally {
    state.close();
  }
}

async function liveBindings(tmux: TmuxAdapter): Promise<Binding[]> {
  const clients = new Map<string, Client[]>();
  const pids: number[] = [];
  for (const line of (await tmux.listCodexPanes()).split("\n")) {
    const client = foregroundClient(line);
    if (!client) continue;
    pids.push(client.pid);
    const profile = clients.get(client.home) ?? [];
    profile.push(client);
    clients.set(client.home, profile);
  }
  if (!pids.length) return [];
  const { stdout } = await execFileAsync("ps", ["-p", pids.join(","), "-o", "pid=,etimes="], { timeout: 500 });
  const started = new Map<number, number>();
  for (const line of stdout.trim().split("\n")) {
    const [pid, seconds] = line.trim().split(/\s+/).map(Number);
    started.set(pid, Date.now() - seconds * 1_000);
  }
  const result: Binding[] = [];
  for (const [home, profile] of clients) {
    try {
      result.push(...matchThreads(home, profile, started));
    } catch {
      // A locked or unknown profile must not misroute other accounts.
    }
  }
  return result;
}

const indexName = "whisper-codex.json";
const maxAgeMs = 10_000;

// A sandboxed Codex shell can have mailbox access without access to tmux.
// Publish only verified identities, atomically, once per status poll at most.
export class CodexWindowIndex {
  private readonly file: string;
  private checking = false;
  private checkedAt = 0;
  private previous = "";

  constructor(private readonly tmux: TmuxAdapter, stateDir: string) {
    this.file = path.join(stateDir, indexName);
  }

  async refresh(): Promise<void> {
    if (this.checking || Date.now() - this.checkedAt < 1_000) return;
    this.checking = true;
    this.checkedAt = Date.now();
    try {
      const json = JSON.stringify(await liveBindings(this.tmux));
      const now = new Date();
      if (json === this.previous && fs.existsSync(this.file)) {
        fs.utimesSync(this.file, now, now);
      } else {
        const temporary = this.file + "." + process.pid;
        fs.writeFileSync(temporary, json, { mode: 0o600 });
        fs.renameSync(temporary, this.file);
        this.previous = json;
      }
    } catch {
      // No tmux session or service shutdown. An old index expires by itself.
    } finally {
      this.checking = false;
    }
  }
}

async function codexIdentity(threadId: string, session?: string): Promise<Binding> {
  const paths = getArcaneAgentsPaths(session);
  const file = path.join(paths.stateDir, indexName);
  let bindings: Binding[] | undefined;
  try {
    const age = Date.now() - fs.statSync(file).mtimeMs;
    if (age >= 0 && age < maxAgeMs) bindings = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    // Older servers and newly launched clients may have no index yet.
  }
  let matches = bindings?.filter((entry) => entry.threadId === threadId) ?? [];
  if (!matches.length) {
    const config = applySessionOverrides(loadResolvedConfig(paths), session);
    const current = await liveBindings(new TmuxAdapter(config.backend.tmux, session)).catch(() => []);
    matches = current.filter((entry) => entry.threadId === threadId);
  }
  if (matches.length !== 1) throw new Error(cannotIdentify);
  return matches[0];
}

export interface WhisperIdentity {
  id: string;
  pane?: string;
}

export async function whisperIdentity(hook: boolean, session?: string): Promise<WhisperIdentity> {
  // A shared Codex daemon can supply BOTH the wrong worker and the wrong
  // pane. Never fall back to its environment when a thread cannot be linked.
  let threadId = process.env.CODEX_THREAD_ID ?? process.env.CODEX_SESSION_ID;
  if (hook && !process.env.CLAUDE_CODE_SESSION_ID && !process.stdin.isTTY) {
    const input = fs.readFileSync(0, "utf8");
    if (input) {
      const event = JSON.parse(input);
      if (event.turn_id || process.env.CODEX_HOME) threadId = event.session_id;
    }
    if (process.env.CODEX_HOME && !threadId) throw new Error(cannotIdentify);
  }
  if (threadId) return codexIdentity(threadId, session);
  const id = process.env.ARCANE_AGENTS_WORKER_ID;
  if (!id) throw new Error("Run this command inside an Arcane Character's terminal.");
  return { id, pane: process.env.TMUX_PANE };
}
