import type { Terminal } from "@xterm/xterm";

// Pasting an image into a program that may run on another computer.
//
// An agent handles Ctrl+V by reading the clipboard of the machine it runs on, which
// is the wrong one when Arcane is open remotely. The browser has the right one, so
// the image is uploaded and its path on the server is pasted instead. Agents turn a
// pasted image path into an attachment.
//
// A paste event carries the image even over plain http, where the clipboard API is
// unavailable. xterm normally consumes Ctrl+V, so no paste event would fire: let the
// browser have the key, then send it on to the program if there was no image.

const ctrlV = "\x16";

/** Browsers without Ctrl+V paste (macOS) fire no paste event, so the key goes through after this. */
const pasteEventWaitMs = 100;

interface ImagePasteOptions {
  /** Sends keys to the program, unchanged. */
  send: (data: string) => void;
  /** Uploads an image and pastes its path. */
  pasteImage: (image: File) => void;
}

export interface ImagePasteHandler {
  /** True when the key is Ctrl+V, which xterm must then leave alone. */
  handleKey: (event: KeyboardEvent) => boolean;
  detach: () => void;
}

export function attachImagePaste(container: HTMLElement, { send, pasteImage }: ImagePasteOptions): ImagePasteHandler {
  let pendingKey: ReturnType<typeof setTimeout> | undefined;

  const takePendingKey = (): boolean => {
    const wasPending = pendingKey !== undefined;
    clearTimeout(pendingKey);
    pendingKey = undefined;
    return wasPending;
  };

  const onPaste = (event: ClipboardEvent): void => {
    const fromCtrlV = takePendingKey();
    const image = imageFrom(event.clipboardData);
    if (!image && !fromCtrlV) {
      return; // Ordinary text paste, which xterm handles.
    }

    event.preventDefault();
    event.stopPropagation();
    if (image) {
      pasteImage(image);
    } else {
      send(ctrlV);
    }
  };

  container.addEventListener("paste", onPaste, true);

  return {
    handleKey: (event) => {
      // No paste event came, so send the key before this one.
      if (event.type === "keydown" && takePendingKey()) {
        send(ctrlV);
      }
      if (event.key.toLowerCase() !== "v" || !event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) {
        return false;
      }
      if (event.type === "keydown") {
        pendingKey = setTimeout(() => {
          pendingKey = undefined;
          send(ctrlV);
        }, pasteEventWaitMs);
      }
      return true;
    },
    detach: () => {
      takePendingKey();
      container.removeEventListener("paste", onPaste, true);
    }
  };
}

/** Spreadsheets and word processors add a picture of copied text, so text wins. */
function imageFrom(clipboard: DataTransfer | null): File | undefined {
  if (!clipboard || clipboard.getData("text/plain").length > 0) {
    return undefined;
  }
  return Array.from(clipboard.files).find((file) => file.type.startsWith("image/"));
}

/** The path as a terminal would paste it, quoted if a shell would need it. */
export function pasteSequence(terminal: Terminal, path: string): string {
  const quoted = /^[\w./-]+$/.test(path) ? path : `'${path.replace(/'/g, "'\\''")}'`;
  return terminal.modes.bracketedPasteMode ? `\x1b[200~${quoted}\x1b[201~` : quoted;
}
