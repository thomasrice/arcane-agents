import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type { ResolvedConfig } from "../../shared/types";
import { partialConfigSchema, resolvedConfigSchema, createDefaultConfig } from "./schema";
import { resolveUserPath } from "../utils/path";

interface ArcaneAgentsPaths {
  configDir: string;
  configPath: string;
  localOverridePath: string;
  stateDir: string;
  dbPath: string;
}

type JsonObject = Record<string, unknown>;

export function isNonDefaultSession(sessionName?: string): boolean {
  return sessionName !== undefined && sessionName !== "default";
}

// Named sessions get their own tmux session and socket so they cannot collide
// with the default instance. This keeps all session-name knowledge (state-dir
// suffixing above, tmux-name suffixing here) inside the config module; callers
// just consume the resolved config.
export function applySessionOverrides(config: ResolvedConfig, sessionName?: string): ResolvedConfig {
  if (!isNonDefaultSession(sessionName)) {
    return config;
  }

  return {
    ...config,
    backend: {
      ...config.backend,
      tmux: {
        ...config.backend.tmux,
        sessionName: `${config.backend.tmux.sessionName}-${sessionName}`,
        socketName: `${config.backend.tmux.socketName}-${sessionName}`
      }
    }
  };
}

export function getArcaneAgentsPaths(sessionName?: string): ArcaneAgentsPaths {
  const configDir = resolveUserPath("~/.config/arcane-agents");
  const baseStateDir = resolveUserPath("~/.local/state/arcane-agents");
  const isNamedSession = sessionName !== undefined && sessionName !== "default";

  const stateDir = isNamedSession
    ? path.join(baseStateDir, "sessions", sessionName)
    : baseStateDir;

  return {
    configDir,
    configPath: path.join(configDir, "config.yaml"),
    localOverridePath: path.join(configDir, "config.local.yaml"),
    stateDir,
    dbPath: path.join(stateDir, "arcane-agents.db")
  };
}

export function loadResolvedConfig(paths = getArcaneAgentsPaths()): ResolvedConfig {
  const userConfig = readConfigFile(paths.configPath);
  const localOverride = readConfigFile(paths.localOverridePath);

  const defaults = defaultsFor([userConfig, localOverride]);
  const merged = deepMerge(deepMerge(defaults as unknown as JsonObject, userConfig), localOverride);
  applyStatusExtensions(merged as JsonObject);
  const parsed = resolvedConfigSchema.parse(merged) as ResolvedConfig;

  const normalizedProjects = Object.fromEntries(
    Object.entries(parsed.projects).map(([projectId, project]) => [
      projectId,
      {
        ...project,
        path: resolveUserPath(project.path),
        source: project.source ?? "config"
      }
    ])
  );

  const normalizedDiscovery = parsed.discovery.map((rule) => ({
    ...rule,
    path: resolveUserPath(rule.path)
  }));

  const finalConfig: ResolvedConfig = {
    ...parsed,
    projects: normalizedProjects,
    discovery: normalizedDiscovery
  };

  const normalizedShortcutConfig = normalizeShortcutProjectReferences(finalConfig);
  validateReferences(normalizedShortcutConfig);

  return normalizedShortcutConfig;
}

/**
 * The default project, which is the folder Arcane started in, only stands in
 * until the user has their own. Shortcuts written against it keep working.
 */
function defaultsFor(userConfigs: JsonObject[]): ResolvedConfig {
  const defaults = createDefaultConfig();
  const hasOwnProjects = userConfigs.some(
    (config) => Object.keys(config.projects ?? {}).length > 0 || (config.discovery as unknown[] | undefined)?.length
  );
  const shortcuts = userConfigs.flatMap((config) => (config.shortcuts ?? []) as ResolvedConfig["shortcuts"]);
  const defaultNames = Object.entries(defaults.projects).flatMap(([id, project]) => [id, project.shortName]);
  if (hasOwnProjects && !shortcuts.some((shortcut) => defaultNames.includes(shortcut.project))) {
    defaults.projects = {};
    defaults.shortcuts = [];
  }
  return defaults;
}

