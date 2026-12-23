# Set up Arcane Agents

These steps are for an AI agent setting up Arcane Agents on the user's computer. Do them in order, and skip any that are already done. When you finish, the user should have the control room open with their own projects in it.

Ask the user before you:

- run anything with `sudo`, or install tmux or Node.js
- change `server.host`. Arcane has no login, so anyone who can reach the port can control the user's terminals.
- add options that skip permission prompts, such as `--dangerously-skip-permissions`

## 1. Check the computer

```bash
uname -s; node --version; tmux -V; arcane-agents --version
arcane-agents list projects                       # lists projects only if Arcane 1.4.0+ is already running
curl -sI http://127.0.0.1:7600 | head -1          # any reply means port 7600 is taken
```

- Arcane runs on Linux, macOS, and WSL2. On Windows, work inside WSL2.
- Node.js must be 20.19 or newer in the 20 line, or 22.12 or newer.
- tmux is required. Version 3.8 or newer also lets agents receive messages directly. Older versions work without that.
- This guide needs Arcane 1.4.0 or newer. If the installed version is older, update it with the command in step 2. If it is already running, find out how the user starts it (for example, a systemd service) and restart it that way in step 4.
- If a different program is using port 7600, choose another port in step 3.

## 2. Install it

```bash
npm install -g arcane-agents@latest
arcane-agents setup
```

`setup` creates `~/.config/arcane-agents/config.yaml` if there isn't one, and checks everything Arcane needs. If tmux is missing, it prints the install command for this computer.

If the install fails, stop and tell the user why. If npm reports `EACCES`, do not use `sudo`. Install to a folder the user owns with `npm install -g --prefix ~/.local arcane-agents@latest`, and make sure `~/.local/bin` is on their `PATH`.

## 3. Add the user's agents and projects

Find which agents they have:

```bash
for agent in claude codex opencode omp agy; do command -v "$agent"; done
```

Ask which projects to add, unless they have said. You can suggest folders you already know about.

If the user says they have an agent that this did not find, use its full path in the config.

Then edit `~/.config/arcane-agents/config.yaml`. The starter file already has `projects`, `runtimes`, `shortcuts`, and `server` sections, so add to those instead of repeating them. Give every shortcut a different hotkey. Keep anything the user has already added, and include only the agents you found. For example:

```yaml
projects:
  my-app:
    path: ~/code/my-app
    shortName: app
    label: My App

runtimes:
  claude:
    command: ["claude"]
    label: Claude Code
  codex:
    command: ["codex"]
    label: Codex
  # The same pattern works for opencode, omp, and agy.
  shell:
    command: ["bash"]
    label: Shell

shortcuts:
  - label: App Claude
    project: my-app
    runtime: claude
    hotkeys: ["Ctrl+Alt+2"]

```

If a different program is using port 7600, change `server.port` too.

If the user already runs Arcane, add their projects to that one. Do not start a second Arcane beside it: both would use the same database and mark each other's Characters as unavailable.

- Runtime commands do not go through a shell, so aliases do not work. Use the real program and list each argument separately.
- If the user has many projects in one folder, use a `discovery` rule instead of listing them. See the [configuration reference](https://github.com/thomasrice/arcane-agents/blob/main/docs/configuration.md).

Check the result:

```bash
arcane-agents doctor
```

## 4. Start it

Start the server in its own tmux session, so it keeps running after you finish:

```bash
tmux -L arcane-server new-session -d -s server arcane-agents
sleep 3; arcane-agents list projects
```

The second command asks the running server, on whichever port you configured, so it should list the user's projects. If it fails, run `arcane-agents` directly to see the error.

Restart the server after changing the config. Characters keep running, because they live on a different tmux server. If the user starts Arcane some other way, restart it that way instead:

```bash
tmux -L arcane-server kill-session -t server
tmux -L arcane-server new-session -d -s server arcane-agents
```

## 5. Teach their agents to use it

```bash
arcane-agents skill install
```

This adds the `arcane-agents` skill for Claude Code, Codex, and OpenCode. Other agents can read the same guide by running `arcane-agents skill`. Agents started afterwards know how to start Characters, check on them, and send messages.

## 6. Finish

Open `http://127.0.0.1:7600` for the user, or give them the link, with your port if you changed it. Then tell them briefly:

- what you installed and which projects and agents you added
- to click the **+** button below the map to start an agent, click a Character to open its terminal, and press `?` for the keyboard shortcuts
- that they can ask any new agent session to start or check on Characters
- how to start Arcane again after a restart of the computer: `tmux -L arcane-server new-session -d -s server arcane-agents`

If an older Arcane is also installed, use the full path to the new one in that command. `command -v arcane-agents` shows which one runs by default.

Do not start any agents for them unless they ask.
