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

/** A login kept in localStorage; every screen that reads it follows changes. */
export function sessionStore<S extends { token: string }>(key: string) {
  const listeners = new Set<(s: S | null) => void>();
  return {
    key,
    get(): S | null {
      if (typeof window === "undefined") return null;
      try {
        return JSON.parse(localStorage.getItem(key) ?? "null") as S | null;
      } catch {
        return null;
      }
    },
    set(s: S | null) {
      try {
        if (s) localStorage.setItem(key, JSON.stringify(s));
        else localStorage.removeItem(key);
      } catch {
        /* private mode: keep going in memory */
      }
      listeners.forEach((l) => l(s));
    },
    subscribe(l: (s: S | null) => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}
type Store = ReturnType<typeof sessionStore<{ token: string }>>;

export const session = sessionStore<Session>("pos_session");

type Method = "GET" | "POST" | "PUT" | "DELETE";

/** Call /api/<path>. Throws ApiError with the server's message. A 401 ends that session. */
export async function request<T>(store: Pick<Store, "get" | "set">, path: string, method: Method = "GET", body?: unknown): Promise<T> {
  const s = store.get();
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
  if (res.status === 401 && s && !/^(admin\/)?login/.test(path)) store.set(null);
  if (!res.ok) throw new ApiError(data.error ?? `Error ${res.status}`, res.status);
  return data as T;
}

export const api = <T>(path: string, method: Method = "GET", body?: unknown) => request<T>(session as Pick<Store, "get" | "set">, path, method, body);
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
