import type { Terminal } from "@xterm/xterm";

// On-screen keyboard input for the embedded terminal on touch devices.
//
// Phone keyboards type into xterm's hidden textarea, which xterm only empties on
// Enter, Ctrl+C or blur. xterm then works out what was typed by assuming text is
// only ever appended (`newValue.replace(oldValue, "")`). Tapping a suggestion or an
// autocorrection *replaces* a word, the old value is no longer a prefix, and xterm
// sends the whole textarea again: a burst of duplicated text.
//
// Here the textarea is mirrored into the terminal instead. Each edit is diffed
// against the last value seen and replayed at the right place: the terminal cursor
// is moved with arrow keys to the end of the changed span, the removed characters
// are deleted with backspaces and the new ones typed. Cursor moves inside the
// textarea (for example tapping back into an earlier word) move the terminal
// cursor too. Keys xterm handles itself (Enter, Ctrl+C, arrows, Backspace on an
// empty field) still go to xterm, and the mirror is adjusted to match.
//
// Tapping the terminal can move the program's own cursor (Claude Code puts its
// cursor where you tap) to a spot the textarea knows nothing about. A tap therefore
// starts the keyboard afresh with an empty textarea, so later edits apply at the
// program's cursor instead of being replayed against stale text.

const DEL = "\x7f";
const LEFT = "\x1b[D";
const RIGHT = "\x1b[C";

export interface MirrorState {
  value: string;
  /** Terminal cursor position, as a UTF-16 index into `value`. */
  cursor: number;
}

export interface MirrorUpdate {
  data: string;
  state: MirrorState;
}

function codePointCount(text: string): number {
  return Array.from(text).length;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function cursorMove(text: string, from: number, to: number): string {
  if (to < from) {
    return LEFT.repeat(codePointCount(text.slice(to, from)));
  }
  return RIGHT.repeat(codePointCount(text.slice(from, to)));
}

/**
 * Terminal input that turns `state` into `next` with the terminal cursor ending at
 * `nextCursor`: move to the end of the changed span, backspace over what was
 * removed, type what was added, then move to where the keyboard's cursor is.
 */
export function mirrorSoftKeyboardEdit(state: MirrorState, next: string, nextCursor: number): MirrorUpdate {
  const previous = state.value;
  let data = "";
  let cursor = Math.min(Math.max(0, state.cursor), previous.length);

  if (next !== previous) {
    const limit = Math.min(previous.length, next.length);
    let prefix = 0;
    while (prefix < limit && previous[prefix] === next[prefix]) {
      prefix += 1;
    }
    while (prefix > 0 && isLowSurrogate(next.charCodeAt(prefix))) {
      prefix -= 1;
    }

    let suffix = 0;
    while (
      suffix < limit - prefix &&
      previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]
    ) {
      suffix += 1;
    }
    while (suffix > 0 && isLowSurrogate(previous.charCodeAt(previous.length - suffix))) {
      suffix -= 1;
    }

    const removedEnd = previous.length - suffix;
    const inserted = next.slice(prefix, next.length - suffix);
    data += cursorMove(previous, cursor, removedEnd);
    data += DEL.repeat(codePointCount(previous.slice(prefix, removedEnd)));
    data += inserted;
    cursor = prefix + inserted.length;
  }

  const target = Math.min(Math.max(0, nextCursor), next.length);
  data += cursorMove(next, cursor, target);
  return { data, state: { value: next, cursor: target } };
}

function isTouchDevice(): boolean {
  // A coarse pointer, or touch points on a device that cannot hover.
  return (
    window.matchMedia("(pointer: coarse)").matches ||
    (navigator.maxTouchPoints > 0 && window.matchMedia("(hover: none)").matches)
  );
}

