import fs from "node:fs";
import type { Worker, WorkerPosition } from "../../../shared/types";
import { fallbackSpawnCenter, type MapSpawnArea, type RawMap } from "../../../shared/mapSpec";
import { findMapFile } from "../../assets/assetPaths";
import type { MapSpec } from "./types";

const defaultSpawnSeparationDistancePx = 52;

interface NextSpawnPositionInput {
  activeWorkers: Worker[];
  spec: MapSpec | undefined;
  spawnSeparationDistancePx?: number;
  anchorPositions?: WorkerPosition[];
}

export function loadMapSpec(map: string): MapSpec | undefined {
  const mapPath = findMapFile(`${map}.json`);
  if (!mapPath) {
    return undefined;
  }

  try {
    const raw = fs.readFileSync(mapPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<RawMap>;
    if (typeof parsed.tileSize !== "number") {
      return undefined;
    }

    return {
      width: typeof parsed.width === "number" ? parsed.width : undefined,
      height: typeof parsed.height === "number" ? parsed.height : undefined,
      tileSize: parsed.tileSize,
      spawnArea: isSpawnArea(parsed.spawnArea, parsed) ? parsed.spawnArea : undefined
    };
  } catch {
    return undefined;
  }
}

function isSpawnArea(area: Partial<MapSpawnArea> | undefined, map: Partial<RawMap>): area is MapSpawnArea {
  const { x1, y1, x2, y2 } = area ?? {};
  return isTileRange(x1, x2, map.width) && isTileRange(y1, y2, map.height);
}

function isTileRange(from: unknown, to: unknown, limit: unknown): boolean {
  return Number.isInteger(from) && Number.isInteger(to) && 0 <= Number(from) && Number(from) <= Number(to) && Number(to) < Number(limit);
}

export function nextSpawnPosition(input: NextSpawnPositionInput): WorkerPosition {
  return clampToMapBounds(findSpawnPosition(input), input.spec);
}

function findSpawnPosition({ activeWorkers, spec, spawnSeparationDistancePx, anchorPositions }: NextSpawnPositionInput): WorkerPosition {
  const separation = spawnSeparationDistancePx ?? defaultSpawnSeparationDistancePx;

  const anchoredCandidate = nextSpawnPositionNearAnchors(anchorPositions, activeWorkers, spec, separation);
  if (anchoredCandidate) {
    return anchoredCandidate;
  }

  const index = activeWorkers.length;

  if (spec?.spawnArea) {
    const { tileSize, spawnArea } = spec;
    const areaWidth = Math.max(1, spawnArea.x2 - spawnArea.x1 + 1);
    const areaHeight = Math.max(1, spawnArea.y2 - spawnArea.y1 + 1);
    const totalTiles = areaWidth * areaHeight;
    const startTileIndex = index % totalTiles;

    for (let step = 0; step < totalTiles; step += 1) {
      const tileIndex = (startTileIndex + step) % totalTiles;
      const tileOffsetX = tileIndex % areaWidth;
      const tileOffsetY = Math.floor(tileIndex / areaWidth);
      const tileX = spawnArea.x1 + tileOffsetX;
      const tileY = spawnArea.y1 + tileOffsetY;
      const candidate = clampToMapBounds(
        {
          x: (tileX + 0.5) * tileSize,
          y: (tileY + 0.5) * tileSize
        },
        spec
      );

      if (isSpawnPositionFree(candidate, activeWorkers, separation)) {
        return candidate;
      }
    }

    const fallbackOffsetX = startTileIndex % areaWidth;
    const fallbackOffsetY = Math.floor(startTileIndex / areaWidth);
    return {
      x: (spawnArea.x1 + fallbackOffsetX + 0.5) * tileSize,
      y: (spawnArea.y1 + fallbackOffsetY + 0.5) * tileSize
    };
  }

  const spawnCenter = mapCenter(spec) ?? fallbackSpawnCenter;
  const ringSize = 6;
  const ring = Math.floor(index / ringSize);
  const angle = (index % ringSize) * ((Math.PI * 2) / ringSize);
  const radius = 110 + ring * 85;

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const adjustedRadius = radius + attempt * 36;
    const adjustedAngle = angle + attempt * 0.32;
    const candidate = clampToMapBounds(
      {
        x: spawnCenter.x + Math.cos(adjustedAngle) * adjustedRadius,
        y: spawnCenter.y + Math.sin(adjustedAngle) * adjustedRadius
      },
      spec
    );

    if (isSpawnPositionFree(candidate, activeWorkers, separation)) {
      return candidate;
    }
  }

  return {
    x: spawnCenter.x + Math.cos(angle) * radius,
    y: spawnCenter.y + Math.sin(angle) * radius
  };
}

function mapCenter(spec: MapSpec | undefined): WorkerPosition | undefined {
  if (spec?.width === undefined || spec.height === undefined) {
    return undefined;
  }
  return { x: (spec.width * spec.tileSize) / 2, y: (spec.height * spec.tileSize) / 2 };
}

function nextSpawnPositionNearAnchors(
  anchorPositions: WorkerPosition[] | undefined,
  activeWorkers: Worker[],
  spec: MapSpec | undefined,
  separation: number
): WorkerPosition | undefined {
  if (!anchorPositions || anchorPositions.length === 0) {
    return undefined;
  }

  const center = averagePosition(anchorPositions);
  const phaseSeed = activeWorkers.length * 0.37;
  const radialDistances = [
    Math.max(24, separation * 0.8),
    Math.max(36, separation * 1.15),
    Math.max(48, separation * 1.5)
  ];

  const candidates: WorkerPosition[] = [center];
  for (const distance of radialDistances) {
    for (let index = 0; index < 12; index += 1) {
      const angle = phaseSeed + (index / 12) * Math.PI * 2;
      candidates.push({
        x: center.x + Math.cos(angle) * distance,
        y: center.y + Math.sin(angle) * distance
      });
    }
  }

  for (const candidate of candidates) {
    const normalized = clampToMapBounds(candidate, spec);
    if (isSpawnPositionFree(normalized, activeWorkers, separation)) {
      return normalized;
    }
  }

  return clampToMapBounds(center, spec);
}

function averagePosition(positions: WorkerPosition[]): WorkerPosition {
  if (positions.length === 0) {
    return { x: fallbackSpawnCenter.x, y: fallbackSpawnCenter.y };
  }

  let xSum = 0;
  let ySum = 0;
  for (const position of positions) {
    xSum += position.x;
    ySum += position.y;
  }

  return {
    x: xSum / positions.length,
    y: ySum / positions.length
  };
}

export function clampToMapBounds(candidate: WorkerPosition, spec: MapSpec | undefined): WorkerPosition {
  if (!spec || typeof spec.width !== "number" || typeof spec.height !== "number") {
    return candidate;
  }

  const mapWidth = spec.width * spec.tileSize;
  const mapHeight = spec.height * spec.tileSize;
  const margin = Math.max(14, spec.tileSize * 0.45);

  return {
    x: Math.min(Math.max(candidate.x, margin), mapWidth - margin),
    y: Math.min(Math.max(candidate.y, margin), mapHeight - margin)
  };
}

export function isSpawnPositionFree(candidate: WorkerPosition, workers: Worker[], minDistance: number): boolean {
  return workers.every((worker) => {
    return Math.hypot(candidate.x - worker.position.x, candidate.y - worker.position.y) >= minDistance;
  });
}
