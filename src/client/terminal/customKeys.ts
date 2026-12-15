// Custom key sequences sent directly over the terminal WebSocket instead of
// letting xterm.js handle them locally.
// - Shift+Enter sends a literal newline so coding agents insert a line break.
// - Shift+PageUp / Shift+PageDown emit xterm S-PPage / S-NPage sequences so
//   tmux's arcane-terminal key table scrolls its scrollback buffer (xterm.js
//   otherwise swallows Shift+PageUp/Down to scroll its empty local viewport).
// Shift+ArrowUp / Shift+ArrowDown already emit \x1b[1;2A and \x1b[1;2B natively.
const shiftOnlySequences: Record<string, string> = {
  Enter: "\n",
  PageUp: "\x1b[5;2~",
  PageDown: "\x1b[6;2~"
};

export function mapCustomTerminalKey(
  event: Pick<KeyboardEvent, "type" | "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey">
): string | undefined {
  if (
    event.type !== "keydown" ||
    !event.shiftKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  ) {
    return undefined;
  }

  return shiftOnlySequences[event.key];
}
