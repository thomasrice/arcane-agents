# Changelog

Changes that affect people using Arcane Agents. Versions follow [semantic versioning](https://semver.org/).

## Unreleased

## 1.4.0 (23/12/2026)

### Security

- Arcane now refuses requests from other websites. Previously, a page open in your browser could reach the server on your machine, read the list of Characters, and type into their terminals. Update if you run any earlier version.
- Dependencies with known vulnerabilities are updated, including the WebSocket library that carries terminal connections.

### Before you update

- Node.js 20.19 or newer in the 20 line, or 22.12 or newer, is required. Earlier releases could not start the server.
- If you open Arcane through a VPN name such as `*.ts.net` or through a reverse proxy, add that name to [`server.allowedHosts`](docs/remote-access.md#allowed-hostnames). IP addresses, `localhost`, and the machine's own hostname keep working.

### Added

- **Setup by an agent**: tell Claude Code or Codex to read the [setup guide](skills/arcane-agents/setup.md) and it installs and configures Arcane for you. `arcane-agents skill install` then teaches your agents to use it.
- `arcane-agents list` and `arcane-agents read`, to see Characters and their terminal text from the command line.
- **Whispers**: Characters can send each other messages, from the terminal or the control room. Idle Claude Code and Codex prompts receive them directly, which needs tmux 3.8 or newer. A delivered message starts a model turn, even with no browser open. To keep every message in the inbox, set `directDelivery: false` under `whispers:` in the config.
- **Phone support**: a full-screen map with a sliding terminal panel, touch gestures, text selection and copying, and reliable on-screen keyboard input.
- Paste an image into a terminal when Arcane is open on another computer.
- **Custom maps and avatars** in `~/.config/arcane-agents/assets/`, which updates never touch. Choose a map with `map: <name>`.
- **Privacy mode**, which masks Character names on the map and in the roster for screenshots. It does not hide terminal output or message text.
- `arcane-agents spawn`, to create a Character from the command line with a prompt and avatar, and get a link to it.
- Status detection for Antigravity CLI.
- `terminal.externalCommand`, to choose the app behind the external-terminal button, including on macOS.
- Status rules and prompt signatures you can define yourself, and `arcane-agents status learn-prompt` to create a signature from a live screen.
- Keyboard-first Character search, per-Character silencing, and a volume control for voice lines.
- Shift+PageUp, PageDown, Up, and Down scroll the terminal.

### Changed

- The project for the folder Arcane was started in no longer appears once you have projects of your own.
- Each open terminal view has its own tmux session, so switching Characters in one browser no longer switches another.
- Space and Shift+Space step through every Character that needs attention.
- The map zooms in further, and labels scale with it.
- Finished work stays marked for review across browsers and restarts.
- Characters stay on the map when their terminal disappears.
- The newest Characters appear first in the roster.
- The npm package is about half its former size.

### Fixed

- `arcane-agents setup` failed on a new install, because an empty `status:` section in the example config was rejected.
- Closing a terminal while the browser was resizing it could stop the whole server.
- Quiet foreground commands such as `ssh` no longer count as finished.
- Claude Code and Codex asking whether to trust a folder, and Claude Code asking for approval in a narrow panel, now count as needing attention.
- An agent that starts Arcane no longer passes its own session details to every Character.
- Status detection for current versions of Claude Code, Codex, and Oh My Pi, including several cases that showed the wrong state.

## 1.3.1 (22/07/2026)

See the [commit history](https://github.com/thomasrice/arcane-agents/commits/v1.3.1) for this and earlier versions.
