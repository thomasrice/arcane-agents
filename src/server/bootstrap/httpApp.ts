import fs from "node:fs";
import path from "node:path";
import express from "express";
import { notFoundError } from "../http/appError";
import { handleRequestError } from "../http/errorResponse";
import { requestGuardMiddleware, type RequestGuard } from "../http/requestGuard";
import { serveUserAssets } from "../http/userAssets";
import { registerWhisperRoutes } from "../http/routes/whisperRoutes";
import { registerApiRoutes } from "../http/routes/registerApiRoutes";
import { resolveAppPath } from "../utils/appRoot";
import type { ServerContext } from "./serverContext";

export function createHttpApp(context: ServerContext, guard: RequestGuard): express.Express {
  const app = express();
  // Before everything else, so a refused request never reaches a parser or a file.
  app.use(requestGuardMiddleware(guard));
  app.use(express.json());

  registerWhisperRoutes(app, context.workers.mailbox, context.whispers);

  app.use("/api/assets", serveUserAssets(), express.static(resolveAppPath("assets")));

  registerApiRoutes(app, {
    orchestrator: context.orchestrator,
    hub: context.hub,
    statusMonitor: context.statusMonitor
  });

  const clientDistPath = resolveAppPath("dist", "client");
  if (process.env.NODE_ENV === "production" && fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get("*", (req, res) => {
      if (req.path.startsWith("/api/")) {
        handleRequestError(res, notFoundError(`Unknown API route: ${req.method} ${req.path}`, "route_not_found"));
        return;
      }
      res.sendFile(path.join(clientDistPath, "index.html"));
    });
  }

  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) {
      return;
    }
    handleRequestError(res, error);
  });

  return app;
}
