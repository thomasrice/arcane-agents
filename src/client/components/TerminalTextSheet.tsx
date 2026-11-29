import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { fetchWorkerText } from "../api";
import { writeToClipboard } from "../terminal/clipboardProvider";

interface TerminalTextSheetProps {
  workerId: string;
  onClose: () => void;
}

type SheetState = { kind: "loading" } | { kind: "loaded"; text: string } | { kind: "error"; message: string };

// The terminal canvas cannot be selected by touch (a drag scrolls, a tap clicks),
// so on phones the pane's text is shown here as ordinary page text, where the
// phone's own long-press selection and Copy menu work.
export function TerminalTextSheet({ workerId, onClose }: TerminalTextSheetProps): JSX.Element {
  const [state, setState] = useState<SheetState>({ kind: "loading" });
  const [copied, setCopied] = useState(false);
  const bodyRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchWorkerText(workerId)
      .then((text) => {
        if (!cancelled) {
          setState({ kind: "loaded", text });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState({ kind: "error", message: error instanceof Error ? error.message : "Could not load the text." });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [workerId]);

  // Open at the newest output, where the terminal was showing.
  useLayoutEffect(() => {
    if (state.kind === "loaded" && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [state]);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  const copyAll = () => {
    if (state.kind !== "loaded") {
      return;
    }
    void writeToClipboard(state.text).then(() => setCopied(true));
  };

  return (
    <div className="terminal-text-sheet" role="dialog" aria-label="Select text">
      <div className="terminal-text-sheet-bar">
        <span className="terminal-text-sheet-hint">Long-press to select</span>
        <button type="button" className="terminal-text-sheet-btn" onClick={copyAll} disabled={state.kind !== "loaded"}>
          {copied ? "Copied" : "Copy all"}
        </button>
        <button type="button" className="terminal-text-sheet-btn primary" onClick={onClose}>
          Done
        </button>
      </div>
      <pre ref={bodyRef} className="terminal-text-sheet-body">
        {state.kind === "loading" ? "Loading…" : state.kind === "error" ? state.message : state.text}
      </pre>
    </div>
  );
}
