import express from "express";
import type { Response } from "express";
import { getCharacterManifest } from "../../assets/characterManifest";
import { listAvatarVoiceLineFiles } from "../../assets/voiceLineCatalog";
import { RealtimeHub } from "../../ws/realtimeHub";
import { OrchestratorService } from "../../orchestrator/orchestratorService";
import type { StatusMonitor } from "../../status/statusMonitor";
import type { VoiceLineCatalog, Worker } from "../../../shared/types";
import { notFoundError, validationError } from "../appError";
import { asyncRoute } from "../asyncRoute";
import { pastedImageTypes, savePastedImage } from "../../platform/pastedImages";
import { readPackageVersion } from "../../utils/appRoot";
import {
  broadcastInputSchema,
  movementModeSchema,
  parseOrThrow,
  positionSchema,
  renameSchema,
  silencedSchema,
  spawnSchema,
  statusFixtureQuerySchema
} from "../schemas";

interface RegisterApiRoutesDeps {
  orchestrator: OrchestratorService;
  hub: RealtimeHub;
  statusMonitor: StatusMonitor;
  pastedImagesDir: string;
}

function respondWorker(res: Response, hub: RealtimeHub, worker: Worker): void {
  hub.broadcast({ type: "worker-updated", worker });
  res.json(worker);
}

// Enough scrollback for a long agent turn without sending megabytes to a phone.
const workerTextLines = 3000;

