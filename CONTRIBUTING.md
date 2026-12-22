# Contributing

Bug reports, fixes, and support for more agents are welcome. For a larger change, please open an issue first so we can agree on the approach.

## Setting up

You need tmux and Node.js 20.19+ or 22.12+. CI uses Node.js 22.

`npm run dev` stops whatever is using ports 7600 and 7601, including an Arcane you already have running. To leave that one alone, use the separate instance below instead.

```bash
git clone https://github.com/thomasrice/arcane-agents.git
cd arcane-agents
npm install
npm run cli -- setup
npm run dev
```

The app runs at [http://127.0.0.1:7600](http://127.0.0.1:7600), and its API on port 7601. To open it from another device, run `npm run dev -- --host`, adding `--allow-host <name>` if you use a hostname.

To run your changes beside an Arcane you already use, build them and start a named session, which has its own database and tmux socket:

```bash
npm run build
ARCANE_AGENTS_API_PORT=7650 node dist/server/cli.js start --session dev
```

## Finding your way around

- [AGENTS.md](AGENTS.md) maps the source tree.
- [Characters](docs/contexts/characters/CONTEXT.md) defines the words used in the interface and code.
- [Adding an agent runtime](docs/adding-a-runtime.md) covers support for another agent CLI.
- [Custom maps and avatars](docs/custom-maps-and-avatars.md) covers artwork.
- [Status debugging](#status-debugging) helps when a Character shows the wrong state.

A few rules keep the code easy to change:

- Settings that differ between people belong in the config file. Add them to `src/server/config/schema.ts`, `src/shared/types.ts`, `config.example.yaml`, and the README.
- Database changes are new entries at the end of `migrations` in `src/server/persistence/database.ts`. Entries that have shipped are never edited.
- Differences between agents belong in their runtime adapters.

## How it works

```mermaid
flowchart LR
    B[React control room] <-->|HTTP + WebSocket| S[Arcane server]
    S <-->|PTY stream| P[node-pty]
    P <-->|attach + input| T[Dedicated tmux server]
    T --> C[Claude Code]
    T --> X[Codex / OpenCode / OMP]
    T --> R[Shells and custom runtimes]
    S <--> D[(Local SQLite state)]
```

The browser owns the visual control room and terminal viewer. The server owns orchestration, persistence, tmux reconciliation, process inspection, and status decisions. The agents themselves remain ordinary terminal programs.

## Status debugging

Set `ARCANE_AGENTS_STATUS_TRACE=transitions` to log status changes or `ARCANE_AGENTS_STATUS_TRACE=verbose` to log every evaluation.

```bash
ARCANE_AGENTS_STATUS_TRACE=transitions npm run dev:server
```

Debug endpoints:

- `GET /api/status-debug` — all workers, including transition flap counts
- `GET /api/workers/:workerId/status-debug` — recent evaluations and decision facts
- `GET /api/workers/:workerId/status-history` — status transition history
- `GET /api/workers/:workerId/status-fixture` — export the current or a recent transition as a reproducible integration-test fixture

## Before you open a pull request

```bash
npm run typecheck
npm run lint
npm run test:ci
npm run build
```

Also try the change in the running app. For interface changes, check a phone-sized window and include a screenshot. Remove private names, paths, and session details from screenshots and captured terminal text.

Describe the problem in the pull request as well as the change, and add a line to the Unreleased section of the [changelog](CHANGELOG.md) if people using Arcane will notice it.

By contributing, you agree that your work is released under the [MIT licence](LICENSE).
