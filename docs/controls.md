# Keyboard and mouse controls

Press `?` in Arcane Agents for the live shortcut reference. The panel is generated from the same registry that handles the keys, so the displayed controls stay in sync with the application.

## Selection and groups

| Keys | Action |
|---|---|
| `Tab` / `Shift+Tab` | Select the next or previous agent; inside a group, cycle focused members. |
| `Space` / `Shift+Space` | Cycle forwards or backwards through the current review session, centring each agent. |
| `.` / `Shift+.` / `,` | Cycle idle agents only. |
| Backtick / `Shift+Backtick` | Cycle populated control groups forwards or backwards and open the first member. |
| `Ctrl+1–0` | Assign selected agents to a control group. |
| `1–0` | Select a control group and open its group page. |
| `J` / `K` | Move the selection cursor through group and roster lists. |
| `N` | Jump to the summon list in the roster. |
| `C` | Focus the Rally Command input on a selected group page. `$NAME` in a command becomes each Character's name. |

The first `Space` snapshots every agent currently ready for review or needing input; the first `Shift+Space` starts from the end of that snapshot. Acknowledging an agent does not remove it from the session, and newly ready agents are appended. Manual selection, deselection, or `Esc` ends the session, so the next Space gesture builds a fresh queue.

## Movement and layout

| Keys or gesture | Action |
|---|---|
| `W/A/S/D` or arrows | Move selected agents smoothly while held. |
| `Shift+W/A/S/D` or `Shift+arrows` | Pan the map. |
| Right-click | Send selected agents to the clicked destination. |
| Right-drag | Pan the map with the pointer. |
| Left-drag empty map | Marquee-select agents. |
| Shift-click agent | Add or remove one agent from the selection. |
| `+` / `-` | Zoom in or out. |
| `[` / `]` | Resize map and terminal columns. |
| `Shift+[` / `Shift+]` | Jump the split to either edge. |
| `=` | Reset the split. |

## Agent actions and overlays

| Keys | Action |
|---|---|
| `Enter` | Activate the highlighted item or focus the selected terminal. |
| `R` | Rename the selected agent or group. |
| `M` | Toggle movement mode for selected agents. |
| `S` | Scatter a selected group across the map. |
| `P` | Open the respawn confirmation. |
| `K` | Open the kill confirmation for selected agents. |
| `Shift+K` | Kill the highlighted roster agent after confirmation. |
| `G` | Search Character names and jump to a matching terminal. |
| `/` | Open the command palette. |
| `?` | Toggle the keyboard shortcut reference. |
| `Esc` | Close an overlay or dialog, then clear selection. |
| `Ctrl+Alt+]` | Leave terminal focus; configurable through `keybindings.leaveTerminalFocus`. |
