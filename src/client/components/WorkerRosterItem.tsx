import type { Worker } from "../../shared/types";
import { useAppStore } from "../state/appStore";
import { EnvelopeIcon } from "./WhisperPanel";
import { characterRotationUrl } from "../assetUrls";
import { maskPrivateText, privateCharacterName } from "../app/privacy";

interface WorkerRosterItemProps {
  worker: Worker;
  active: boolean;
  completionPending: boolean;
  onMouseEnter: () => void;
  onClick: () => void;
}

// The avatar + name/READY/meta/activity row, rendered identically in the selected-group
// list and the roster list. Extracted so the two call sites can't drift.
export function WorkerRosterItem({
  worker,
  active,
  completionPending,
  onMouseEnter,
  onClick
}: WorkerRosterItemProps): JSX.Element {
  const unread = useAppStore((state) => state.whispers.unread[worker.id]);
  const privacyMode = useAppStore((state) => state.privacyMode);
  return (
    <button
      className={`worker-roster-item ${active ? "active" : ""}`}
      onMouseEnter={onMouseEnter}
      onClick={onClick}
      type="button"
    >
      <div className="worker-roster-main">
        <img
          className="worker-roster-avatar"
          src={characterRotationUrl(worker.avatarType, "south")}
          alt=""
          loading="lazy"
          aria-hidden="true"
        />
        <div className="worker-roster-text">
          <div className="worker-roster-name-row">
            <div className="worker-roster-name">{privateCharacterName(worker, privacyMode)}</div>
            {!!unread && (
              <span className="whisper-count" title={`${unread} unread Whispers`}><EnvelopeIcon />{unread}</span>
            )}
            {completionPending ? (
              <span className="worker-complete-badge" title="Finished and waiting for review">
                READY
              </span>
            ) : null}
          </div>
          <div className="worker-roster-meta">
            {worker.projectId} · {worker.runtimeId} · {worker.status}
          </div>
          {worker.activityText ? <div className="worker-roster-activity">{maskPrivateText(worker.activityText, privacyMode)}</div> : null}
        </div>
      </div>
    </button>
  );
}
