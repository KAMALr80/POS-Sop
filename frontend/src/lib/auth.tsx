"use client";

import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useSyncExternalStore } from "react";
import { post, session } from "./api";
import { useIsClient } from "./client";
import type { Session, User } from "./types";

interface AuthState {
  user: User | null;
  ready: boolean;
  isOwner: boolean;
  signIn: (s: Session) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

const subscribe = (cb: () => void) => session.subscribe(cb);
let cached: { raw: string | null; value: Session | null } = { raw: null, value: null };
function snapshot(): Session | null {
  const raw = typeof window === "undefined" ? null : localStorage.getItem("pos_session");
  if (raw !== cached.raw) cached = { raw, value: session.get() };
  return cached.value;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const current = useSyncExternalStore(subscribe, snapshot, () => null);
  const ready = useIsClient();
  const qc = useQueryClient();

  // another tab logged out or in
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === "pos_session") session.set(session.get());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const signIn = useCallback(
    (s: Session) => {
      qc.clear();
      session.set(s);
    },
    [qc],
  );
  const signOut = useCallback(async () => {
    try {
      await post("logout");
    } catch {
      /* the session may already be gone */
    }
    session.set(null);
    qc.clear();
  }, [qc]);

  const user = current?.user ?? null;
  return (
    <AuthContext.Provider value={{ user, ready, isOwner: user?.role === "owner", signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}