function readConfigFile(filePath: string): JsonObject {
  if (!fs.existsSync(filePath)) {
    return {};
  }

  const raw = fs.readFileSync(filePath, "utf8");
  if (!raw.trim()) {
    return {};
  }

  const parsedYaml = YAML.parse(raw);
  const validated = partialConfigSchema.parse(withoutEmptySections(parsedYaml));
  return validated as JsonObject;
}

/** YAML reads a section whose entries are all commented out as null. Treat it, and an empty file, as unset. */
export function withoutEmptySections(config: unknown): unknown {
  return config === null ? {} : dropNullEntries(config);
}

function dropNullEntries(value: unknown): unknown {
  if (!isRecord(value)) {
    return value;
  }
  const entries = Object.entries(value).filter(([, entry]) => entry !== null);
  return Object.fromEntries(entries.map(([key, entry]) => [key, dropNullEntries(entry)]));
}

function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepMerge(baseValue: unknown, overrideValue: unknown): unknown {
  if (Array.isArray(baseValue) && Array.isArray(overrideValue)) {
    return [...overrideValue];
  }

  if (isRecord(baseValue) && isRecord(overrideValue)) {
    const result: JsonObject = { ...baseValue };
    for (const [key, value] of Object.entries(overrideValue)) {
      result[key] = key in result ? deepMerge(result[key], value) : value;
    }
    return result;
  }

  return overrideValue === undefined ? baseValue : overrideValue;
}

function validateReferences(config: ResolvedConfig): void {
  for (const shortcut of config.shortcuts) {
    if (!config.projects[shortcut.project]) {
      throw new Error(`Shortcut '${shortcut.label}' references unknown project '${shortcut.project}'.`);
    }

    if (!config.runtimes[shortcut.runtime]) {
      throw new Error(`Shortcut '${shortcut.label}' references unknown runtime '${shortcut.runtime}'.`);
    }
  }
}

function normalizeShortcutProjectReferences(config: ResolvedConfig): ResolvedConfig {
  const projectIdsByShortName = new Map<string, string[]>();
  for (const [projectId, project] of Object.entries(config.projects)) {
    const existing = projectIdsByShortName.get(project.shortName);
    if (existing) {
      existing.push(projectId);
    } else {
      projectIdsByShortName.set(project.shortName, [projectId]);
    }
  }

  const normalizedShortcuts = config.shortcuts.map((shortcut) => {
    if (config.projects[shortcut.project]) {
      return shortcut;
    }

    const projectIdMatches = projectIdsByShortName.get(shortcut.project);
    if (!projectIdMatches || projectIdMatches.length === 0) {
      return shortcut;
    }

    if (projectIdMatches.length > 1) {
      throw new Error(
        `Shortcut '${shortcut.label}' references project '${shortcut.project}', but that shortName is ambiguous (${projectIdMatches.join(", ")}). Use an explicit project id.`
      );
    }

    return {
      ...shortcut,
      project: projectIdMatches[0]
    };
  });

  return {
    ...config,
    shortcuts: normalizedShortcuts
  };
}

function applyStatusExtensions(merged: JsonObject): void {
  const status = merged.status;
  if (!isRecord(status)) {
    return;
  }

  const extraInteractiveCommands = status.extraInteractiveCommands;
  if (Array.isArray(extraInteractiveCommands)) {
    const base = Array.isArray(status.interactiveCommands) ? status.interactiveCommands : [];
    status.interactiveCommands = [...new Set([...base, ...extraInteractiveCommands])];
  }
  delete status.extraInteractiveCommands;

  const extraPromptSignatures = status.extraPromptSignatures;
  if (Array.isArray(extraPromptSignatures)) {
    const base = Array.isArray(status.promptSignatures) ? status.promptSignatures : [];
    status.promptSignatures = [...base, ...extraPromptSignatures];
  }
  delete status.extraPromptSignatures;
}
