# Remote access

Arcane listens only on this computer by default. You can open it from a phone or another computer on a private network.

> [!WARNING]
> Arcane Agents does not provide built-in authentication. Binding to `0.0.0.0` exposes the UI, API, and terminal WebSocket to every device that can reach the port. Use a trusted LAN, firewall, or authenticated private VPN such as Tailscale. Never expose the port directly to the public internet.

Set the address in the config and restart Arcane:

```yaml
server:
  host: 0.0.0.0
```

To try it once without changing the config, run `ARCANE_AGENTS_API_HOST=0.0.0.0 arcane-agents`. Use the address of one network interface instead of `0.0.0.0` to limit who can connect.

## Allowed hostnames

Because there is no login, the server checks the `Host` and `Origin` headers of every request, so other websites open in your browser cannot reach your terminals. If you open Arcane through a name it does not recognise, it answers `403` and names the setting to change.

Arcane answers browsers only when the address bar shows an IP address, `localhost`, or the machine's own hostname, and only accepts actions from its own pages. List any other name you use in `allowedHosts`, such as a VPN name or the public name of an HTTPS reverse proxy. A leading dot (`.example.com`) covers subdomains. Configure a reverse proxy to pass the original `Host` header through (nginx replaces it by default) or to serve only the names you intend, because Arcane cannot check a name the proxy has hidden. `ARCANE_AGENTS_ALLOWED_HOSTS` adds comma-separated names at startup.

```yaml
server:
  allowedHosts:
    - my-machine.my-tailnet.ts.net
```

## Clipboard

Drag-select text in an embedded terminal to copy it to the clipboard of the computer viewing Arcane Agents, not merely the host running the tmux session. tmux emits the selection through OSC 52 and the browser writes it locally.

Over plain `http://<host>:7600`, the modern asynchronous clipboard API is unavailable, so Arcane uses a legacy copy fallback during the mouse gesture. For native clipboard access across a tailnet, expose the local app through HTTPS—for example with Tailscale Serve—add the resulting `*.ts.net` name to `server.allowedHosts`, and browse that URL.

Paste an image into an embedded terminal with your usual paste shortcut, even from another computer. Arcane saves it on the computer running the agent, in `~/.local/state/arcane-agents/pasted-images`, and pastes its path, which Claude Code and Codex attach as an image. Images are deleted after a week.

Programs inside a pane cannot read the viewer's clipboard through this path. Hold `Shift` while dragging to use ordinary browser text selection instead of tmux selection.
