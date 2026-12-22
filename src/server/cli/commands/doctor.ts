import fs from "node:fs";
import type { ResolvedConfig } from "../../../shared/types";
import { getArcaneAgentsPaths, loadResolvedConfig } from "../../config/loadConfig";
import { findExecutable } from "../../platform/shell";
import { recommendTmuxInstall } from "../../setup/prerequisites";
import { directDeliveryTmuxVersion, readTmuxVersion, supportsDirectDelivery } from "../../tmux/tmuxVersion";

type CheckStatus = "ok" | "warn" | "fail";

interface CheckResult {
  status: CheckStatus;
  label: string;
  detail: string;
}

export async function runDoctor(): Promise<number> {
  const checks: CheckResult[] = [];

  const nodeVersion = process.versions.node;
  const [nodeMajor, nodeMinor] = nodeVersion.split(".").map(Number);
  // The first releases of each line that can require() an ES module, which nanoid is.
  if (nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 12) || (nodeMajor === 20 && nodeMinor >= 19)) {
    checks.push({ status: "ok", label: "Node.js", detail: `v${nodeVersion}` });
  } else {
    checks.push({ status: "fail", label: "Node.js", detail: `v${nodeVersion} (requires 20.19+ or 22.12+)` });
  }

  const paths = getArcaneAgentsPaths();
  const configResult = safeLoadConfig(paths);
  const tmuxPath = findExecutable("tmux");
  if (tmuxPath) {
    const version = await readTmuxVersion(configResult.config?.backend.tmux.socketName ?? "arcane-agents");
    checks.push({ status: "ok", label: "tmux", detail: `${version ?? "unknown version"} (${tmuxPath})` });
    checks.push({ label: "Whispers", ...describeWhisperDelivery(version, configResult.config) });
  } else {
    const installRecommendation = recommendTmuxInstall({
      platform: process.platform,
      lookupCommand: findExecutable,
      isRootUser: process.getuid?.() === 0
    });
    checks.push({
      status: "fail",
      label: "tmux",
      detail: installRecommendation
        ? `not found on PATH (install with: ${installRecommendation.command})`
        : "not found on PATH"
    });
  }

  if (fs.existsSync(paths.configPath)) {
    checks.push({ status: "ok", label: "Config", detail: paths.configPath });
  } else {
    checks.push({
      status: "warn",
      label: "Config",
      detail: `missing at ${paths.configPath} (auto-created on 'arcane-agents start' or 'arcane-agents setup')`
    });
  }

  checks.push(...configResult.checks);

  const externalTerminal = configResult.config?.terminal.externalCommand[0];
  if (externalTerminal) {
    const externalTerminalPath = findExecutable(externalTerminal);
    checks.push({
      status: externalTerminalPath ? "ok" : "warn",
      label: "External terminal",
      detail:
        externalTerminalPath ?? `${externalTerminal} not found; optional, set terminal.externalCommand to use another`
    });
  }

  printDoctorReport(checks);
  return checks.some((check) => check.status === "fail") ? 1 : 0;
}

function safeLoadConfig(paths: ReturnType<typeof getArcaneAgentsPaths>): { checks: CheckResult[]; config?: ResolvedConfig } {
  const checks: CheckResult[] = [];
  let config: ResolvedConfig;

  try {
    config = loadResolvedConfig(paths);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unknown config load error";
    checks.push({ status: "fail", label: "Config parse", detail: `${paths.configPath}: ${detail}` });
    return { checks };
  }

  checks.push({
    status: "ok",
    label: "Config parse",
    detail: `${Object.keys(config.projects).length} projects, ${Object.keys(config.runtimes).length} runtimes`
  });

  const runtimeCommandResults = checkRuntimeCommands(config);
  checks.push(...runtimeCommandResults.checks);
  return { checks, config };
}

function checkRuntimeCommands(config: ResolvedConfig): { checks: CheckResult[] } {
  const checks: CheckResult[] = [];
  let availableRuntimeCount = 0;

  for (const [runtimeId, runtime] of Object.entries(config.runtimes)) {
    const executable = runtime.command[0];
    const executablePath = findExecutable(executable);

    if (executablePath) {
      availableRuntimeCount += 1;
      checks.push({
        status: "ok",
        label: `Runtime ${runtimeId}`,
        detail: `${executable} -> ${executablePath}`
      });
    } else {
      checks.push({
        status: "warn",
        label: `Runtime ${runtimeId}`,
        detail: `${executable} not found on PATH`
      });
    }
  }

  if (availableRuntimeCount > 0) {
    checks.push({
      status: "ok",
      label: "Runtime availability",
      detail: `${availableRuntimeCount} runtime command(s) available`
    });
  } else {
    checks.push({
      status: "fail",
      label: "Runtime availability",
      detail: "no configured runtime commands found on PATH"
    });
  }

  return { checks };
}

function printDoctorReport(checks: CheckResult[]): void {
  console.log("[arcane-agents] doctor report");
  for (const check of checks) {
    console.log(`[${check.status}] ${check.label}: ${check.detail}`);
  }

  const hasFailure = checks.some((check) => check.status === "fail");
  if (hasFailure) {
    console.log("[arcane-agents] doctor found blocking issues.");
  } else {
    console.log("[arcane-agents] doctor passed.");
  }
}

function describeWhisperDelivery(
  tmuxVersion: string | undefined,
  config: ResolvedConfig | undefined
): Pick<CheckResult, "status" | "detail"> {
  if (config?.whispers.directDelivery === false) {
    return { status: "ok", detail: "inbox only; direct delivery is off in the config" };
  }
  if (!supportsDirectDelivery(tmuxVersion)) {
    return { status: "warn", detail: `inbox only; direct delivery needs tmux ${directDeliveryTmuxVersion} or newer` };
  }
  return { status: "ok", detail: "direct delivery to idle Claude Code and Codex prompts" };
}
