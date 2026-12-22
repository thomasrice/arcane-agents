<div align="center">

# Arcane Agents

**See all your AI agents on one map, and know which one needs you.**

Run Claude Code, Codex, OpenCode, or any other terminal program as a pixel-art character. Each one keeps its real terminal, one click away.

<p>
  <a href="https://github.com/thomasrice/arcane-agents/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/thomasrice/arcane-agents/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://www.npmjs.com/package/arcane-agents"><img alt="npm" src="https://img.shields.io/npm/v/arcane-agents.svg"></a>
  <img alt="Linux, macOS, and WSL2" src="https://img.shields.io/badge/platform-Linux%20%7C%20macOS%20%7C%20WSL2-6b7280">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

[Quick start](#quick-start) · [Features](#features) · [Use it from your agents](#use-it-from-your-agents) · [Docs](#docs)

</div>

![Eight characters on a map. One is orange because Claude Code is waiting for approval, and its terminal is open beside the map.](docs/images/control-room.webp)

Orange means an agent is waiting for you. Gold means it has finished. Everything runs on your own computer, with no account or hosted service.

## Quick start

### Let your agent do it

Paste this into Claude Code, Codex, or any agent that can run commands:

```text
Set up Arcane Agents for me, following this guide:
https://raw.githubusercontent.com/thomasrice/arcane-agents/main/skills/arcane-agents/setup.md
```

It installs Arcane, adds your projects and agents, starts it, and gives you the link.

### Or do it yourself

You need [tmux](https://github.com/tmux/tmux/wiki/Installing) and Node.js 20.19+ or 22.12+.

```bash
npm install -g arcane-agents
arcane-agents setup          # checks your computer and creates a config file
arcane-agents config edit    # add your projects and agents
arcane-agents                # start it
```

Open [http://127.0.0.1:7600](http://127.0.0.1:7600), then press `+` to start your first agent.

On Windows, run it inside WSL2. To update later, run `npm install -g arcane-agents@latest`.

## See it in action

<p align="center">
  <video src="https://github.com/user-attachments/assets/b85ee107-17f4-4a78-b546-71951adeabd3" controls width="720"></video>
</p>

[Watch on YouTube](https://youtu.be/vOUcloQTCoQ)

## Features

**Know who needs you.** Arcane reads the state of Claude Code, Codex, OpenCode, Oh My Pi, and Antigravity CLI. It shows which are working, waiting for an answer, or finished. Press `Space` to step through every agent that needs attention.

**Keep your real terminals.** Each character is a tmux window, so agents keep running when you close the browser. Open one in the page or in your own terminal app.

**Work with a whole team.** Start several agents at once, put them in control groups, and send one command to all of them. Arcane can find projects and Git worktrees for you.

**Let agents talk to each other.** With [Whispers](docs/whispers.md), a tester can tell a developer what broke, and the developer can reply.

<p align="center"><img src="docs/images/whispers.webp" alt="A message from one character to another, asking it to update the search page" width="560"></p>

**Check in from your phone.** The full map and terminals work on a small screen, over your [private network](docs/remote-access.md).

<p align="center"><img src="docs/images/phone.webp" alt="The map and an agent's terminal on a phone" width="560"></p>

**Make it yours.** Add your own [maps, characters, and voice lines](docs/custom-maps-and-avatars.md). Privacy mode masks character names when you share a screenshot.

## Use it from your agents

Your agents can use Arcane too. Install the skill once:

```bash
arcane-agents skill install
```

New Claude Code, Codex, and OpenCode sessions can then start agents you can watch, check on them, and send messages. For example, you could ask:

> Start two agents in Arcane: one to fix the failing tests, and one to review the API docs. Tell me when they finish.

The skill uses ordinary commands, so you can run them yourself:

```bash
arcane-agents spawn --project my-app --runtime claude --name "Test fixer" \
  --prompt "Fix the failing tests."
arcane-agents list
arcane-agents read "Test fixer"
```

## Configure it

Arcane reads `~/.config/arcane-agents/config.yaml`. A project is a folder, and a runtime is a command to run in it:

```yaml
projects:
  my-app:
    path: ~/code/my-app
    shortName: app

runtimes:
  claude:
    command: ["claude"]
    label: Claude Code

shortcuts:
  - label: App Claude
    project: my-app
    runtime: claude
    hotkeys: ["Ctrl+Alt+1"]
```

Restart Arcane after a change. The [configuration reference](docs/configuration.md) covers everything else.

## Handy keys

| Keys | Action |
|---|---|
| `Space` | Go to the next agent that needs you |
| `/` | Search for something to start |
| `G` | Find a character by name |
| `Enter` / `Ctrl+Alt+]` | Type in the terminal / leave it |
| `W` `A` `S` `D` | Move the selected characters |
| `Ctrl+1`–`0`, then `1`–`0` | Save a control group, then select it |
| `?` | Show every shortcut |

## Security

> [!WARNING]
> Arcane has no login. It listens only on your own computer by default. If you open it to a network, anyone who can reach the port can control your terminals, so use a private VPN and never expose it to the internet. See [Remote access](docs/remote-access.md).

## Docs

- [Configuration](docs/configuration.md)
- [Keyboard and mouse controls](docs/controls.md)
- [Whispers](docs/whispers.md)
- [Remote access](docs/remote-access.md)
- [Custom maps and avatars](docs/custom-maps-and-avatars.md)
- [Adding an agent runtime](docs/adding-a-runtime.md)
- [Changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md) and [security policy](SECURITY.md)

Arcane Agents is available under the [MIT License](LICENSE).
