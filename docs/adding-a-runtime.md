# Adding an agent runtime

A runtime adapter teaches Arcane to recognise an agent CLI and read its screen. Without one, the agent still works in Arcane, but its status falls back to the generic rules used for shells.

Adding an agent takes three edits:

1. Add its id to `agentRuntimeIds` in `src/shared/types.ts`. The list is in priority order, which matters only when one worker could match two agents. Prompt signatures and `status learn-prompt --runtime` accept the ids in this list.
2. Create `src/server/status/runtimes/<name>.ts` exporting a `RuntimeAdapter`.
3. Register it in `adaptersById` in `src/server/status/runtimes/adapter.ts`. The type checker reports it if you forget.

`decide.ts` never names a runtime, so it should not need changing. If a new agent behaves in a way the adapter fields cannot express, add a field that describes the behaviour rather than a check for the agent's id.

## Writing the adapter

`RuntimeAdapter` in `adapter.ts` documents every field. `omp.ts` is a good starting point.

- **Recognition.** `namePattern` is tested against the runtime id, launch binary, and foreground command. `processPattern` is tested against the process's command line, which is how an agent hosted by `node` or `python` is found.
- **Reading the screen.** `detect(output)` returns the signals below, from one pass over the captured pane.
- **Policy.** Optional fields cover the ways agents differ, such as an input box that stays visible while the agent works (`promptProvesIdle: false`).

| Signal | Meaning | Result |
|---|---|---|
| `active` | A turn is running now | working |
| `prompt` | The agent is parked at its input prompt | idle |
| `awaitingInput` | It asked a question and needs an answer | attention |
| `awaitingApproval` | It needs permission to continue | attention |
| `backgroundWork` | The turn ended, but the agent will resume by itself | working |
| `activityText` | A short label for the map | display only |

Base `active` on something that is on screen only during a turn, such as a live spinner or an "esc to interrupt" hint. Words left in scrollback stay there after the agent finishes and cause false working states.

## Checking it

Capture real panes in each state and compare them with what `detect` returns. Replace `arcane-agents` with your `backend.tmux.socketName` if you changed it:

```bash
tmux -L arcane-agents list-panes -a -F '#{pane_id} #{pane_current_command}'
tmux -L arcane-agents capture-pane -p -t '<pane_id>' | tail -60
```

Then run the agent in Arcane and watch `/api/workers/<id>/status-history`, which records the reason for every status change. The [debugging skill](../.agents/skills/arcane-agents-debugging/SKILL.md) covers this in detail.

`arcane-agents status learn-prompt` needs at least two stable patterns on the idle screen. If its generic patterns do not fit the new agent, add one to `src/server/cli/learnPromptGenerator.ts`.

Direct Whisper delivery is separate. It supports Claude Code and Codex, and other agents use the inbox.
