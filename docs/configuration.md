# Configuration

Configuration is loaded at server startup in this order:

1. Built-in defaults
2. `~/.config/arcane-agents/config.yaml`
3. `~/.config/arcane-agents/config.local.yaml`

The local override is useful for machine-specific paths or commands you do not want in a shared dotfiles repository. Restart the server after changing configuration.

```bash
arcane-agents config path  # print config and local override paths
arcane-agents config show  # print the primary YAML file
arcane-agents config edit  # open the primary file in $VISUAL or $EDITOR
arcane-agents doctor       # check the local environment
```

## Example

```yaml
projects:
  app:
    path: ~/code/my-app
    shortName: app
    label: Example App
  docs:
    path: ~/code/product-docs
    shortName: docs
    label: Product Docs

runtimes:
  claude:
    command: ["claude"]
    label: Claude Code
  codex:
    command: ["codex"]
    label: Codex
  opencode:
    command: ["opencode"]
    label: OpenCode
  omp:
    command: ["omp"]
    label: Oh My Pi
  agy:
    command: ["agy"]
    label: Antigravity
  shell:
    command: ["bash"]
    label: Shell

shortcuts:
  - label: App Claude
    project: app
    runtime: claude
    hotkeys: ["Ctrl+Alt+1"]
    avatar: elder-wizard
  - label: App Codex
    project: app
    runtime: codex
    hotkeys: ["Ctrl+Alt+2"]
  - label: Docs Shell
    project: docs
    runtime: shell
    hotkeys: ["Ctrl+Alt+3"]
```

The [starter file](../config.example.yaml) shows every section with comments.

## Top-level sections

| Section | Purpose |
|---|---|
| `projects` | Named working directories in which agents launch. |
| `runtimes` | Terminal commands and labels, with optional status freshness overrides. |
| `map` | Which map to show. See [Custom maps and avatars](custom-maps-and-avatars.md). |
| `shortcuts` | Saved project/runtime recipes, hotkeys, command overrides, and pinned avatars. |
| `keybindings` | Configurable application keybindings. |
| `discovery` | Automatic project discovery from directories, worktrees, or globs. |
| `status` | Interactive-command filtering, runtime prompt signatures, and optional custom status rules. |
| `audio` | Client sound enablement. |
| `avatars` | Avatar types excluded from random assignment. |
| `backend.tmux` | Dedicated tmux socket, session, and polling interval. |
| `terminal` | The app behind the external-terminal button. |
| `whispers` | Whether Whispers may be typed into idle prompts. |
| `server` | API host, port, and extra allowed hostnames. |

## Projects

Each project requires `path` and `shortName`; `label` is optional.

```yaml
projects:
  app:
    path: ~/code/my-app
    shortName: app
    label: Example App
```

## Runtimes

Each runtime requires a `command` array and `label`. `freshnessWindowMs` optionally overrides the generic idle-detection window for a custom runtime; known agent runtimes use adapter-specific windows.

To teach Arcane to recognise another agent CLI, see [Adding an agent runtime](adding-a-runtime.md).

```yaml
runtimes:
  pipeline:
    command: ["bin/run-pipeline"]
    label: Pipeline
    freshnessWindowMs: 60000
```

## Shortcuts

Each shortcut requires `label`, `project`, and `runtime`. Optional fields are `command`, `hotkeys`, and `avatar`.

```yaml
shortcuts:
  - label: Tests
    project: app
    runtime: shell
    command: ["npm", "test", "--", "--watch"]
    hotkeys: ["Ctrl+T"]
    avatar: elder-wizard
```

## Keybindings

`keybindings.leaveTerminalFocus` replaces the default terminal-exit chord list. Chords not listed here pass through to the terminal, so `Ctrl+D` retains its normal EOF/logout behaviour by default.

```yaml
keybindings:
  leaveTerminalFocus: ["Ctrl+Alt+]"]
```

## Discovery

Discovery rules support `worktrees`, `directories`, and `glob`. A directory rule can use `match`, `exclude`, and `maxDepth`.

```yaml
discovery:
  - name: code-projects
    type: directories
    path: ~/code
    match: ".git"
    exclude: ["node_modules", ".cache", "dist"]
    maxDepth: 2
  - name: app-worktrees
    type: worktrees
    path: ~/code/my-app
  - name: playgrounds
    type: glob
    path: ~/code/playground/*
```

## Status detection

Interactive programs such as editors and process monitors change terminal output because of user input or screen refreshes. `interactiveCommands` replaces Arcane's default list; `extraInteractiveCommands` extends it.

```yaml
status:
  extraInteractiveCommands:
    - my-custom-editor
```

The built-in list includes `nvim`, `vim`, `vi`, `nano`, `helix`, `hx`, `emacs`, `emacsclient`, `less`, `more`, `man`, `htop`, `btop`, `top`, `watch`, `lazygit`, `lazydocker`, `ranger`, `nnn`, `lf`, `yazi`, and `tmux`.

