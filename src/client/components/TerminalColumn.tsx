import { useEffect, useMemo, useRef, useState, type Ref, type TouchEvent } from "react";
import type { Worker } from "../../shared/types";
import { characterRotationUrl } from "../assetUrls";
import { isBackToMapSwipe, startsInHorizontalScroller, type SwipeStart } from "../app/mobileLayout";
import type { RosterEntry } from "../app/types";
import { formatShortcutSummonActivityText } from "../app/utils";
import { SilenceIcon } from "./BottomBar";
import { getCharacterName } from "./goToCharacterSearch";
import { RallyCommandCard, type RallyCommandHandle } from "./RallyCommandCard";
import { TerminalPanel, type TerminalPanelHandle } from "./TerminalPanel";
import { TerminalTextSheet } from "./TerminalTextSheet";
import { useAppStore } from "../state/appStore";
import { EnvelopeIcon, WhisperPanel } from "./WhisperPanel";
import { WorkerRosterItem } from "./WorkerRosterItem";
import { privateCharacterName } from "../app/privacy";

interface TerminalColumnProps {
  activeWorkers: Worker[];
  selectedWorkers: Worker[];
  terminalWorker: Worker | undefined;
  terminalFocused: boolean;
  selectedGroupActiveIndex: number;
  setSelectedGroupActiveIndex: (index: number) => void;
  setFocusedSelectedWorkerId: (workerId: string | undefined) => void;
  rallyCardRef: Ref<RallyCommandHandle>;
  rosterEntries: RosterEntry[];
  completionPendingWorkerIds: string[];
  rosterActiveIndex: number;
  setRosterActiveIndex: (index: number) => void;
  onActivateRosterIndex: (index: number) => void;
  onOpenSelectedInTerminal: () => void | Promise<void>;
  terminalPanelRef: Ref<TerminalPanelHandle>;
  mobileLayout: boolean;
  mobilePanelOpen: boolean;
  onBackToMap: () => void;
  mobileWorkerActions: MobileWorkerActions;
}

// The bottom-bar actions for the open agent, which the full-screen phone panel
// otherwise hides. They act on the selection, so they only show for one agent.
// Respawn is left to desktop: it is rarely needed and easy to tap by mistake.
export interface MobileWorkerActions {
  onRename: () => void;
  onKill: () => void;
  onToggleSilenced: () => void;
}

function PencilIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
      <path d="M13.5 6.5l4 4" />
    </svg>
  );
}

function SelectTextIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </svg>
  );
}

function SkullIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 3a8 8 0 0 0-8 8c0 2.6 1.2 4.4 3 5.5V20h10v-3.5c1.8-1.1 3-2.9 3-5.5a8 8 0 0 0-8-8Z" />
      <circle className="icon-fill" cx="9" cy="11.5" r="1.7" />
      <circle className="icon-fill" cx="15" cy="11.5" r="1.7" />
      <path d="M10.5 20v-2.5M13.5 20v-2.5" />
    </svg>
  );
}

