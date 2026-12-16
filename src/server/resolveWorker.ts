import type { Worker } from "../shared/types";

export function resolveWorker<T extends Pick<Worker, "id" | "name" | "displayName">>(workers: T[], query: string): T {
  const exactId = workers.find((worker) => worker.id === query);
  if (exactId) return exactId;
  const normalized = query.toLocaleLowerCase();
  const matches = workers.filter((worker) => worker.displayName?.toLocaleLowerCase() === normalized || worker.name.toLocaleLowerCase() === normalized);
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    throw new Error(`Worker '${query}' is ambiguous. Candidates: ${matches.map((worker) => `${worker.id} (${worker.displayName ?? worker.name})`).join(", ")}.`);
  }
  throw new Error(`No live worker matches '${query}'.`);
}
