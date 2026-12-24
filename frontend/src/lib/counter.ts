/** The name of this device ("Counter 1"), kept in the browser like version 1. */
export function counterName(): string {
  if (typeof window === "undefined") return "Counter 1";
  try {
    return localStorage.getItem("pos_counter") || "Counter 1";
  } catch {
    return "Counter 1";
  }
}

export function setCounterName(name: string) {
  try {
    if (name.trim()) localStorage.setItem("pos_counter", name.trim().slice(0, 20));
    else localStorage.removeItem("pos_counter");
  } catch {
    /* ignore */
  }
}
