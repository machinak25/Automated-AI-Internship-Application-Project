"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isSchemaError } from "@/lib/db-errors";
import { PROFILE_COLUMNS, normalizeProfile, type Profile } from "@/lib/profile";
import {
  QUESTIONNAIRE_COLUMNS,
  normalizeQuestionnaire,
  type Questionnaire,
} from "@/lib/questionnaire";
import { RESUME_COLUMNS, type Resume } from "@/lib/resumes";

export type LoadError = {
  message: string;
  /** True when the database hasn't been set up yet (see supabase/README.md). */
  schema: boolean;
};

type SessionData = {
  profile: Profile | null;
  resumes: Resume[];
  questionnaire: Questionnaire | null;
  loadError: LoadError | null;
};

type SessionValue = SessionData & {
  userId: string;
  email: string;
  setProfile: (profile: Profile) => void;
  setQuestionnaire: (questionnaire: Questionnaire) => void;
  /** Re-fetches profile, resumes and questionnaire from Supabase. */
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<SessionValue | null>(null);

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error("useSession must be used inside <SessionProvider>");
  }
  return value;
}

async function fetchSessionData(userId: string): Promise<SessionData> {
  const [profileRes, resumesRes, questionnaireRes] = await Promise.all([
    supabase.from("profiles").select(PROFILE_COLUMNS).eq("user_id", userId).maybeSingle(),
    supabase
      .from("resumes")
      .select(RESUME_COLUMNS)
      .eq("user_id", userId)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("questionnaire_responses")
      .select(QUESTIONNAIRE_COLUMNS)
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  const errors = [profileRes.error, resumesRes.error, questionnaireRes.error].filter(
    (error): error is NonNullable<typeof error> => error != null
  );

  return {
    profile: profileRes.data
      ? normalizeProfile(profileRes.data as unknown as Record<string, unknown>)
      : null,
    resumes: (resumesRes.data ?? []) as unknown as Resume[],
    questionnaire: questionnaireRes.data
      ? normalizeQuestionnaire(questionnaireRes.data as unknown as Record<string, unknown>)
      : null,
    loadError:
      errors.length > 0
        ? {
            message: Array.from(new Set(errors.map((error) => error.message))).join(" "),
            schema: errors.some(isSchemaError),
          }
        : null,
  };
}

type State =
  | { status: "loading" }
  | ({ status: "ready"; userId: string; email: string } & SessionData);

/**
 * Guards signed-in routes: loads the Supabase user plus their profile, resumes
 * and questionnaire, redirecting to /login when there is no session.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let active = true;

    async function load() {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (!active) return;

      if (authError || !auth.user) {
        router.replace("/login");
        return;
      }

      const data = await fetchSessionData(auth.user.id);
      if (!active) return;

      setState({
        status: "ready",
        userId: auth.user.id,
        email: auth.user.email ?? "",
        ...data,
      });
    }

    load();

    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") router.replace("/login");
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [router]);

  const setProfile = useCallback((profile: Profile) => {
    setState((current) => (current.status === "ready" ? { ...current, profile } : current));
  }, []);

  const setQuestionnaire = useCallback((questionnaire: Questionnaire) => {
    setState((current) =>
      current.status === "ready" ? { ...current, questionnaire } : current
    );
  }, []);

  const reload = useCallback(async () => {
    if (state.status !== "ready") return;
    const data = await fetchSessionData(state.userId);
    setState((current) => (current.status === "ready" ? { ...current, ...data } : current));
  }, [state]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    router.replace("/login");
  }, [router]);

  const value = useMemo<SessionValue | null>(
    () =>
      state.status === "ready"
        ? {
            userId: state.userId,
            email: state.email,
            profile: state.profile,
            resumes: state.resumes,
            questionnaire: state.questionnaire,
            loadError: state.loadError,
            setProfile,
            setQuestionnaire,
            reload,
            signOut,
          }
        : null,
    [state, setProfile, setQuestionnaire, reload, signOut]
  );

  if (!value) {
    return (
      <div
        role="status"
        className="flex min-h-screen flex-1 items-center justify-center gap-2.5 text-sm text-slate-500"
      >
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        Loading your workspace…
      </div>
    );
  }

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
