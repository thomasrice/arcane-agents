import type { AvatarType, ProjectConfig, RuntimeConfig } from "../../../shared/types";
import type { MapSpawnArea } from "../../../shared/mapSpec";

export interface SpawnPlan {
  projectId: string;
  project: ProjectConfig;
  runtimeId: string;
  runtime: RuntimeConfig;
  command: string[];
  displayName?: string;
  avatar?: AvatarType;
}

/**
 * Normalised view of the map used by the spawn planner. Derived from
 * {@link RawMap} by `loadMapSpec`, which leaves `width`/`height`
 * undefined when the file omits or malforms them.
 */
export interface MapSpec {
  width?: number;
  height?: number;
  tileSize: number;
  spawnArea?: MapSpawnArea;
}