export function attachSoftKeyboardInput(container: HTMLElement, terminal: Terminal): () => void {
  if (!isTouchDevice()) {
    return () => undefined;
  }

  let state: MirrorState = { value: "", cursor: 0 };
  let resyncTimer: ReturnType<typeof setTimeout> | null = null;

  const textarea = (): HTMLTextAreaElement | undefined => terminal.textarea;
  const fromTextarea = (event: Event) => event.target instanceof HTMLTextAreaElement && event.target === textarea();

  const keyboardCursor = (field: HTMLTextAreaElement) =>
    field.selectionDirection === "backward" ? field.selectionStart : field.selectionEnd;

  const flush = () => {
    const field = textarea();
    if (!field) {
      return;
    }
    const update = mirrorSoftKeyboardEdit(state, field.value, keyboardCursor(field));
    state = update.state;
    if (update.data) {
      terminal.input(update.data, true);
    }
  };

  const adoptTextarea = () => {
    const field = textarea();
    const value = field?.value ?? "";
    state = { value, cursor: field ? keyboardCursor(field) : value.length };
  };

  // Text edits from the keyboard: keep them from xterm and mirror them instead.
  const handleTextEdit = (event: Event) => {
    if (!fromTextarea(event)) {
      return;
    }
    event.stopImmediatePropagation();
    if (event.type === "input" || event.type === "compositionend") {
      flush();
    }
  };

  // Cursor moves within the textarea (no text change) move the terminal cursor.
  const handleSelectionChange = () => {
    const field = textarea();
    if (field && document.activeElement === field && field.value === state.value) {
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

    const field = textarea();
    if (!field) {
      return;
    }

    // xterm sends these to the terminal and cancels the event, so the textarea does
    // not change: apply the same change to the textarea and the mirror.
    const { value, cursor } = state;
    let mirrored: MirrorState | null = null;
    if (event.key === "ArrowLeft" && cursor > 0) {
      const step = isLowSurrogate(value.charCodeAt(cursor - 1)) ? 2 : 1;
      mirrored = { value, cursor: cursor - step };
    } else if (event.key === "ArrowRight" && cursor < value.length) {
      const step = isLowSurrogate(value.charCodeAt(cursor + 1)) ? 2 : 1;
      mirrored = { value, cursor: cursor + step };
    } else if (event.key === "Backspace" && cursor > 0) {
      const step = isLowSurrogate(value.charCodeAt(cursor - 1)) ? 2 : 1;
      mirrored = { value: value.slice(0, cursor - step) + value.slice(cursor), cursor: cursor - step };
    }

    if (resyncTimer) {
      clearTimeout(resyncTimer);
    }
    resyncTimer = setTimeout(() => {
      resyncTimer = null;
      const current = textarea();
      if (!current) {
        return;
      }
      if (mirrored && current.value === value) {
        current.value = mirrored.value;
        current.setSelectionRange(mirrored.cursor, mirrored.cursor);
        state = mirrored;
      } else if (current.value !== state.value) {
        // xterm emptied the textarea (Enter, Ctrl+C) or otherwise changed it.
        adoptTextarea();
      }
    }, 0);
  };

  const handleTap = (event: MouseEvent) => {
    const field = textarea();
    if (!field || !(event.target instanceof Element) || !event.target.closest(".xterm-screen")) {
      return;
    }
    field.value = "";
    state = { value: "", cursor: 0 };
  };

  const textEvents = ["compositionstart", "compositionupdate", "compositionend", "input"] as const;
  for (const type of textEvents) {
    container.addEventListener(type, handleTextEdit, true);
  }
  container.addEventListener("keydown", handleKeyDown, true);
  container.addEventListener("mousedown", handleTap, true);
  container.addEventListener("focusin", adoptTextarea, true);
  container.addEventListener("focusout", adoptTextarea, true);
  document.addEventListener("selectionchange", handleSelectionChange);

  return () => {
    if (resyncTimer) {
      clearTimeout(resyncTimer);
    }
    for (const type of textEvents) {
      container.removeEventListener(type, handleTextEdit, true);
    }
    container.removeEventListener("keydown", handleKeyDown, true);
    container.removeEventListener("mousedown", handleTap, true);
    container.removeEventListener("focusin", adoptTextarea, true);
    container.removeEventListener("focusout", adoptTextarea, true);
    document.removeEventListener("selectionchange", handleSelectionChange);
  };
}
