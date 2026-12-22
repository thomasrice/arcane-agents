import path from "node:path";
import express, { type RequestHandler } from "express";
import { assetFolders, assetRoots } from "../assets/assetPaths";
import { findAvatarFolder } from "../assets/avatarCatalog";

// Everything here is served from Arcane's own origin, where a page or script
// could reach the terminals. Packs are shared between people, so only data and
// media formats are served; SVG is left out because it can carry scripts.
const servedExtensions = new Set([".png", ".webp", ".jpg", ".jpeg", ".gif", ".mp3", ".json"]);

/** Serves the user's maps and characters, passing on anything the bundled assets should answer. */
export function serveUserAssets(): RequestHandler {
  const [userRoot] = assetRoots();
  const serve = express.static(userRoot, {
    index: false,
    redirect: false,
    setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff")
  });
  return (req, res, next) => (isServed(req.path) ? serve(req, res, next) : next());
}

function isServed(urlPath: string): boolean {
  let segments: string[];
  try {
    segments = urlPath.split("/").slice(1).map(decodeURIComponent);
  } catch {
    return false;
  }

  if (!servedExtensions.has(path.extname(segments[segments.length - 1] ?? "").toLowerCase())) {
    return false;
  }

  const [folder, avatarType, avatarFolder] = segments;
  if (folder !== "characters") {
    return folder === "maps";
  }

  // An incomplete set of sprites must not mix with the bundled ones.
  return avatarFolder === "voice-lines" || findAvatarFolder(avatarType ?? "") === assetFolders("characters")[0];
}
