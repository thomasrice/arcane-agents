// Runs before `npm pack` and `npm publish`. npm packs files from disk, not from
// git, so work in progress left in a shipped folder would be published with it.
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const shippedSources = ["assets/characters", ":(glob)assets/maps/*.json", "public", "skills"];

if (fs.existsSync(".git")) {
  const untracked = execFileSync("git", ["ls-files", "--others", "--", ...shippedSources], { encoding: "utf8" }).trim();
  if (untracked) {
    console.error(`These files are not in git but would be published. Commit or move them first:\n\n${untracked}\n`);
    process.exit(1);
  }
}
