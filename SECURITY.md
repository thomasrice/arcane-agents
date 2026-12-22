# Security

Arcane Agents controls real terminals. Anyone who can use its web interface can run commands as you, so reports are taken seriously.

## Reporting a vulnerability

Report it privately through [GitHub's security advisory form](https://github.com/thomasrice/arcane-agents/security/advisories/new). If the form is unavailable, open an issue asking for a private contact and leave out the details.

Please include the version, how you start Arcane, and the steps to reproduce the problem. Fixes go into the latest release only.

## What Arcane protects against

- **Other websites in your browser.** The server checks the `Host` and `Origin` headers of every request, including WebSocket connections. A way for another site to read data or act through Arcane is a vulnerability. Names you add to `server.allowedHosts` are trusted, so only add ones you control.
- **Messages between Characters.** Whispers are quoted before they reach a terminal, so their text cannot send keystrokes or commands. A way around that is a vulnerability.

## What it does not protect against

- **Other devices, when you bind to a network address.** Arcane has no login. By default it listens only on `127.0.0.1`. If you change `server.host`, any device that can reach the port can control your terminals. See [Network access and security](README.md#network-access-and-security).
- **Other people and programs on the same computer.** Any local account can reach the port, even with the default settings, so do not run Arcane on a computer you share with people you do not trust.
- **The agents themselves.** Arcane does not sandbox them or restrict what they can do.
