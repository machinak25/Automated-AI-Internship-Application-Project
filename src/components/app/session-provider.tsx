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
import { isSchemaError, type DbError } from "@/lib/db-errors";
import { fetchDisclosures, type Disclosures } from "@/lib/disclosures";
import { fetchEmployerAnswers } from "@/lib/employer-answers";
import { fetchEntries } from "@/lib/entries";
import { fetchProfile, type Profile } from "@/lib/profile";
import { fetchQuestionnaire, type Questionnaire } from "@/lib/questionnaire";
import { RESUME_COLUMNS, type Resume } from "@/lib/resumes";
import type { AccountData } from "@/lib/setup";

export type LoadError = {
  message: string;
  /** True when the database hasn't been set up yet (see supabase/README.md). */
  schema: boolean;
};

type SessionData = AccountData & { loadError: LoadError | null };

type SessionValue = SessionData & {
  userId: string;
  email: string;
  setProfile: (profile: Profile) => void;
  setQuestionnaire: (questionnaire: Questionnaire) => void;
  setDisclosures: (disclosures: Disclosures) => void;
  /** Re-fetches everything from Supabase. */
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
  const [profileRes, resumesRes, questionnaireRes, entriesRes, employerRes, disclosuresRes] =
    await Promise.all([
      fetchProfile(userId),
      supabase
        .from("resumes")
        .select(RESUME_COLUMNS)
        .eq("user_id", userId)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: false }),
      fetchQuestionnaire(userId),
      fetchEntries(userId),
      fetchEmployerAnswers(userId),
      fetchDisclosures(userId),
    ]);

  const errors = [
    profileRes.error,
    resumesRes.error,
    questionnaireRes.error,
    entriesRes.error,
    employerRes.error,
    disclosuresRes.error,
  ].filter((error): error is DbError => error != null);

  return {
    profile: profileRes.profile,
    resumes: (resumesRes.data ?? []) as unknown as Resume[],
    questionnaire: questionnaireRes.questionnaire,
    entries: entriesRes.entries,
    employerAnswers: employerRes.employerAnswers,
    disclosures: disclosuresRes.disclosures,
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
 * Guards signed-in routes: loads the Supabase user plus everything stored
 * about them, redirecting to /login when there is no session.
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
        router.replace(['/auto-apply','/live-browser'].includes(window.location.pathname)
          ? `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}` : '/login');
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

  const setDisclosures = useCallback((disclosures: Disclosures) => {
    setState((current) => (current.status === "ready" ? { ...current, disclosures } : current));
  }, []);

  const userId = state.status === "ready" ? state.userId : null;

  const reload = useCallback(async () => {
    if (!userId) return;
    const data = await fetchSessionData(userId);
    setState((current) => (current.status === "ready" ? { ...current, ...data } : current));
  }, [userId]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    router.replace("/login");
  }, [router]);

  const value = useMemo<SessionValue | null>(() => {
    if (state.status !== "ready") return null;
    const { status: _status, ...rest } = state;
    void _status;
    return { ...rest, setProfile, setQuestionnaire, setDisclosures, reload, signOut };
  }, [state, setProfile, setQuestionnaire, setDisclosures, reload, signOut]);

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
