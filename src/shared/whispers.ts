export const whisperMaxLength = 16_000;
export const whisperPageSize = 50;

export type WhisperDraft = { to: string; body: string } | { replyTo: number; body: string };

export interface Whisper {
  id: number;
  threadId: number;
  replyTo: number | null;
  senderId: string;
  senderName: string;
  recipientId: string;
  recipientName: string;
  viaOperator: boolean;
  body: string;
  sentAt: string;
  readAt: string | null;
  deliveredAt: string | null;
}

// The realtime feed never carries message bodies. Only the open conversation
// needs to fetch them, including when another window reads an outgoing message.
export interface WhisperSummary {
  latest: number;
  unread: Record<string, number>;
  autoWake: string[];
  /** False when the installed tmux is too old to verify a prompt before pasting. */
  directDelivery: boolean;
}
