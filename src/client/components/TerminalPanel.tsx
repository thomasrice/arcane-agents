import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";
import { ClipboardAddon } from "@xterm/addon-clipboard";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { uploadPastedImage } from "../api";
import { isMobileLayoutViewport } from "../app/mobileLayout";
import { useAppStore } from "../state/appStore";
import { ViewerClipboardProvider } from "../terminal/clipboardProvider";
import { mapCustomTerminalKey } from "../terminal/customKeys";
import { attachImagePaste, pasteSequence } from "../terminal/imagePaste";
import { attachSoftKeyboardInput } from "../terminal/softKeyboardInput";
import { createTerminalInput, type TerminalInput } from "../terminal/terminalInput";
import { attachTerminalTouchScroll } from "../terminal/touchScroll";

const tokyoNightTheme = {
  background: "#1a1b26",
  foreground: "#c0caf5",
  cursor: "#c0caf5",
  cursorAccent: "#1a1b26",
  selectionBackground: "rgba(122, 162, 247, 0.28)",
  selectionInactiveBackground: "rgba(122, 162, 247, 0.2)",
  black: "#15161e",
  red: "#f7768e",
  green: "#9ece6a",
  yellow: "#e0af68",
  blue: "#7aa2f7",
  magenta: "#bb9af7",
  cyan: "#7dcfff",
  white: "#a9b1d6",
  brightBlack: "#414868",
  brightRed: "#f7768e",
  brightGreen: "#9ece6a",
  brightYellow: "#e0af68",
  brightBlue: "#7aa2f7",
  brightMagenta: "#bb9af7",
  brightCyan: "#7dcfff",
  brightWhite: "#c0caf5"
};

export interface TerminalPanelHandle {
  focus: () => void;
}

interface TerminalPanelProps {
  workerId?: string;
  workerName?: string;
  connectionKey?: string;
}

