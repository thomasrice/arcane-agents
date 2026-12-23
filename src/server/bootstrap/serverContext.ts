import fs from "node:fs";
import type Database from "better-sqlite3";
import type { ResolvedConfig } from "../../shared/types";
import type { DirectDelivery } from "../../shared/whispers";
import { describeMapProblem } from "../assets/mapCatalog";
import { createDefaultConfig } from "../config/schema";
import { DiscoveryService } from "../config/discovery";
import { applySessionOverrides, getArcaneAgentsPaths, loadResolvedConfig } from "../config/loadConfig";
import { OrchestratorService } from "../orchestrator/orchestratorService";
import { forgetLaunchingAgent } from "../platform/agentSession";
import { openDatabase } from "../persistence/database";
import { WorkerRepository } from "../persistence/workerRepository";
import { StatusMonitor } from "../status/statusMonitor";
import { TmuxAdapter } from "../tmux/tmuxAdapter";
import { directDeliveryTmuxVersion, readTmuxVersion, supportsDirectDelivery } from "../tmux/tmuxVersion";
import { CodexWindowIndex } from "../whispers/codexIdentity";
import { Mailbox } from "../whispers/mailbox";
import { WhisperMonitor } from "../whispers/whisperMonitor";
import { RealtimeHub } from "../ws/realtimeHub";
import { TerminalBridge } from "../ws/terminalBridge";

export interface ServerContext {
  paths: ReturnType<typeof getArcaneAgentsPaths>;
  config: ResolvedConfig;
  db: Database.Database;
  workers: WorkerRepository;
  mailbox: Mailbox;
  tmux: TmuxAdapter;
  orchestrator: OrchestratorService;
  hub: RealtimeHub;
  whispers: WhisperMonitor;
  terminalBridge: TerminalBridge;
  statusMonitor: StatusMonitor;
}

export async function createServerContext(sessionName?: string): Promise<ServerContext> {
  const paths = getArcaneAgentsPaths(sessionName);
  fs.mkdirSync(paths.configDir, { recursive: true });
  fs.mkdirSync(paths.stateDir, { recursive: true });

  const baseConfig = applySessionOverrides(loadResolvedConfig(paths), sessionName);
  const mapProblem = describeMapProblem(baseConfig.map);
  if (mapProblem) {
    console.warn(`[arcane-agents] cannot show map '${baseConfig.map}': ${mapProblem}. Showing the default map.`);
    baseConfig.map = createDefaultConfig().map;
  }

  const discoveryService = new DiscoveryService();
  const initialDiscovery = await discoveryService.discover(baseConfig);
  for (const warning of initialDiscovery.warnings) {
    console.warn(`[arcane-agents] ${warning}`);
  }

  const db = openDatabase(paths.dbPath);
  const workers = new WorkerRepository(db);
  const mailbox = new Mailbox(db);
  const tmux = new TmuxAdapter(baseConfig.backend.tmux, sessionName);
  await tmux.ensureManagedDefaults();
  const orchestrator = new OrchestratorService(baseConfig, workers, tmux);
  orchestrator.setDiscoveredProjects(initialDiscovery.projects);

  const hub = new RealtimeHub();

  // Adopted workers (managed tmux windows with no persisted record) are new to
  // any connected client, so announce them over the realtime hub instead of
  // waiting for the next status poll to surface them. The client's ws handler
  // treats worker-created/worker-updated identically (both upsert), so
  // worker-created is the correct shape for a first-time appearance.
  orchestrator.keepWorkersOnMap();
  await forgetLaunchingAgent((args) => tmux.run(args));
  const reconciliation = await orchestrator.reconcileWithTmux();
  for (const worker of reconciliation.adoptedWorkers) {
    hub.broadcast({
      type: "worker-created",
      worker
    });
  }

  const directDelivery = await resolveDirectDelivery(baseConfig);
  const whispers = new WhisperMonitor(workers, mailbox, hub, tmux, directDelivery);
  const codexWindows = new CodexWindowIndex(tmux, paths.stateDir);
  const statusMonitor = new StatusMonitor({
    onPollComplete: (decisionFor) => {
      void codexWindows.refresh();
      whispers.refresh(decisionFor);
    },
    workers,
    tmux,
    pollIntervalMs: baseConfig.backend.tmux.pollIntervalMs,
    onWorkerUpdated: (worker) => {
      hub.broadcast({
        type: "worker-updated",
        worker
      });
    },
    config: baseConfig
  });

  const terminalBridge = new TerminalBridge(workers, baseConfig.backend.tmux, {
    onSubmittedInput: () => {
      statusMonitor.requestPollSoon();
    },
    onTerminalOutput: () => {
      statusMonitor.requestPollSoon(20);
    }
  });

  return {
    paths,
    config: baseConfig,
    db,
    workers,
    mailbox,
    tmux,
    orchestrator,
    hub,
    whispers,
    terminalBridge,
    statusMonitor
  };
}

async function resolveDirectDelivery(config: ResolvedConfig): Promise<DirectDelivery> {
  if (!config.whispers.directDelivery) {
    return "off";
  }

  const tmuxVersion = await readTmuxVersion(config.backend.tmux.socketName);
  if (supportsDirectDelivery(tmuxVersion)) {
    return "on";
  }

  console.log(
    `[arcane-agents] Whispers will use the inbox only: direct delivery needs tmux ${directDeliveryTmuxVersion} or newer (found ${tmuxVersion ?? "none"}).`
  );
  return "unsupported";
}
