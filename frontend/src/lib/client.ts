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
