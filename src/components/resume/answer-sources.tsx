"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/components/app/session-provider";
import { RESUME_PREFILL_ENABLED, PROFILE_FIELDS, QUESTION_FIELDS } from "@/lib/resume-prefill";
import { supabase } from "@/lib/supabase";

type Source = { field_key: string; value: unknown; source: string };
/** Only label a saved suggestion while it still matches the current answer. */
export function AnswerSources() {
  const { userId, profile, questionnaire, entries } = useSession();
  const [sources, setSources] = useState<Source[]>([]);
  useEffect(() => {
    if (!RESUME_PREFILL_ENABLED) return;
    let cancelled = false;
    void supabase.from("resume_answer_sources").select("field_key,value,source").eq("user_id", userId).then(({ data }) => {
      if (!cancelled) setSources(data ?? []);
    });
    return () => { cancelled = true; };
  }, [userId, profile, questionnaire, entries]);
  const current = sources.flatMap(source => {
    const [table, key] = source.field_key.split(".");
    if (table === "entry") {
      const entry = entries.find(e => e.id === key);
      if (!entry || typeof source.value !== "object" || !source.value) return [];
      if (Object.entries(source.value).some(([k, v]) => String((entry as unknown as Record<string, unknown>)[k] ?? "") !== String(v ?? ""))) return [];
      return [{ ...source, label: entry.title }];
    }
    const row = table === "profile" ? profile : questionnaire;
    if (!row || JSON.stringify((row as unknown as Record<string, unknown>)[key] ?? null) !== JSON.stringify(source.value)) return [];
    const labels = table === "profile" ? PROFILE_FIELDS : QUESTION_FIELDS;
    return [{ ...source, label: (labels as Record<string, string>)[key] ?? key }];
  });
  if (!RESUME_PREFILL_ENABLED || !current.length) return null;
  return <details className="my-5 rounded-2xl border border-brand-100 bg-brand-50 p-4 text-xs text-slate-600">
    <summary className="cursor-pointer font-semibold text-brand-700">Resume-reviewed answers ({current.length})</summary>
    <p className="mt-2 leading-6">These answers came from a resume review. Other answers were entered manually. You can edit everything in the sections below.</p>
    <ul className="mt-2 space-y-1">{current.map(s => <li key={s.field_key}>{s.label} · {s.source === "ai_reviewed" ? "AI extracted, student reviewed" : "Student edited during review"}</li>)}</ul>
  </details>;
}
