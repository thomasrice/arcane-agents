import fs from "node:fs";
import path from "node:path";
import { resolveUserPath } from "../../utils/path";
import { resolveAppPath } from "../../utils/appRoot";

const skillName = "arcane-agents";

// Claude Code reads the first. Codex and OpenCode read the second.
const skillFolders = [
  process.env.CLAUDE_CONFIG_DIR ? path.join(process.env.CLAUDE_CONFIG_DIR, "skills") : "~/.claude/skills",
  "~/.agents/skills"
];

const help = `Usage:
  arcane-agents skill           Print the guide for AI agents
  arcane-agents skill install   Install it as a skill for Claude Code, Codex, and OpenCode

Installing writes to ${skillFolders.map((folder) => `${folder}/${skillName}`).join(" and ")}.
Run it again after updating Arcane Agents to refresh the skill.`;

export function runSkill(args: string[]): number {
  const [subcommand, ...extra] = args;
  if (subcommand === "--help" || subcommand === "-h") {
    console.log(help);
    return 0;
  }

  const source = resolveAppPath("skills", skillName);
  if (subcommand === undefined) {
    console.log(fs.readFileSync(path.join(source, "SKILL.md"), "utf8").trimEnd());
    return 0;
  }

  if (subcommand !== "install" || extra.length > 0) {
    console.error(help);
    return 1;
  }

  for (const folder of skillFolders) {
    const target = path.join(resolveUserPath(folder), skillName);
    fs.cpSync(source, target, { recursive: true });
    console.log(`[arcane-agents] installed ${target}`);
  }
  console.log("[arcane-agents] agents started from now on can use it.");
  return 0;
}
