import fs from "node:fs";
import path from "node:path";
import { getArcaneAgentsPaths } from "../config/loadConfig";
import { resolveAppPath } from "../utils/appRoot";

/**
 * Where maps and characters come from, most specific first. The user's folder
 * mirrors the bundled one, so a file there adds to the bundled set or replaces
 * the bundled file with the same path.
 */
export function assetRoots(): string[] {
  return [path.join(getArcaneAgentsPaths().configDir, "assets"), resolveAppPath("assets")];
}

export function assetFolders(...segments: string[]): string[] {
  return assetRoots().map((root) => path.join(root, ...segments));
}

export function findAsset(...segments: string[]): string | undefined {
  return assetFolders(...segments).find((candidate) => fs.existsSync(candidate));
}
