import type { ResolvedConfig } from "../../shared/types";

// Base URL of the running Arcane Agents server, as seen from this machine.
export function apiBaseUrl(config: ResolvedConfig): string {
  const host = loopbackHost(process.env.ARCANE_AGENTS_API_HOST ?? config.server.host);
  const portRaw = process.env.ARCANE_AGENTS_API_PORT ?? String(config.server.port);
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`Invalid Arcane Agents API port '${portRaw}'.`);
  }
  return `http://${host}:${port}`;
}

function loopbackHost(host: string): string {
  const trimmed = host.trim();
  if (trimmed === "0.0.0.0" || trimmed === "::" || trimmed === "[::]" || trimmed === "*") {
    return "127.0.0.1";
  }
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed;
  }
  return trimmed.includes(":") ? `[${trimmed}]` : trimmed;
}
