import { useSyncExternalStore } from "react";

const never = () => () => {};

/** False on the server and during hydration, true after. Gate values only the browser has (localStorage). */
export function useIsClient(): boolean {
  return useSyncExternalStore(never, () => true, () => false);
}

/** Whether a CSS media query matches; false on the server. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/**
 * A JSON value in localStorage as an external store (useSyncExternalStore): survives a refresh,
 * follows other tabs, and returns the same object until the stored text changes.
 */
export function localStore<T>(key: string, fallback: T) {
  let raw: string | null | undefined;
  let value = fallback;
  const subs = new Set<() => void>();
  return {
    subscribe(cb: () => void) {
      subs.add(cb);
      const onStorage = (e: StorageEvent) => e.key === key && cb();
      window.addEventListener("storage", onStorage);
      return () => {
        subs.delete(cb);
        window.removeEventListener("storage", onStorage);
      };
    },
    get(): T {
      const r = localStorage.getItem(key);
      if (r !== raw) {
        raw = r;
        try {
          value = r === null ? fallback : (JSON.parse(r) as T);
        } catch {
          value = fallback;
        }
      }
      return value;
    },
    server: () => fallback,
    set(v: T) {
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        /* storage full or blocked */
      }
      subs.forEach((f) => f());
    },
  };
}
