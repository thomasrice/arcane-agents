import fs from "node:fs";
import path from "node:path";
import { getArcaneAgentsPaths } from "../config/loadConfig";
import { resolveAppPath } from "../utils/appRoot";

/** Where maps and characters come from: the user's folder, then the bundled one it mirrors. */
export function assetRoots(): string[] {
  return [path.join(getArcaneAgentsPaths().configDir, "assets"), resolveAppPath("assets")];
}

export function assetFolders(...segments: string[]): string[] {
  return assetRoots().map((root) => path.join(root, ...segments));
}

/**
 * Bundled maps win over a user file with the same path, so the default map is
 * always intact to fall back to. A custom map needs its own name.
 */
export function findMapFile(filePath: string): string | undefined {
  return assetFolders("maps", filePath).reverse().find((candidate) => fs.existsSync(candidate));
}
