import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as pty from "node-pty";
import { expect, it } from "vitest";
import { buildFriendlyTmuxDefaults, buildTmuxAttachArgs } from "./tmuxAdapter";

it("isolates views and preserves running panes when a view closes", async () => {
  const socketName = `arcane-test-${randomUUID()}`;
  const tmux = (...args: string[]) => execFileSync("tmux", ["-L", socketName, ...args], { encoding: "utf8" }).trim();
  const clients: pty.IPty[] = [];
  const waitFor = async (check: () => boolean) => {
    for (let i = 0; i < 100; i++) {
      if (check()) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw new Error("tmux condition timed out");
  };
  try {
    tmux("-f", "/dev/null", "new-session", "-d", "-s", "managed", "-n", "one", "sleep 120");
    tmux("new-window", "-d", "-t", "managed", "-n", "two", "sleep 120");
    const before = tmux("list-panes", "-s", "-t", "managed", "-F", "#{pane_id}:#{pane_pid}");
    for (const [window, view] of [["one", "view-one"], ["two", "view-two"]]) {
      const client = pty.spawn("tmux", buildTmuxAttachArgs(`managed:${window}`, { socketName }, view), {
        name: "xterm-256color", cols: 80, rows: 24, env: { ...process.env, TERM: "xterm-256color" }
      });
      client.onData(() => {});
      clients.push(client);
      await waitFor(() => tmux("list-clients", "-F", "#{session_name}").includes(view));
      expect(tmux("list-windows", "-t", view, "-F", "#{window_name}")).toBe(window);
      expect(tmux("show-options", "-v", "-t", view, "status")).toBe("off");
    }
    tmux("select-window", "-t", "managed:two");
    expect(tmux("display-message", "-p", "-t", "view-one:", "#{window_name}")).toBe("one");
    expect(tmux("list-panes", "-s", "-t", "managed", "-F", "#{pane_id}:#{pane_pid}")).toBe(before);
    clients[0]!.kill();
    await waitFor(() => !tmux("list-sessions", "-F", "#{session_name}").includes("view-one"));
    expect(tmux("list-panes", "-s", "-t", "managed", "-F", "#{pane_id}:#{pane_pid}")).toBe(before);
  } finally {
    for (const client of clients) { try { client.kill(); } catch { /* already closed */ } }
    tmux("kill-server");
  }
}, 10000);

it("scrolls pane history with Shift+PageUp/PageDown/Up/Down and passes them through on alternate screen", async () => {
  const socketName = `arcane-scroll-${randomUUID()}`;
  const tmux = (...args: string[]) => execFileSync("tmux", ["-L", socketName, ...args], { encoding: "utf8" }).trim();
  const clients: pty.IPty[] = [];
  const waitFor = async (check: () => boolean) => {
    for (let i = 0; i < 100; i++) {
      if (check()) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw new Error("tmux condition timed out");
  };
  const paneState = (view: string) => {
    const [inMode, scrollPos, alt] = tmux(
      "display-message", "-p", "-t", `${view}:`, "#{pane_in_mode}\t#{scroll_position}\t#{alternate_on}"
    ).split("\t");
    return { inMode: inMode === "1", scrollPos: Number(scrollPos || 0), alt: alt === "1" };
  };
  try {
    tmux("-f", "/dev/null", "new-session", "-d", "-s", "managed", "-n", "one", "bash --norc --noprofile");
    for (const command of buildFriendlyTmuxDefaults()) {
      tmux(...command);
    }
    tmux("send-keys", "-t", "managed:one", "seq 1 100", "Enter");
    await waitFor(() => Number(tmux("display-message", "-p", "-t", "managed:one", "#{history_size}")) >= 50);

    const view = "view-scroll";
    const client = pty.spawn("tmux", buildTmuxAttachArgs("managed:one", { socketName }, view), {
      name: "xterm-256color", cols: 80, rows: 24, env: { ...process.env, TERM: "xterm-256color" }
    });
    client.onData(() => {});
    clients.push(client);
    await waitFor(() => tmux("list-clients", "-F", "#{session_name}").includes(view));

    // Line-by-line scroll up and back down to auto-exit copy mode.
    client.write("\x1b[1;2A");
    await waitFor(() => paneState(view).scrollPos === 1);
    client.write("\x1b[1;2A");
    await waitFor(() => paneState(view).scrollPos === 2);
    client.write("\x1b[1;2B");
    await waitFor(() => paneState(view).scrollPos === 1);
    client.write("\x1b[1;2B");
    await waitFor(() => !paneState(view).inMode);

    // Page-by-page scroll up and back down to auto-exit copy mode.
    client.write("\x1b[5;2~");
    await waitFor(() => paneState(view).inMode && paneState(view).scrollPos > 10);
    const afterFirstPage = paneState(view).scrollPos;
    client.write("\x1b[5;2~");
    await waitFor(() => paneState(view).scrollPos > afterFirstPage);
    client.write("\x1b[6;2~");
    await waitFor(() => paneState(view).scrollPos === afterFirstPage);
    client.write("\x1b[6;2~");
    await waitFor(() => !paneState(view).inMode);

    // Extra downward presses at the live prompt are ignored instead of leaking escape codes.
    client.write("\x1b[6;2~\x1b[1;2B");
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(paneState(view).inMode).toBe(false);
    expect(tmux("capture-pane", "-t", `${view}:`, "-p").trim().split("\n").pop()).not.toContain("~");

    // In alternate-screen mode, Shift+PageUp passes through instead of entering tmux copy mode.
    tmux("send-keys", "-t", "managed:one", "printf '\\033[?1049h'", "Enter");
    await waitFor(() => paneState(view).alt);
    client.write("\x1b[5;2~");
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(paneState(view).inMode).toBe(false);
  } finally {
    for (const client of clients) { try { client.kill(); } catch { /* already closed */ } }
    tmux("kill-server");
  }
}, 15000);
