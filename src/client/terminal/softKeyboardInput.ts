import type { Terminal } from "@xterm/xterm";

// On-screen keyboard input for the embedded terminal on touch devices.
//
// Phone keyboards type into xterm's hidden textarea, which xterm only empties on
// Enter, Ctrl+C or blur. xterm then works out what was typed by assuming text is
// only ever appended (`newValue.replace(oldValue, "")`). Tapping a suggestion or an
// autocorrection *replaces* the current word, the old value is no longer a prefix,
// and xterm sends the whole textarea again: a burst of duplicated text.
//
// Here the textarea's edits are diffed against the last value seen: whatever the
// keyboard removed is sent as backspaces and whatever it added as text, so a
// replaced word arrives as "delete the old word, type the new one". Keys xterm
// handles itself (Enter, Backspace on an empty field, arrows) still go to xterm.

const DEL = "\x7f";

export function softKeyboardEdit(previous: string, next: string): string {
  let shared = 0;
  const limit = Math.min(previous.length, next.length);
  while (shared < limit && previous[shared] === next[shared]) {
    shared += 1;
  }
  // Delete and retype whole code points, not halves of a surrogate pair.
  while (shared > 0 && isLowSurrogate(next.charCodeAt(shared))) {
    shared -= 1;
  }
  const removed = Array.from(previous.slice(shared)).length;
  return DEL.repeat(removed) + next.slice(shared);
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

export function attachSoftKeyboardInput(container: HTMLElement, terminal: Terminal): () => void {
  // A coarse pointer, or touch points on a device that cannot hover.
  const touchDevice =
    window.matchMedia("(pointer: coarse)").matches ||
    (navigator.maxTouchPoints > 0 && window.matchMedia("(hover: none)").matches);
  if (!touchDevice) {
    return () => undefined;
  }

  let lastValue = "";
  let resyncTimer: ReturnType<typeof setTimeout> | null = null;

  const textarea = (): HTMLTextAreaElement | undefined => terminal.textarea;
  const fromTextarea = (event: Event) => event.target instanceof HTMLTextAreaElement && event.target === textarea();

  const flush = () => {
    const field = textarea();
    if (!field) {
      return;
    }
    const value = field.value;
    if (value === lastValue) {
      return;
    }
    const data = softKeyboardEdit(lastValue, value);
    lastValue = value;
    if (data) {
      terminal.input(data, true);
    }
  };

  // Let xterm's own handling run, then adopt whatever it left in the textarea
  // (it clears it on Enter and Ctrl+C).
  const resyncSoon = () => {
    if (resyncTimer) {
      clearTimeout(resyncTimer);
    }
    resyncTimer = setTimeout(() => {
      resyncTimer = null;
      lastValue = textarea()?.value ?? "";
    }, 0);
  };

  // Text edits from the keyboard: keep them from xterm and send the diff instead.
  const handleTextEdit = (event: Event) => {
    if (!fromTextarea(event)) {
      return;
    }
    event.stopImmediatePropagation();
    if (event.type === "input" || event.type === "compositionend") {
      flush();
    }
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (!fromTextarea(event)) {
      return;
    }
    // 229 is the keyboard's "composition in progress" code: the real change shows
    // up as an input event, so xterm must not also try to guess it.
    if (event.keyCode === 229 || event.isComposing) {
      event.stopImmediatePropagation();
      return;
    }
    resyncSoon();
  };

  const handleFocusChange = () => {
    lastValue = textarea()?.value ?? "";
  };

  const textEvents = ["compositionstart", "compositionupdate", "compositionend", "input"] as const;
  for (const type of textEvents) {
    container.addEventListener(type, handleTextEdit, true);
  }
  container.addEventListener("keydown", handleKeyDown, true);
  container.addEventListener("focusin", handleFocusChange, true);
  container.addEventListener("focusout", handleFocusChange, true);

  return () => {
    if (resyncTimer) {
      clearTimeout(resyncTimer);
    }
    for (const type of textEvents) {
      container.removeEventListener(type, handleTextEdit, true);
    }
    container.removeEventListener("keydown", handleKeyDown, true);
    container.removeEventListener("focusin", handleFocusChange, true);
    container.removeEventListener("focusout", handleFocusChange, true);
  };
}
