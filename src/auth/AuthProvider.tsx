import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { api, demoLogin } from "../lib/api";
import type { Profile } from "../lib/types";

interface DemoSessionResponse {
  access_token: string;
  profile: Profile;
}

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  error: string | null;
  isAuthenticated: boolean;
  localDemoMode: boolean;
  refreshProfile: () => Promise<void>;
  signInDemoCustomer: (phone: string, otp: string) => Promise<void>;
  signInDemoAdmin: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const localAdminPreviewEnabled =
  import.meta.env.DEV && import.meta.env.VITE_ADMIN_PREVIEW === "true";
export const localDemoMode =
  import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE === "true";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadProfile(): Promise<void> {
    if (localDemoMode) {
      if (!window.sessionStorage.getItem("garage-deals-demo-token")) {
        setProfile(null);
        return;
      }
      try {
        setProfile(await api<Profile>("/me"));
        setError(null);
      } catch {
        window.sessionStorage.removeItem("garage-deals-demo-token");
        setProfile(null);
        setError("Demo session expired. Sign in again to continue the walkthrough.");
      }
      return;
    }
    if (localAdminPreviewEnabled && profile?.role === "admin") return;
    if (!session) {
      setProfile(null);
      return;
    }
    try {
      setProfile(await api<Profile>("/me"));
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load your account.");
      setProfile(null);
    }
  }

  async function acceptDemoSession(path: string, payload: object): Promise<void> {
    const result = await demoLogin<DemoSessionResponse>(path, payload);
    window.sessionStorage.setItem("garage-deals-demo-token", result.access_token);
    setProfile(result.profile);
    setError(null);
  }

  useEffect(() => {
    if (localDemoMode) {
      void loadProfile().finally(() => setLoading(false));
      return;
    }
    if (localAdminPreviewEnabled) {
      setLoading(false);
      return;
    }
    if (!supabase) {
      setLoading(false);
      return;
    }
    let active = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError(sessionError.message);
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setProfile(null);
      setError(null);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (localDemoMode) return;
    void loadProfile();
  }, [session?.access_token]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile,
      loading,
      error,
      isAuthenticated: Boolean(session || profile),
      localDemoMode,
      refreshProfile: loadProfile,
      signInDemoCustomer: async (phone, otp) => {
        await acceptDemoSession("/demo/auth/otp", { phone, otp });
      },
      signInDemoAdmin: async (username, password) => {
        await acceptDemoSession("/demo/admin/login", { username, password });
      },
      signOut: async () => {
        if (localDemoMode || localAdminPreviewEnabled) {
          window.sessionStorage.removeItem("garage-deals-demo-token");
          setProfile(null);
          setError(null);
          return;
        }
        if (!supabase) return;
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) throw signOutError;
      },
    }),
    [session, profile, loading, error],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider.");
  return value;
}
