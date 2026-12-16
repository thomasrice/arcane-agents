import type express from "express";
import { z } from "zod";
import type { Mailbox } from "../../whispers/mailbox";
import type { WhisperMonitor } from "../../whispers/whisperMonitor";
import { asyncRoute } from "../asyncRoute";
import { parseOrThrow } from "../schemas";

const historyQuery = z.object({
  peer: z.string().min(1).optional(),
  before: z.coerce.number().int().positive().safe().optional()
});
const draftSchema = z.union([
  z.object({ to: z.string().min(1), body: z.string() }).strict(),
  z.object({ replyTo: z.number().int().positive().safe(), body: z.string() }).strict()
]);
const wakeSchema = z.object({ enabled: z.boolean() }).strict();

export function registerWhisperRoutes(app: express.Express, mailbox: Mailbox, monitor: WhisperMonitor): void {
  const path = "/api/workers/:workerId/whispers";

  // Inspecting a conversation in the control room never consumes the recipient's inbox.
  app.get(path, asyncRoute((req, res) => {
    const { peer, before } = parseOrThrow(historyQuery, req.query, "invalid_whisper_query");
    const actor = mailbox.requireCharacter(req.params.workerId);
    res.set("Cache-Control", "no-store").json(mailbox.history(actor.id, peer, before));
  }));

  app.post(path, asyncRoute((req, res) => {
    const draft = parseOrThrow(draftSchema, req.body, "invalid_whisper");
    const message = mailbox.send(req.params.workerId, draft, "operator");
    monitor.refresh();
    res.status(201).json(message);
  }));

  app.patch(`${path}/auto-wake`, asyncRoute((req, res) => {
    const { enabled } = parseOrThrow(wakeSchema, req.body, "invalid_whisper_preference");
    mailbox.setAutoWake(req.params.workerId, enabled);
    monitor.refresh();
    res.json({ enabled });
  }));
}
