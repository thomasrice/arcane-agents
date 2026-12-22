import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Direct Whisper delivery compares #{pane_output_generation}, added in tmux 3.8,
 * immediately before pasting. Older versions expand it to nothing, so a pane can
 * never be verified and messages would wait in the inbox without explanation.
 */
export const directDeliveryTmuxVersion = "3.8";

/**
 * The version Arcane's terminals run on, for example "3.4" or "3.8a". A running
 * tmux server keeps its old version after tmux is upgraded, so it is asked first.
 */
export async function readTmuxVersion(socketName: string): Promise<string | undefined> {
  const running = await tmuxOutput(["-L", socketName, "display-message", "-p", "#{version}"]);
  return running ?? (await tmuxOutput(["-V"]))?.replace(/^tmux\s+/, "");
}

async function tmuxOutput(args: string[]): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync("tmux", args, { timeout: 2_000 });
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

export function supportsDirectDelivery(version: string | undefined): boolean {
  // Development builds report "next-3.9" (the coming release) or "master".
  // OpenBSD's bundled tmux reports the OS release, which says nothing useful here.
  const match = /^(?:next-)?(\d+)\.(\d+)/.exec(version ?? "");
  if (!match) {
    return version === "master";
  }
  const [major, minor] = [Number(match[1]), Number(match[2])];
  return major > 3 || (major === 3 && minor >= 8);
}
