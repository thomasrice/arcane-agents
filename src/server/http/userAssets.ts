import path from "node:path";
import express, { type RequestHandler } from "express";
import { assetRoots, findMapFile } from "../assets/assetPaths";
import { findAvatarFolder } from "../assets/avatarCatalog";
import { imageExtensions } from "../assets/mapCatalog";

// Everything here is served from Arcane's own origin, where a page or script
// could reach the terminals. Packs are shared between people, so only data and
// media formats are served; SVG is left out because it can carry scripts.
const servedExtensions = new Set([...imageExtensions, ".mp3", ".json"]);

/** Serves the user's maps and characters, passing on anything the bundled assets should answer. */
export function serveUserAssets(): RequestHandler {
  const [userRoot] = assetRoots();
  const serve = express.static(userRoot, {
    index: false,
    redirect: false,
    setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff")
  });

  return (req, res, next) => {
    let segments: string[];
    try {
      segments = req.path.split("/").slice(1).map(decodeURIComponent);
    } catch {
      next();
      return;
    }

    const [folder, ...rest] = segments;
    const isServedType = servedExtensions.has(path.extname(segments[segments.length - 1]).toLowerCase());
    if (folder === "maps") {
      const isUserFile = findMapFile(rest.join("/")) === path.join(userRoot, "maps", ...rest);
      return isServedType && isUserFile ? serve(req, res, next) : next();
    }

    if (folder !== "characters") {
      return next();
    }

    const [avatarType, avatarFolder, ...file] = rest;
    if (file.length === 0) {
      // Not a sprite or clip. The manifest route is registered later under this path.
      return next();
    }

    if (findAvatarFolder(avatarType ?? "") === path.join(userRoot, "characters")) {
      // This avatar is entirely the user's, so nothing falls through to a bundled namesake.
      const notFound = () => void res.status(404).end();
      return isServedType ? serve(req, res, notFound) : notFound();
    }

    // Otherwise only voice lines can be added; incomplete sprites must not mix with the bundled ones.
    return isServedType && avatarFolder === "voice-lines" ? serve(req, res, next) : next();
  };
}
