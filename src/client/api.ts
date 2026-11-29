import type {
  BroadcastInputResult,
  ResolvedConfig,
  StopWorkerResult,
  VoiceLineCatalog,
  Worker,
  WorkerSpawnInput
} from "../shared/types";

async function requestJson<T>(input: RequestInfo, init?: RequestInit): Promise<T> {
  const response = await fetch(input, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {})
    },
    ...init
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({ error: response.statusText }))) as {
      error?: string;
    };
    throw new Error(body.error ?? `Request failed: ${response.status}`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function fetchConfig(): Promise<ResolvedConfig> {
  return requestJson<ResolvedConfig>("/api/config");
}

export async function fetchWorkers(): Promise<Worker[]> {
  const response = await requestJson<{ workers: Worker[] }>("/api/workers");
  return response.workers;
}

export function spawnWorker(input: WorkerSpawnInput): Promise<Worker> {
  return requestJson<Worker>("/api/workers/spawn", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function stopWorker(workerId: string): Promise<{ ok: true } & StopWorkerResult> {
  return requestJson<{ ok: true } & StopWorkerResult>(`/api/workers/${workerId}/stop`, {
    method: "POST"
  });
}

export function restartWorker(workerId: string): Promise<Worker> {
  return requestJson<Worker>(`/api/workers/${workerId}/restart`, {
    method: "POST"
  });
}

export function updateWorkerPosition(workerId: string, x: number, y: number): Promise<Worker> {
  return requestJson<Worker>(`/api/workers/${workerId}/position`, {
    method: "PATCH",
    body: JSON.stringify({ x, y })
  });
}

export function renameWorker(workerId: string, displayName: string): Promise<Worker> {
  return requestJson<Worker>(`/api/workers/${workerId}/rename`, {
    method: "PATCH",
    body: JSON.stringify({ displayName })
  });
}

export function setWorkerMovementMode(workerId: string, movementMode: "hold" | "wander"): Promise<Worker> {
  return requestJson<Worker>(`/api/workers/${workerId}/movement-mode`, {
    method: "PATCH",
    body: JSON.stringify({ movementMode })
  });
}

export function setWorkerSilenced(workerId: string, silenced: boolean): Promise<Worker> {
  return requestJson<Worker>(`/api/workers/${workerId}/silenced`, {
    method: "PATCH",
    body: JSON.stringify({ silenced })
  });
}

export function markWorkerCompletionReviewed(workerId: string): Promise<Worker> {
  return requestJson<Worker>(`/api/workers/${workerId}/completion-reviewed`, {
    method: "POST"
  });
}

export async function fetchWorkerText(workerId: string): Promise<string> {
  const response = await requestJson<{ text: string }>(`/api/workers/${workerId}/text`);
  return response.text;
}

export function openWorkerInTerminal(workerId: string): Promise<{ ok: true }> {
  return requestJson<{ ok: true }>(`/api/workers/${workerId}/open-terminal`, {
    method: "POST"
  });
}

export function broadcastWorkerInput(workerIds: string[], text: string, submit = true): Promise<BroadcastInputResult> {
  return requestJson<BroadcastInputResult>("/api/workers/broadcast-input", {
    method: "POST",
    body: JSON.stringify({
      workerIds,
      text,
      submit
    })
  });
}

export function fetchVoiceLineCatalog(avatarType: string): Promise<VoiceLineCatalog> {
  return requestJson<VoiceLineCatalog>(`/api/avatars/${encodeURIComponent(avatarType)}/voice-lines`);
}
