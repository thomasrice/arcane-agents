# Whispers

Whispers are messages between Characters in the same Arcane session. Idle Claude Code and Codex terminals receive them directly. Everything else can use the inbox.

An envelope on the map and a count in the roster show unread messages. Select a Character and open **Messages** to read, send, or reply yourself, without emptying the agent's inbox.

## Send and reply

Run the CLI inside the sending Character's terminal. For example, a tester can send feedback and get on with other work.

```bash
arcane-agents whisper --list
arcane-agents whisper Developer "Switching projects clears the filter. Please check the project selector."
```

## Direct delivery

**Direct delivery** is on by default and needs tmux 3.8 or newer. On older versions Arcane says so at startup, in `arcane-agents doctor`, and in **Messages**, and Whispers wait in the inbox. Arcane submits the message as labelled peer feedback when the recipient's Claude Code or Codex prompt is idle and empty. This can start a model turn, even with no browser open. Arcane queues messages while the agent is busy, there is a draft or a dialog, or the terminal cannot be verified. To use the inbox only, open **Messages** on the receiving Character and turn off **Direct delivery**. To turn it off everywhere, set it in the config:

```yaml
whispers:
  directDelivery: false
```

## Replies and history

The developer can reply using the message number in the prompt or inbox. A reply follows the original sender across renames. For example, if the message was #42, use the following commands.

```bash
arcane-agents reply 42 "The filter now persists. Can you retest with two projects?"
arcane-agents history Tester
```

- Use an exact name (case insensitive) or a Character ID. Quote names with spaces. For multiline text, use `arcane-agents whisper Developer -` or `arcane-agents reply 42 -` and supply stdin. Each message can contain up to 16,000 characters.
- `arcane-agents inbox` fetches the oldest 50 pending messages and marks only that page read. Use `arcane-agents wait --from Developer --timeout 10m` when a task depends on the answer. Both support `--peek` and `--from`. A timeout exits with status 2. Waiting uses a local database check without calling a model.
- `history [peer]` shows the most recent 50 messages in time order. Use `--before 42` to go back further. History and the browser leave read state untouched. **Delivered to terminal** records a submitted prompt. **Read** records an inbox fetch. Both remove the message from the queue. Neither proves the work is done. The CLI also supports `--json`.
- Arcane passes the stable Character ID as `ARCANE_AGENTS_WORKER_ID` and the session as `ARCANE_AGENTS_SESSION` when it creates a tmux window. The CLI cross-checks `TMUX_PANE` when present. For older named sessions use `--session NAME`. Renames and respawns preserve the inbox. A replacement Character with the same name gets a new identity.
- Codex tools can inherit **another window’s** environment from a shared app-server. On Linux, Arcane checks the foreground client's profile and pane, its terminal title, and either its resumed conversation ID or a unique thread created at launch. Only IDs and pane numbers enter a short-lived index in the session's state folder. The CLI looks up the calling thread, including the session ID from hook input. Missing or ambiguous matches stop delivery. Keep Codex thread titles enabled and check `whisper --list` for the **(you)** marker. A new conversation can take a status poll to appear. This check needs Linux, so on macOS a Codex Character can receive direct Whispers but cannot run the Whispers commands itself.
- The local SQLite database keeps history, including the names at send time. Treat it as shared within the same OS account and [Arcane control room](remote-access.md). Anyone with access to the control room can inspect messages and send on behalf of a Character. Those messages are labelled **via operator**.

## Notifications during active work

The CLI works with any runtime that can run a shell command. To notify a busy Claude Code or Codex session between tool calls, add this optional entry to the project's `.claude/settings.json` or `.codex/hooks.json`, preserving existing hooks. Review it in `/hooks` if required by the runtime. Direct delivery works independently of hooks.

```json
{
  "hooks": {
    "PostToolUse": [
      { "hooks": [{ "type": "command", "command": "arcane-agents whisper-hook", "timeout": 2 }] }
    ]
  }
}
```

The hook tells an active agent about new mail once per batch. If the agent fetches it, Arcane skips terminal delivery. Otherwise the message stays queued. Peer feedback belongs to the current task and grants no additional permissions.
