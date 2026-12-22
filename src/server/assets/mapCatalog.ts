import fs from "node:fs";
import { hasValidMapSize, mapBackgroundPath, type RawMap } from "../../shared/mapSpec";
import { findAsset } from "./assetPaths";

/** Why a map cannot be shown, or undefined when its files are all usable. */
export function describeMapProblem(map: string): string | undefined {
  try {
    if (!hasValidMapSize(readMapFile<Partial<RawMap>>(`${map}.json`))) {
      return `${map}.json needs whole numbers above zero for width, height and tileSize`;
    }

    const background = mapBackgroundPath(readMapFile<{ backgroundImage?: unknown }>(`${map}.logic.json`).backgroundImage);
    if (!background) {
      return `${map}.logic.json needs a backgroundImage inside the maps folder`;
    }

    return findAsset("maps", background) ? undefined : `its background image ${background} is missing`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function readMapFile<T extends object>(fileName: string): T {
  const filePath = findAsset("maps", fileName);
  if (!filePath) {
    throw new Error(`${fileName} is missing`);
  }

  try {
    return Object(JSON.parse(fs.readFileSync(filePath, "utf8"))) as T;
  } catch {
    throw new Error(`${fileName} is not valid JSON`);
  }
}
