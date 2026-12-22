import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Worker } from "../../shared/types";
import { whisperMaxLength, whisperPageSize, type Whisper } from "../../shared/whispers";
import { fetchWhispers, sendWhisper, setWhisperAutoWake } from "../api";
import { characterRotationUrl } from "../assetUrls";
import { useAppStore } from "../state/appStore";
import { getCharacterName } from "./goToCharacterSearch";
import { maskPrivateText } from "../app/privacy";
import "./whispers.css";

interface PanelProps {
  worker: Worker;
  workers: Worker[];
  onClose: () => void;
}

export function EnvelopeIcon(): JSX.Element {
  return (
    <svg className="whisper-envelope" viewBox="0 0 20 16" aria-hidden="true">
      <rect x="1" y="1" width="18" height="14" rx="2" />
      <path d="m2 3 8 6 8-6M2 14l6-6m10 6-6-6" />
    </svg>
  );
}

function WakeToggle({ worker }: { worker: Worker }): JSX.Element {
  const enabled = useAppStore((state) => state.whispers.autoWake.includes(worker.id));
  const privacyMode = useAppStore((state) => state.privacyMode);
  const delivery = useAppStore((state) => state.whispers.directDelivery);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function toggle(): Promise<void> {
    setPending(true);
    setError("");
    try {
      await setWhisperAutoWake(worker.id, !enabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save direct delivery.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="whisper-wake">
      <label>
        <input type="checkbox" role="switch" checked={delivery === "on" && enabled} disabled={pending || delivery !== "on"} onChange={() => void toggle()} />
        Direct delivery to {maskPrivateText(getCharacterName(worker), privacyMode)}
      </label>
      <small>{delivery === "unsupported"
        ? "Direct delivery needs tmux 3.8 or newer. This Character can fetch Whispers with arcane-agents inbox."
        : delivery === "off"
        ? "Direct delivery is off in the Arcane config. This Character can fetch Whispers with arcane-agents inbox."
        : enabled
        ? "Each Whisper starts a turn when the Claude Code or Codex prompt is idle and empty. Other terminals use the inbox."
        : "Inbox only. This Character can fetch Whispers with arcane-agents inbox."}</small>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}

const timestamp = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function WhisperLog({ worker, peer, directory, onReply }: {
  worker: Worker;
  peer: string;
  directory: ReturnType<typeof contacts>;
  onReply: (message: Whisper) => void;
}): JSX.Element {
  const summary = useAppStore((state) => state.whispers);
  const [page, setPage] = useState<number[]>([]);
  const [messages, setMessages] = useState<Whisper[]>();
  const [error, setError] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const before = page.at(-1);

  useEffect(() => {
    let cancelled = false;
    void fetchWhispers(worker.id, peer, before).then((result) => {
      if (cancelled) return;
      setMessages(result);
      setError("");
    }).catch((err: unknown) => {
      if (!cancelled) setError(err instanceof Error ? err.message : "Could not load messages.");
    });
    return () => { cancelled = true; };
  }, [worker.id, peer, before, summary]);

  useLayoutEffect(() => {
    if (log.current && follow.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);

  function changePage(next: number[]): void {
    follow.current = true;
    setMessages(undefined);
    setPage(next);
  }

  return (
    <>
      {error && <div role="alert">{error}</div>}
      <div className="whisper-log" ref={log} aria-label="Whisper history" role="log" tabIndex={0}
        onScroll={(event) => {
          const el = event.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}>
        {messages === undefined && !error && <p>Loading messages…</p>}
        {messages?.length === 0 && (
          <div className="whisper-empty">
            <EnvelopeIcon />
            <strong>{before ? "Start of history" : "No Whispers yet"}</strong>
            {!before && <span>Choose a Character to start a conversation. Reading here leaves the agent’s inbox untouched.</span>}
          </div>
        )}
        {messages?.length === whisperPageSize && (
          <button className="whisper-link" onClick={() => changePage([...page, messages[0].id])}>Older messages</button>
        )}
        {messages?.map((message) => {
          const inbound = message.recipientId === worker.id;
          const sender = directory.byId.get(message.senderId);
          const unread = inbound && !message.readAt && !message.deliveredAt;
          return (
            <article className={unread ? "whisper-item unread" : "whisper-item"} key={message.id}>
              {sender ? <img alt="" src={characterRotationUrl(sender.avatarType, "south")} /> : <EnvelopeIcon />}
              <div>
                <header>
                  <strong title={`${message.senderId} → ${message.recipientId}`}>
                    {directory.label(message.senderId, message.senderName)} <span>→</span>{" "}
                    {directory.label(message.recipientId, message.recipientName)}
                  </strong>
                  <time dateTime={message.sentAt} title={message.sentAt}>{timestamp.format(new Date(message.sentAt))}</time>
                </header>
                <p>{message.body}</p>
                <footer>
                  <span>#{message.id}{message.replyTo && ` ↳ #${message.replyTo}`}</span>
                  {message.viaOperator && <span>via operator</span>}
                  <span title={message.deliveredAt ?? message.readAt ?? undefined}>
                    {message.deliveredAt ? "Delivered to terminal" : message.readAt ? "Read" :
                      summary.directDelivery === "on" && summary.autoWake.includes(message.recipientId) ? "Queued" : "Unread"}
                  </span>
                  {inbound && sender && (
                    <button className="whisper-link" aria-label={`Reply to #${message.id}`} onClick={() => onReply(message)}>
                      Reply
                    </button>
                  )}
                </footer>
              </div>
            </article>
          );
        })}
        {before && <button className="whisper-link" onClick={() => changePage(page.slice(0, -1))}>Newer messages</button>}
      </div>
    </>
  );
}

function contacts(workers: Worker[], self: string, privacyMode: boolean) {
  const byId = new Map(workers.map((worker) => [worker.id, worker]));
  const owners = new Map<string, string | null>();
  for (const worker of workers) {
    const key = getCharacterName(worker).toLocaleLowerCase();
    owners.set(key, owners.has(key) ? null : worker.id);
  }
  // Retain the original name on old messages and disambiguate a namesake.
  function label(id: string, name: string): string {
    const owner = owners.get(name.toLocaleLowerCase());
    return maskPrivateText(owner === undefined || owner === id ? name : `${name} (${id})`, privacyMode);
  }
  const peers = workers.filter((worker) => worker.id !== self)
    .map((worker) => ({ id: worker.id, name: getCharacterName(worker) }))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ id, name }) => ({ id, label: label(id, name) }));
  return { peers, byId, label };
}

export function WhisperPanel({ worker, workers, onClose }: PanelProps): JSX.Element {
  const [peer, setPeer] = useState("");
  const [replyTo, setReplyTo] = useState<number>();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [lastSent, setLastSent] = useState(0);
  const [error, setError] = useState("");
  const composer = useRef<HTMLTextAreaElement>(null);
  const privacyMode = useAppStore((state) => state.privacyMode);
  const directory = contacts(workers, worker.id, privacyMode);
  const recipient = directory.peers.find((item) => item.id === peer);
  const body = drafts[peer] ?? "";
  const canSend = recipient && body.trim() && !pending;

  function selectPeer(id: string, reply?: number): void {
    if (pending) return;
    setPeer(id);
    setReplyTo(reply);
    setError("");
    if (id) requestAnimationFrame(() => composer.current?.focus());
  }

  async function submit(): Promise<void> {
    if (!canSend) return;
    setPending(true);
    setError("");
    try {
      const sent = await sendWhisper(worker.id, replyTo ? { replyTo, body } : { to: peer, body });
      setLastSent(sent.id);
      setDrafts((current) => ({ ...current, [peer]: "" }));
      setReplyTo(undefined);
      requestAnimationFrame(() => composer.current?.focus());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Whisper could not be sent.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="whispers" aria-label="Messages" data-local-keys
      onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <div className="whisper-controls">
        <label htmlFor="whisper-peer">Whispers</label>
        <select id="whisper-peer" className="input" value={peer} disabled={pending}
          aria-label="Conversation with" onChange={(event) => selectPeer(event.target.value)}>
          <option value="">All conversations</option>
          {peer && !recipient && <option value={peer}>Character removed</option>}
          {directory.peers.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </div>
      <WhisperLog key={`${peer}:${lastSent}`} worker={worker} directory={directory} peer={peer}
        onReply={(message) => selectPeer(message.senderId, message.id)} />
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        {error && <div role="alert">{error}</div>}
        {recipient && (
          <>
            <div className="whisper-destination">
              <span>{directory.label(worker.id, getCharacterName(worker))} → {recipient.label}</span>
              {replyTo && <button type="button" className="whisper-link" onClick={() => setReplyTo(undefined)}>Reply to #{replyTo} ×</button>}
            </div>
            <textarea className="input" ref={composer} aria-label="Write a Whisper" rows={3}
              maxLength={whisperMaxLength} disabled={pending} placeholder="Write a Whisper…" value={body}
              onChange={(event) => setDrafts({ ...drafts, [peer]: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void submit();
                }
              }} />
          </>
        )}
        <div className="whisper-actions">
          <small>{recipient ? "Sent via operator · Ctrl + Enter" : "Choose a Character above to write a Whisper."}</small>
          <button className="bar-btn" type="submit" disabled={!canSend}>{pending ? "Sending…" : "Send Whisper"}</button>
        </div>
      </form>
      <WakeToggle worker={worker} />
    </section>
  );
}