export const TerminalPanel = forwardRef<TerminalPanelHandle, TerminalPanelProps>(function TerminalPanel(
  { workerId, workerName, connectionKey }: TerminalPanelProps,
  ref
): JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const inputRef = useRef<TerminalInput | null>(null);
  const fitRafRef = useRef<number | null>(null);

  const focusTerminal = useCallback(() => {
    terminalRef.current?.focus();
  }, []);

  // Focus request comes in through the imperative handle. The extra deferred focus
  // covers the case where the panel has just mounted for a newly selected worker and
  // the xterm instance is still settling.
  useImperativeHandle(
    ref,
    () => ({
      focus: () => {
        // On phones a programmatic focus pops the on-screen keyboard over the
        // terminal just opened; there a tap on the terminal focuses it instead.
        if (isMobileLayoutViewport()) {
          return;
        }
        focusTerminal();
        setTimeout(() => {
          focusTerminal();
        }, 0);
      }
    }),
    [focusTerminal]
  );

  const sendResizeMessage = useCallback(() => {
    const socket = socketRef.current;
    const terminal = terminalRef.current;
    if (!socket || !terminal) {
      return;
    }

    if (socket.readyState !== WebSocket.OPEN) {
      return;
    }

    socket.send(
      JSON.stringify({
        type: "resize",
        cols: terminal.cols,
        rows: terminal.rows
      })
    );
  }, []);

  const fitIfVisible = useCallback((): boolean => {
    const container = containerRef.current;
    const fitAddon = fitAddonRef.current;
    const terminal = terminalRef.current;
    if (!container || !fitAddon || !terminal) {
      return false;
    }

    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width < 8 || height < 8 || container.getClientRects().length === 0) {
      return false;
    }

    try {
      fitAddon.fit();
    } catch {
      return false;
    }

    return terminal.cols > 0 && terminal.rows > 0;
  }, []);

  const scheduleFit = useCallback(
    (attempts = 16) => {
      if (fitRafRef.current) {
        cancelAnimationFrame(fitRafRef.current);
      }

      const run = (remaining: number) => {
        const fitted = fitIfVisible();
        if (fitted) {
          sendResizeMessage();
          return;
        }

        if (remaining <= 0) {
          return;
        }

        fitRafRef.current = requestAnimationFrame(() => {
          run(remaining - 1);
        });
      };

      fitRafRef.current = requestAnimationFrame(() => {
        run(attempts);
      });
    },
    [fitIfVisible, sendResizeMessage]
  );

  useEffect(() => {
    if (!containerRef.current) {
      return;
    }

    const terminal = new Terminal({
      cursorBlink: false,
      cursorStyle: "block",
      cursorInactiveStyle: "block",
      // Smaller on phones so a useful number of columns fits the narrow screen.
      fontSize: isMobileLayoutViewport() ? 11 : 13,
      lineHeight: 1,
      theme: tokyoNightTheme
    });

    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    // Deliver tmux's OSC 52 copies into the viewer's browser clipboard (see
    // ViewerClipboardProvider). Default base64; custom provider so remote/http
    // viewers work and pane programs can never read the clipboard back.
    terminal.loadAddon(new ClipboardAddon(undefined, new ViewerClipboardProvider()));
    const container = containerRef.current;

    const sendKeys = (data: string): void => inputRef.current?.send(data);

    const imagePaste = attachImagePaste(container, {
      send: sendKeys,
      pasteImage: (image) => {
        const paste = uploadPastedImage(image).then(
          (path) => pasteSequence(terminal, path),
          (error: unknown) => {
            useAppStore
              .getState()
              .setErrorText(`Could not paste the image. ${error instanceof Error ? error.message : ""}`);
            return "";
          }
        );
        inputRef.current?.sendWhenReady(paste);
      }
    });

    terminal.attachCustomKeyEventHandler((event) => {
      if (imagePaste.handleKey(event)) {
        return false;
      }

      const sequence = mapCustomTerminalKey(event);
      if (sequence === undefined) {
        return true;
      }

      event.preventDefault();
      event.stopPropagation();

      sendKeys(sequence);

      return false;
    });
    terminal.open(container);

    terminal.writeln("Select an agent to connect its terminal.");

    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;
    scheduleFit();

    const observer = new ResizeObserver(() => {
      scheduleFit();
    });

    observer.observe(container);

    const detachTouchScroll = attachTerminalTouchScroll(
      container,
      () => container.querySelector(".xterm-rows > div")?.getBoundingClientRect().height || 13,
      () => terminal.focus()
    );

    const detachSoftKeyboard = attachSoftKeyboardInput(container, terminal);

    return () => {
      imagePaste.detach();
      detachSoftKeyboard();
      detachTouchScroll();
      observer.disconnect();
      if (fitRafRef.current) {
        cancelAnimationFrame(fitRafRef.current);
        fitRafRef.current = null;
      }
      socketRef.current?.close();
      terminal.dispose();
      terminalRef.current = null;
      fitAddonRef.current = null;
    };
  }, [scheduleFit]);

  useEffect(() => {
    const terminal = terminalRef.current;
    if (!terminal) {
      return;
    }

    socketRef.current?.close();
    socketRef.current = null;
    terminal.clear();
    scheduleFit();

    if (!workerId) {
      terminal.writeln("Select an agent to connect its terminal.");
      return;
    }

    terminal.writeln(`Connecting to ${workerName ?? workerId}...`);

    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${protocol}://${window.location.host}/api/terminal/${workerId}`);
    socketRef.current = socket;
    const input = createTerminalInput(socket);
    inputRef.current = input;

    const dataDisposable = terminal.onData(input.send);

    socket.addEventListener("open", () => {
      sendResizeMessage();
      scheduleFit(24);
    });

    socket.addEventListener("message", (event) => {
      if (typeof event.data === "string") {
        terminal.write(event.data);
      } else if (event.data instanceof Blob) {
        void event.data.text().then((text) => {
          terminal.write(text);
        });
      }
    });

    socket.addEventListener("close", () => {
      terminal.writeln("\r\n[terminal disconnected]");
    });

    socket.addEventListener("error", () => {
      terminal.writeln("\r\n[terminal connection error]");
    });

    return () => {
      dataDisposable.dispose();
      socket.close();
      if (socketRef.current === socket) {
        socketRef.current = null;
        inputRef.current = null;
      }
    };
  }, [connectionKey, scheduleFit, sendResizeMessage, workerId, workerName]);

  return <div className="terminal-panel" ref={containerRef} />;
});
