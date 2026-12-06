import { supabase } from "./supabase";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000/api").replace(/\/$/, "");
const LOCAL_DEMO_MODE = import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE === "true";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const sessionResult = await supabase?.auth.getSession();
  const token =
    sessionResult?.data.session?.access_token ??
    (LOCAL_DEMO_MODE ? window.sessionStorage.getItem("garage-deals-demo-token") : null);
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail =
      payload && typeof payload === "object" && "detail" in payload && typeof payload.detail === "string"
        ? payload.detail
        : `Request failed (${response.status}).`;
    throw new ApiError(detail, response.status);
  }
  return payload as T;
}

export async function demoLogin<T>(path: string, body: object): Promise<T> {
  if (!LOCAL_DEMO_MODE) throw new ApiError("Local demo sign-in is disabled.", 404);
  const headers = new Headers({ "Content-Type": "application/json" });
  const previous = window.sessionStorage.getItem("garage-deals-demo-token");
  if (previous) headers.set("Authorization", `Bearer ${previous}`);
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail =
      payload && typeof payload === "object" && "detail" in payload && typeof payload.detail === "string"
        ? payload.detail
        : `Request failed (${response.status}).`;
    throw new ApiError(detail, response.status);
  }
  return payload as T;
}

export function apiBaseUrl(): string {
  return API_BASE_URL;
}
