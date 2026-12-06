// Browser-side JSON fetch helper for the dashboard's same-origin API calls, with typed errors that carry
// the mission links a failed response returned.

/** Mission id and same-origin dashboard/result links read from an error response. */
export interface ApiResponseMetadata {
  missionId?: string;
  dashboardUrl?: string;
  resultUrl?: string;
}

// Only keep known application links. Never retain payment challenge headers.
function metadata(response: Response, payload: unknown): ApiResponseMetadata {
  const body = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const mission = body.mission && typeof body.mission === "object" ? body.mission as Record<string, unknown> : {};
  const id = response.headers.get("x-mission-id") ?? mission.mission_id;
  const localLink = (value: unknown) => {
    if (typeof value !== "string") return undefined;
    try {
      const origin = new URL(response.url || window.location.href).origin;
      const url = new URL(value, origin);
      return url.origin === origin && !url.username && !url.password ? url.href : undefined;
    } catch { return undefined; }
  };
  return {
    missionId: typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id) ? id : undefined,
    dashboardUrl: localLink(response.headers.get("x-dashboard-url") ?? mission.dashboard_url),
    resultUrl: localLink(response.headers.get("x-result-url") ?? mission.result_url),
  };
}

/** A non-2xx API response: HTTP status, the server's error code and message, the raw payload and its links. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public payload: unknown = null,
    public metadata: ApiResponseMetadata = {}
  ) { super(message); }
}

/** Calls a JSON API path with same-origin credentials and returns the body as T; throws ApiError on non-2xx. */
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      response.status,
      typeof payload?.error?.code === "string" ? payload.error.code : "request_failed",
      typeof payload?.error?.message === "string"
        ? payload.error.message
        : `Request could not complete (${response.status}).`,
      payload,
      metadata(response, payload)
    );
  }
  return payload as T;
}
