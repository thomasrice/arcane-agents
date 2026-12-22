import fs from "node:fs";
import path from "node:path";
import { assetFolders } from "./assetPaths";
import { findAvatarFolder } from "./avatarCatalog";

const voiceLineExtension = ".mp3";

/** A complete user avatar brings its own clips. Any other user folder adds clips to the bundled avatar. */
export function listAvatarVoiceLineFiles(avatarType: string): string[] {
  const [userFolder, bundledFolder] = assetFolders("characters");
  const folders = findAvatarFolder(avatarType) === userFolder ? [userFolder] : [userFolder, bundledFolder];
  const files = folders.flatMap((charactersDir) => listVoiceLineFilesIn(charactersDir, avatarType));
  return [...new Set(files)].sort((a, b) => a.localeCompare(b));
}

function listVoiceLineFilesIn(assetsRoot: string, avatarType: string): string[] {
  const voiceLinesDir = resolveVoiceLinesDir(assetsRoot, avatarType);
  if (!voiceLinesDir) {
    return [];
  }

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(voiceLinesDir, { withFileTypes: true });
  } catch {
    return [];
  }

  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name.trim())
    .filter((name) => name.length > 0)
    .filter((name) => name.toLowerCase().endsWith(voiceLineExtension));
}

function resolveVoiceLinesDir(assetsRoot: string, avatarType: string): string | null {
  const trimmedAvatarType = avatarType.trim();
  if (trimmedAvatarType.length === 0) {
    return null;
  }

  const absoluteAssetsRoot = path.resolve(assetsRoot);
  const absoluteVoiceLinesDir = path.resolve(absoluteAssetsRoot, trimmedAvatarType, "voice-lines");
  const expectedPrefix = `${absoluteAssetsRoot}${path.sep}`;

  if (!absoluteVoiceLinesDir.startsWith(expectedPrefix)) {
    return null;
  }

  return absoluteVoiceLinesDir;
}
