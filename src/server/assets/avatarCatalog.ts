import fs from "node:fs";
import path from "node:path";
import { assetFolders } from "./assetPaths";

const requiredAvatarFiles = [
  "rotations/south.png",
  "rotations/east.png",
  "rotations/north.png",
  "rotations/west.png",
  "animations/walk/south/0.png",
  "animations/working/0.png"
] as const;

export function listAvailableAvatarTypes(): string[] {
  const avatarTypes = assetFolders("characters").flatMap(listAvatarTypesIn);
  return [...new Set(avatarTypes)].sort((a, b) => a.localeCompare(b));
}

function listAvatarTypesIn(charactersDir: string): string[] {
  let entries: string[];
  try {
    entries = fs.readdirSync(charactersDir);
  } catch {
    return [];
  }

  return entries.filter((avatarType) => hasRequiredAvatarFiles(charactersDir, avatarType));
}

/**
 * The characters folder that owns an avatar: the user's when their sprite set is
 * complete, otherwise the bundled one. Sprites always come from a single owner,
 * so frames from two packs never mix.
 */
export function findAvatarFolder(avatarType: string): string | undefined {
  return assetFolders("characters").find((charactersDir) => hasRequiredAvatarFiles(charactersDir, avatarType));
}

function hasRequiredAvatarFiles(assetsRoot: string, avatarType: string): boolean {
  return requiredAvatarFiles.every((relativeFilePath) => {
    return fs.existsSync(path.join(assetsRoot, avatarType, relativeFilePath));
  });
}
