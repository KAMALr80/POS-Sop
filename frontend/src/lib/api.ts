"use client";

import type { Session } from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

const TOKEN_KEY = "pos_session";
type Listener = (s: Session | null) => void;
const listeners = new Set<Listener>();

export const session = {
  get(): Session | null {
    if (typeof window === "undefined") return null;
    try {
      return JSON.parse(localStorage.getItem(TOKEN_KEY) ?? "null") as Session | null;
    } catch {
      return null;
    }
  },
  set(s: Session | null) {
    try {
      if (s) localStorage.setItem(TOKEN_KEY, JSON.stringify(s));
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* private mode: keep going in memory */
    }
    listeners.forEach((l) => l(s));
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

type Method = "GET" | "POST" | "PUT" | "DELETE";

/** Call /api/<path>. Throws ApiError with the server's message. A 401 ends the session. */
export async function api<T>(path: string, method: Method = "GET", body?: unknown): Promise<T> {
  const s = session.get();
  let res: Response;
  try {
    res = await fetch(`/api/${path.replace(/^\//, "")}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(s ? { Authorization: `Bearer ${s.token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Cannot reach the server. Check the WiFi and the server computer.", 0);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (res.status === 401 && s && !path.startsWith("login")) session.set(null);
  if (!res.ok) throw new ApiError(data.error ?? `Error ${res.status}`, res.status);
  return data as T;
}

export const get = <T>(path: string) => api<T>(path);
export const post = <T>(path: string, body: unknown = {}) => api<T>(path, "POST", body);
export const put = <T>(path: string, body: unknown = {}) => api<T>(path, "PUT", body);
export const del = <T>(path: string) => api<T>(path, "DELETE");

/** Download a file from the API (e.g. the backup) with the session token. */
export async function download(path: string, fallbackName: string) {
  const s = session.get();
  const res = await fetch(`/api/${path}`, { headers: s ? { Authorization: `Bearer ${s.token}` } : {} });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(data.error ?? "Download failed", res.status);
  }
  const name = /filename="?([^"]+)"?/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
  saveBlob(name, await res.blob());
}

export function saveBlob(name: string, blob: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}

/** A random id for idempotent bill creation. */
export function newRequestId(): string {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