export function registerApiRoutes(
  app: express.Express,
  { orchestrator, hub, statusMonitor, pastedImagesDir }: RegisterApiRoutesDeps
): void {
  const packageVersion = readPackageVersion();

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      version: packageVersion,
      time: new Date().toISOString()
    });
  });

  app.get("/api/config", (_req, res) => {
    res.json(orchestrator.getConfig());
  });

  app.get("/api/assets/characters/:characterType/manifest", asyncRoute((req, res) => {
    const manifest = getCharacterManifest(req.params.characterType);
    if (!manifest) {
      throw notFoundError(`No sprite manifest for character '${req.params.characterType}'.`, "character_not_found");
    }

    res.json(manifest);
  }));

  app.get("/api/avatars/:avatarType/voice-lines", (req, res) => {
    const avatarType = req.params.avatarType;
    const catalog: VoiceLineCatalog = {
      avatarType,
      files: listAvatarVoiceLineFiles(avatarType)
    };
    res.json(catalog);
  });

  app.post(
    "/api/pasted-images",
    express.raw({ type: pastedImageTypes, limit: "25mb" }),
    asyncRoute(async (req, res) => {
      const contentType = req.is(pastedImageTypes);
      if (!contentType || !Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw validationError("Only PNG, JPEG, GIF, and WebP images can be pasted.", "pasted_image_invalid");
      }
      res.json({ path: await savePastedImage(pastedImagesDir, contentType, req.body) });
    })
  );

  app.get("/api/workers", (_req, res) => {
    res.json({
      workers: orchestrator.listWorkers()
    });
  });

  app.get("/api/status-debug", (_req, res) => {
    res.json({
      workers: statusMonitor.listWorkerStatusDebug(),
      performance: statusMonitor.getStatusPerformanceDebug()
    });
  });

  app.get("/api/workers/:workerId/status-debug", (req, res) => {
    const debug = statusMonitor.getWorkerStatusDebug(req.params.workerId);
    if (!debug) {
      res.status(404).json({
        error: `No status debug snapshot found for agent '${req.params.workerId}'.`
      });
      return;
    }

    res.json({
      ...debug,
      transitions: statusMonitor.getWorkerStatusHistory(req.params.workerId),
      evaluations: statusMonitor.getWorkerStatusEvaluations(req.params.workerId)
    });
  });

  app.get("/api/workers/:workerId/status-history", (req, res) => {
    res.json({
      workerId: req.params.workerId,
      transitions: statusMonitor.getWorkerStatusHistory(req.params.workerId)
    });
  });

  app.get("/api/workers/:workerId/status-fixture", asyncRoute((req, res) => {
    const query = parseOrThrow(statusFixtureQuerySchema, req.query, "status_fixture_invalid_query");
    const result = statusMonitor.buildStatusFixture(req.params.workerId, {
      useCurrent: query.current,
      transitionIndex: query.transition
    });

    if (!result.found) {
      throw notFoundError(`No worker found for '${req.params.workerId}'.`, "worker_not_found");
    }

    res.json(result.document);
  }));

  app.post("/api/workers/spawn", asyncRoute(async (req, res) => {
    const spawnInput = parseOrThrow(spawnSchema, req.body, "spawn_invalid_payload");
    const worker = await orchestrator.spawn(spawnInput);
    hub.broadcast({ type: "worker-created", worker });
    res.status(201).json(worker);
  }));

  app.post("/api/workers/:workerId/stop", asyncRoute(async (req, res) => {
    const result = await orchestrator.stop(req.params.workerId);
    if (result.removed) {
      hub.broadcast({ type: "worker-removed", workerId: result.workerId });
    }
    res.json({ ok: true, ...result });
  }));

  app.post("/api/workers/:workerId/restart", asyncRoute(async (req, res) => {
    const worker = await orchestrator.restart(req.params.workerId);
    respondWorker(res, hub, worker);
  }));

  app.patch("/api/workers/:workerId/position", asyncRoute((req, res) => {
    const { x, y } = parseOrThrow(positionSchema, req.body, "position_invalid_payload");
    const worker = orchestrator.updatePosition(req.params.workerId, { x, y });
    respondWorker(res, hub, worker);
  }));

  app.patch("/api/workers/:workerId/rename", asyncRoute((req, res) => {
    const { displayName } = parseOrThrow(renameSchema, req.body, "rename_invalid_payload");
    const worker = orchestrator.rename(req.params.workerId, displayName);
    respondWorker(res, hub, worker);
  }));

  app.patch("/api/workers/:workerId/movement-mode", asyncRoute((req, res) => {
    const { movementMode } = parseOrThrow(movementModeSchema, req.body, "movement_mode_invalid_payload");
    const worker = orchestrator.setMovementMode(req.params.workerId, movementMode);
    respondWorker(res, hub, worker);
  }));

  app.patch("/api/workers/:workerId/silenced", asyncRoute((req, res) => {
    const { silenced } = parseOrThrow(silencedSchema, req.body, "silenced_invalid_payload");
    const worker = orchestrator.setSilenced(req.params.workerId, silenced);
    respondWorker(res, hub, worker);
  }));

  app.post("/api/workers/:workerId/completion-reviewed", asyncRoute((req, res) => {
    const worker = orchestrator.markCompletionReviewed(req.params.workerId);
    respondWorker(res, hub, worker);
  }));

  // Plain text of a worker's pane (screen and scrollback), so a phone can select
  // and copy it natively; the terminal canvas itself is not selectable by touch.
  app.get("/api/workers/:workerId/text", asyncRoute(async (req, res) => {
    const text = await orchestrator.captureWorkerText(req.params.workerId, workerTextLines);
    res.json({ text });
  }));

  app.post("/api/workers/:workerId/open-terminal", asyncRoute(async (req, res) => {
    await orchestrator.openInExternalTerminal(req.params.workerId);
    res.json({ ok: true });
  }));

  app.post("/api/workers/broadcast-input", asyncRoute(async (req, res) => {
    const input = parseOrThrow(broadcastInputSchema, req.body, "broadcast_invalid_payload");
    const result = await orchestrator.broadcastInput(input.workerIds, input.text, {
      submit: input.submit
    });

    if (result.deliveredWorkerIds.length > 0) {
      statusMonitor.requestPollSoon();
    }

    res.json(result);
  }));
}
