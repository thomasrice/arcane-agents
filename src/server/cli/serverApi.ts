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

/** Calls the running server, turning a connection failure or an error reply into a readable message. */
export async function requestServer<T>(config: ResolvedConfig, path: string, body?: unknown): Promise<T> {
  const baseUrl = apiBaseUrl(config);
  let response: Response;
  try {
    response = await fetch(baseUrl + path, body === undefined ? undefined : {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error(`Could not reach Arcane Agents at ${baseUrl}. Is it running?`);
  }

  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const message = (payload as { error?: string } | undefined)?.error ?? response.statusText;
    throw new Error(`Request failed (HTTP ${response.status}): ${message}`);
  }
  return payload as T;
}