export function TerminalColumn({
  activeWorkers,
  selectedWorkers,
  terminalWorker,
  terminalFocused,
  selectedGroupActiveIndex,
  setSelectedGroupActiveIndex,
  setFocusedSelectedWorkerId,
  rallyCardRef,
  rosterEntries,
  completionPendingWorkerIds,
  rosterActiveIndex,
  setRosterActiveIndex,
  onActivateRosterIndex,
  onOpenSelectedInTerminal,
  terminalPanelRef,
  mobileLayout,
  mobilePanelOpen,
  onBackToMap,
  mobileWorkerActions
}: TerminalColumnProps): JSX.Element {
  const privacyMode = useAppStore((state) => state.privacyMode);
  const swipeStartRef = useRef<SwipeStart | null>(null);
  const [rosterFilter, setRosterFilter] = useState("");

  // The phone roster opens fresh each time rather than keeping a stale filter.
  useEffect(() => {
    if (!mobilePanelOpen) {
      setRosterFilter("");
    }
  }, [mobilePanelOpen]);

  const [textSheetOpen, setTextSheetOpen] = useState(false);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const unread = useAppStore((state) => terminalWorker ? state.whispers.unread[terminalWorker.id] : 0);
  const terminalWorkerId = terminalWorker?.id;
  useEffect(() => {
    setTextSheetOpen(false);
  }, [terminalWorkerId, mobilePanelOpen]);

  useEffect(() => {
    setMessagesOpen(false);
  }, [terminalWorkerId]);

  // Entries keep their roster index so taps and keyboard navigation still address
  // the full list. While filtering, only matching agents show (no summon shortcuts).
  const filterTerm = mobileLayout ? rosterFilter.trim().toLowerCase() : "";
  const visibleRosterEntries = useMemo(
    () =>
      rosterEntries
        .map((entry, index) => ({ entry, index }))
        .filter(
          ({ entry }) =>
            !filterTerm || (entry.kind === "worker" && getCharacterName(entry.worker).toLowerCase().includes(filterTerm))
        ),
    [filterTerm, rosterEntries]
  );

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    swipeStartRef.current =
      mobilePanelOpen &&
      !textSheetOpen &&
      event.touches.length === 1 &&
      touch &&
      !startsInHorizontalScroller(event.target, event.currentTarget)
        ? { x: touch.clientX, y: touch.clientY, viewportWidth: window.innerWidth }
        : null;
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    const touch = event.changedTouches[0];
    if (start && touch && isBackToMapSwipe(start, touch.clientX, touch.clientY)) {
      onBackToMap();
    }
  };

  const completionPendingWorkerIdSet = useMemo(
    () => new Set(completionPendingWorkerIds),
    [completionPendingWorkerIds]
  );

  const completionPendingCount = completionPendingWorkerIds.length;

  return (
    <div
      onTouchStart={mobileLayout ? handleTouchStart : undefined}
      onTouchEnd={mobileLayout ? handleTouchEnd : undefined}
      aria-hidden={mobileLayout && !mobilePanelOpen ? true : undefined}
      className={`terminal-column${terminalWorker ? " terminal-column-selected" : ""}${
        terminalWorker && terminalFocused ? " terminal-column-focused" : ""
      }`}
    >
      <div className="terminal-header">
        {mobileLayout ? (
          <button className="mobile-back-btn" type="button" onClick={onBackToMap} aria-label="Back to map">
            ‹ Map
          </button>
        ) : null}
        <div className="terminal-header-title">
          {selectedWorkers.length > 1 && !terminalWorker
            ? `${selectedWorkers.length} selected agents`
            : terminalWorker
            ? mobileLayout
              ? privateCharacterName(terminalWorker, privacyMode)
              : `${privateCharacterName(terminalWorker, privacyMode)} (${terminalWorker.status})`
            : `Agents (${activeWorkers.length})`}
        </div>

        {!terminalWorker && completionPendingCount > 0 ? (
          <div className="terminal-ready-chip" title="Agents finished but not yet reviewed in terminal">
            ✦ {completionPendingCount} ready
          </div>
        ) : null}

        {terminalWorker && (
          <button type="button" className="whisper-tab" data-local-keys
            aria-label={messagesOpen ? "Back to terminal" : "Messages"}
            aria-pressed={messagesOpen}
            onKeyDown={(event) => { if (event.key === "Escape") setMessagesOpen(false); }}
            title={messagesOpen ? "Back to terminal" : "Whispers and conversation history"}
            onClick={() => setMessagesOpen(!messagesOpen)}>
            {messagesOpen ? <span>‹ Terminal</span> : <><EnvelopeIcon /><span>Messages</span></>}
            {!messagesOpen && !!unread && <b>{unread}</b>}
          </button>
        )}

        {mobileLayout && terminalWorker && !messagesOpen && selectedWorkers.length === 1 ? (
          <div className="mobile-header-actions">
            <button
              className="mobile-header-icon"
              type="button"
              onClick={() => setTextSheetOpen(true)}
              title="Select text"
              aria-label="Select and copy text"
            >
              <SelectTextIcon />
            </button>
            <button className="mobile-header-icon" type="button" onClick={mobileWorkerActions.onRename} title="Rename" aria-label="Rename agent">
              <PencilIcon />
            </button>
            <button
              className={`mobile-header-icon silence-toggle ${terminalWorker.silenced ? "on" : "off"}`}
              type="button"
              onClick={mobileWorkerActions.onToggleSilenced}
              title={terminalWorker.silenced ? "Unsilence" : "Silence"}
              aria-label={terminalWorker.silenced ? "Unsilence agent" : "Silence agent"}
              aria-pressed={terminalWorker.silenced}
            >
              <SilenceIcon crossedOut={terminalWorker.silenced} />
            </button>
            <button
              className="mobile-header-icon danger"
              type="button"
              onClick={mobileWorkerActions.onKill}
              disabled={terminalWorker.status === "stopped"}
              title="Kill"
              aria-label="Kill agent"
            >
              <SkullIcon />
            </button>
          </div>
        ) : null}

        {terminalWorker && !mobileLayout ? (
          <button
            className="terminal-open-external"
            onClick={() => {
              void onOpenSelectedInTerminal();
            }}
            disabled={terminalWorker.status === "stopped"}
            title="Open in external terminal"
            type="button"
          >
            ↗
          </button>
        ) : null}
      </div>

      {selectedWorkers.length > 1 && !terminalWorker ? (
        <div className="worker-roster">
          <div className="worker-roster-section-label">Selected Group</div>
          {selectedWorkers.map((worker, index) => (
            <WorkerRosterItem
              key={worker.id}
              worker={worker}
              active={index === selectedGroupActiveIndex}
              completionPending={completionPendingWorkerIdSet.has(worker.id)}
              onMouseEnter={() => setSelectedGroupActiveIndex(index)}
              onClick={() => {
                setSelectedGroupActiveIndex(index);
                setFocusedSelectedWorkerId(worker.id);
              }}
            />
          ))}

          <RallyCommandCard ref={rallyCardRef} selectedWorkers={selectedWorkers} />
        </div>
      ) : terminalWorker && messagesOpen ? (
        <WhisperPanel key={terminalWorker.id} worker={terminalWorker} workers={activeWorkers}
          onClose={() => setMessagesOpen(false)} />
      ) : terminalWorker ? (
        <TerminalPanel
          ref={terminalPanelRef}
          workerId={terminalWorker.id}
          workerName={privateCharacterName(terminalWorker, privacyMode)}
          connectionKey={terminalWorker.tmuxRef.pane}
        />
      ) : (
        <div className="worker-roster">
          {mobileLayout && rosterEntries.length > 0 ? (
            <input
              className="worker-roster-filter"
              type="search"
              value={rosterFilter}
              onChange={(event) => setRosterFilter(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && filterTerm && visibleRosterEntries[0]) {
                  event.preventDefault();
                  event.currentTarget.blur();
                  onActivateRosterIndex(visibleRosterEntries[0].index);
                }
              }}
              placeholder="Filter agents"
              aria-label="Filter agents"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="go"
            />
          ) : null}
          {rosterEntries.length === 0 ? (
            <div className="worker-roster-empty">No active agents yet. Summon one from the bottom bar.</div>
          ) : filterTerm && visibleRosterEntries.length === 0 ? (
            <div className="worker-roster-empty">No agents match “{rosterFilter.trim()}”.</div>
          ) : (
            visibleRosterEntries.map(({ entry, index }) => (
              <div key={entry.kind === "worker" ? entry.worker.id : `shortcut-${entry.shortcutIndex}-${entry.shortcut.label}`}>
                {entry.kind === "shortcut" && (index === 0 || rosterEntries[index - 1]?.kind !== "shortcut") ? (
                  <div className="worker-roster-section-label">Summon</div>
                ) : null}

                {entry.kind === "worker" ? (
                  <WorkerRosterItem
                    worker={entry.worker}
                    active={index === rosterActiveIndex}
                    completionPending={completionPendingWorkerIdSet.has(entry.worker.id)}
                    onMouseEnter={() => setRosterActiveIndex(index)}
                    onClick={() => onActivateRosterIndex(index)}
                  />
                ) : (
                  <button
                    className={`worker-roster-item worker-roster-item-summon ${index === rosterActiveIndex ? "active" : ""}`}
                    onMouseEnter={() => setRosterActiveIndex(index)}
                    onClick={() => onActivateRosterIndex(index)}
                    type="button"
                  >
                    <div className="worker-roster-main">
                      {entry.shortcut.avatar ? (
                        <img
                          className="worker-roster-avatar worker-roster-summon-avatar"
                          src={characterRotationUrl(entry.shortcut.avatar, "south")}
                          alt=""
                          loading="lazy"
                          aria-hidden="true"
                        />
                      ) : (
                        <div className="worker-roster-summon-glyph" aria-hidden="true">
                          +
                        </div>
                      )}
                      <div className="worker-roster-text">
                        <div className="worker-roster-name">{entry.shortcut.label}</div>
                        <div className="worker-roster-meta">
                          {entry.shortcut.project} · {entry.shortcut.runtime}
                        </div>
                        <div className="worker-roster-activity">
                          {formatShortcutSummonActivityText(entry.shortcut.hotkeys)}
                        </div>
                      </div>
                    </div>
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {mobileLayout && terminalWorker && textSheetOpen ? (
        <TerminalTextSheet workerId={terminalWorker.id} onClose={() => setTextSheetOpen(false)} />
      ) : null}
    </div>
  );
}
