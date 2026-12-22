import type http from "node:http";
import net from "node:net";
import os from "node:os";
import type { RequestHandler } from "express";
import { forbiddenError } from "./appError";
import { handleRequestError } from "./errorResponse";

export type RequestGuard = (headers: http.IncomingHttpHeaders) => string | undefined;

/**
 * Decides whether a request may reach the server, returning a rejection message
 * or undefined. Arcane has no login, and any web page can send requests to a
 * local port, so two browser-supplied headers stand between a hostile page and
 * the terminals:
 *
 * - Host must name this machine. A DNS-rebinding page reaches the port under its
 *   own domain, which is not an IP address, localhost, or this machine's name.
 * - Origin, sent with every WebSocket and state-changing request, must match the
 *   Host exactly (port included), so only Arcane's own pages can act.
 *
 * Clients without an Origin (the CLI, curl) are not browsers and pass.
 */
export function createRequestGuard(allowedHosts: string[], machineName = os.hostname()): RequestGuard {
  const configured = allowedHosts.map((host) => host.trim().toLowerCase()).filter((host) => host.length > 0);
  const machine = machineName.toLowerCase();
  const shortName = machine.split(".")[0];
  const ownNames = new Set(["localhost", machine, shortName, `${shortName}.local`]);

  const isConfigured = (hostname: string): boolean =>
    configured.some((entry) => (entry.startsWith(".") ? hostname.endsWith(entry) : hostname === entry));

  return ({ host, origin }) => {
    const target = parseUrl(`http://${host ?? ""}`);
    if (!host || !target) {
      return "Missing or invalid Host header.";
    }

    const hostname = bareHostname(target);
    const isThisMachine =
      net.isIP(hostname) !== 0 || ownNames.has(hostname) || hostname.endsWith(".localhost") || isConfigured(hostname);
    if (!isThisMachine) {
      return `Host '${hostname}' is not allowed. If you trust it, add it to server.allowedHosts in the Arcane Agents config and restart.`;
    }

    if (origin === undefined) {
      return undefined;
    }

    const source = parseUrl(origin);
    // Parsing the Host under the Origin's scheme drops a default port from both.
    if (source && source.host.length > 0 && source.host === parseUrl(`${source.protocol}//${host}`)?.host) {
      return undefined;
    }

    // A reverse proxy may rewrite Host, leaving only the public name in Origin.
    // Another port on that name can be a different application, so it never counts.
    if (source && source.port === "" && bareHostname(source) !== hostname && isConfigured(bareHostname(source))) {
      return undefined;
    }

    return `Requests from origin '${origin}' are not allowed. If you trust it, add its hostname to server.allowedHosts in the Arcane Agents config and restart.`;
  };
}

const maxLoggedRejections = 20;

/** Logs each distinct rejection once, because a refused WebSocket shows the browser no reason. */
export function withRejectionLog(guard: RequestGuard): RequestGuard {
  const logged = new Set<string>();
  return (headers) => {
    const rejection = guard(headers);
    if (rejection && !logged.has(rejection) && logged.size < maxLoggedRejections) {
      logged.add(rejection);
      console.warn(`[arcane-agents] refused a request: ${JSON.stringify(rejection)}`);
    }
    return rejection;
  };
}

export function requestGuardMiddleware(guard: RequestGuard): RequestHandler {
  return (req, res, next) => {
    const rejection = guard(req.headers);
    if (rejection) {
      handleRequestError(res, forbiddenError(rejection, "request_not_allowed"));
      return;
    }
    next();
  };
}

/** Extra hostnames from the config file and ARCANE_AGENTS_ALLOWED_HOSTS (comma separated). */
export function resolveAllowedHosts(configured: string[], env = process.env.ARCANE_AGENTS_ALLOWED_HOSTS): string[] {
  return [...configured, ...(env ?? "").split(",")];
}

function parseUrl(value: string): URL | undefined {
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

function bareHostname(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
}