Ordered `rules` can override status detection for a terminal state that Arcane cannot infer generically. This example marks any matching Python poller idle whatever the Character is called:

```yaml
status:
  rules:
    - id: polling-worker-waiting
      match:
        runtimeId: shell
        command: '^python3$'
        lastLine: '^No work for [^;]+; checking again in [0-9]+s\.$'
      set:
        status: idle
```

`displayName`, `command`, and `lastLine` are JavaScript regular expressions; `projectId` and `runtimeId` are exact matches. All supplied match fields must match, rules run in order, and the first match wins. `lastLine` is the trimmed last non-empty line on the current captured screen, not a search through historical scrollback, so an old waiting message cannot override new work.

A rule can set `idle`, `working`, `attention`, or `error`. Non-idle outcomes may also set `activityText` and `activityTool`; idle outcomes always clear activity. Rules are trusted local configuration and are authoritative, so a broad rule can intentionally override built-in attention or error evidence. Keep patterns narrow, use single-quoted YAML strings for regexes, and restart Arcane Agents after changing them. Matched decisions expose reason code `custom-status-rule` and the rule ID through the existing status-debug endpoints.

## Prompt signatures

`status.promptSignatures` is an ordered, named list of runtime-scoped all-of signatures. Each signature has a unique `id`, a supported `runtime` (`claude`, `codex`, `opencode`, `omp`, or `antigravity`), and an `all` array of at least two distinct JavaScript regular-expression strings. A signature matches only when every pattern matches a line in the currently visible tmux pane after terminal-control sequences are stripped, whitespace is normalised, and each line is bounded to 1,024 characters; scrollback is never searched. Patterns that match empty text, use backreferences or lookaround, or contain ambiguous nested high-cardinality repetition are rejected so status polling cannot be blocked by pathological backtracking. The first matching signature wins.

Use `status.extraPromptSignatures` in `config.local.yaml` for additive machine-specific signatures. `promptSignatures` otherwise follows normal replacement semantics: defining it replaces the configured list, while `extraPromptSignatures` extends it. Native approval, question, error, and active-state detection remains authoritative over prompt signatures. When a signature matches, its ID is available as `decision.facts.promptSignatureId` in `status-debug`.

To create a signature from a Character's current screen, run `arcane-agents status learn-prompt "Name"`; use `--runtime`, `--id`, `--dry-run`, `--yes`, or `--json` to select the runtime, name the signature, preview without writing, skip confirmation, or emit machine-readable output. The command writes only `status.extraPromptSignatures` in `config.local.yaml`, preserves unrelated YAML, and requires a server restart before the override is used. It confirms before writing; without a TTY, mutation requires `--yes`. It refuses to write when it cannot infer safe structural patterns (and never prints captured pane content).

## tmux backend

```yaml
backend:
  tmux:
    socketName: arcane-agents
    sessionName: arcane-agents
    pollIntervalMs: 2500
```

The dedicated socket lets Arcane ship mouse- and clipboard-friendly tmux defaults without changing your main tmux configuration. `pollIntervalMs` has a minimum of 250 ms.

## External terminal

```yaml
terminal:
  externalCommand: ["wezterm", "start", "--"]
```

The external-terminal button runs this command with the terminal session's command added to the end, so any app that accepts a command to run will work. Other examples are `["alacritty", "-e"]` and `["kitty"]`. The default is `["xdg-terminal-exec"]`.

## Audio and avatars

```yaml
audio:
  enableSound: true

avatars:
  disabled:
    - gothic-witch
```

A disabled avatar is never used. A shortcut that asks for one gets a random avatar instead.

## Server

```yaml
server:
  host: 127.0.0.1
  port: 7600
  allowedHosts:
    - my-machine.my-tailnet.ts.net
```

`ARCANE_AGENTS_API_HOST` and `ARCANE_AGENTS_API_PORT` override these YAML values at startup.

`allowedHosts` lists extra names you open Arcane under. See [Remote access](remote-access.md).

## Named sessions

Named sessions run independent Arcane instances with separate SQLite databases and tmux sessions while sharing projects, runtimes, shortcuts, and other configuration.

```bash
arcane-agents start                         # default session
arcane-agents start --session side-project  # named session
arcane-agents start -s experiments
arcane-agents sessions list
arcane-agents sessions delete side-project
```

Two sessions cannot share a port, so give the second one its own when you start it. Commands that talk to the server, such as `spawn`, `list`, and `read`, need the same port:

```bash
ARCANE_AGENTS_API_PORT=7650 arcane-agents start --session side-project
ARCANE_AGENTS_API_PORT=7650 arcane-agents list --session side-project
```

The default database lives at `~/.local/state/arcane-agents/arcane-agents.db`. Named databases live under `~/.local/state/arcane-agents/sessions/<name>/arcane-agents.db`.
