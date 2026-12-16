import { useEffect } from "react";
import type { Worker, WsServerEvent } from "../../shared/types";
import { fetchConfig, fetchWorkers } from "../api";
import { useAppStore } from "../state/appStore";

const workerReconcileIntervalMs = 30_000;

// Owns the connection to the server: an initial REST hydration, a realtime
// WebSocket with automatic reconnect, and a polling fallback that also fires on
// tab focus / visibility. Writes everything into the app store; components read
// via selectors. Reconnect/poll semantics are preserved from the original
// useArcaneAgentsData exactly.
export function useServerSync(): void {
  useEffect(() => {
    const { setConfig, setWorkers, setErrorText } = useAppStore.getState();

    void Promise.all([fetchConfig(), fetchWorkers()])
      .then(([nextConfig, nextWorkers]) => {
        setConfig(nextConfig);
        setWorkers(nextWorkers);
        selectLinkedWorker(nextWorkers);
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "Failed to load Arcane Agents data";
        setErrorText(message);
      });
  }, []);

  useEffect(() => {
    const { setConfig, setWorkers, upsertWorker, removeWorker, setErrorText } = useAppStore.getState();

    let socket: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let reconcileTimer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    let reconcileInFlight = false;

    const reconcileWorkers = async (): Promise<void> => {
      if (cancelled || reconcileInFlight) {
        return;
      }

      reconcileInFlight = true;
      try {
        const nextWorkers = await fetchWorkers();
        if (cancelled) {
          return;
        }

        setWorkers(nextWorkers);
      } catch {
      } finally {
        reconcileInFlight = false;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") {
        return;
      }

      void reconcileWorkers();
    };

    const handleWindowFocus = () => {
      void reconcileWorkers();
    };

    function connect() {
      if (cancelled) {
        return;
      }

      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${protocol}://${window.location.host}/api/ws`);

      socket.addEventListener("open", () => {
        setErrorText(undefined);
        void reconcileWorkers();
      });

      socket.addEventListener("message", (event) => {
        const payload = JSON.parse(String(event.data)) as WsServerEvent;

        if (payload.type === "init") {
          setConfig(payload.config);
          setWorkers(payload.workers);
          return;
        }

        if (payload.type === "whispers") {
          useAppStore.setState({ whispers: payload.summary });
          return;
        }

        if (payload.type === "worker-created" || payload.type === "worker-updated") {
          upsertWorker(payload.worker);
          return;
        }

        if (payload.type === "worker-removed") {
          removeWorker(payload.workerId);
        }
      });

      socket.addEventListener("error", () => {
        setErrorText("Realtime connection failed. Retrying...");
      });

      socket.addEventListener("close", () => {
        if (!cancelled) {
          retryTimer = setTimeout(connect, 2000);
        }
      });
    }

    reconcileTimer = setInterval(() => {
      void reconcileWorkers();
    }, workerReconcileIntervalMs);

    window.addEventListener("focus", handleWindowFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    connect();

    return () => {
      cancelled = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
      }
      if (reconcileTimer) {
        clearInterval(reconcileTimer);
      }
      window.removeEventListener("focus", handleWindowFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      socket?.close();
    };
  }, []);
}

// A `?worker=<id>` link (printed by `arcane-agents spawn`) selects that Character,
// centres the map on it and focuses its Terminal. The parameter is then dropped
// so a reload does not repeat the jump.
function selectLinkedWorker(workers: Worker[]): void {
  const url = new URL(window.location.href);
  const workerId = url.searchParams.get("worker");
  if (!workerId) {
    return;
  }

  url.searchParams.delete("worker");
  window.history.replaceState(null, "", url);
  if (workers.some((worker) => worker.id === workerId)) {
    useAppStore.getState().applySelection([workerId], { center: true, focusTerminal: true });
  }
}
