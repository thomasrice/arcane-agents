import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const extensions: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp"
};

export const pastedImageTypes = Object.keys(extensions);

const dayMs = 24 * 60 * 60 * 1000;
const keepForMs = 7 * dayMs;

/** Saves an image pasted in the browser and returns its path. */
export async function savePastedImage(directory: string, contentType: string, image: Buffer): Promise<string> {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, `${randomUUID()}.${extensions[contentType]}`);
  await fs.writeFile(file, image, { mode: 0o600, flag: "wx" });
  return file;
}

/** Deletes images after a week: now, then daily while the server runs. */
export function expirePastedImages(directory: string): void {
  const run = (): void => {
    removeExpired(directory).catch((error: unknown) => console.warn("[arcane-agents] could not clear old pasted images:", error));
  };
  run();
  setInterval(run, dayMs).unref();
}

async function removeExpired(directory: string): Promise<void> {
  const cutoff = Date.now() - keepForMs;
  for (const name of await fs.readdir(directory).catch(() => [])) {
    const file = path.join(directory, name);
    const stats = await fs.stat(file).catch(() => undefined);
    if (stats?.isFile() && stats.mtimeMs < cutoff) {
      await fs.rm(file, { force: true });
    }
  }
}
