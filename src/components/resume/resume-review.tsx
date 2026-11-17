"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputStyles } from "@/components/ui/field";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import { useUnsavedGuard } from "@/lib/use-unsaved-guard";
import { PROFILE_FIELDS, QUESTION_FIELDS, ENTRY_FIELDS, ENTRY_TYPES, applyResumeReview, validValue, type JobStatus, type ResumeDraft, type SaveResult } from "@/lib/resume-prefill";
import { initialChoices, sameAsCurrent, selectedReview, willSave, type ReviewContext } from "@/lib/resume-review";
import { DEGREE_LEVELS, MONTHS } from "@/lib/options";
import { ENTRY_META } from "@/lib/entries";

function label(key: string) {
  const [group, name] = key.split(".");
  const fields = group === "profile" ? PROFILE_FIELDS : QUESTION_FIELDS;
  return (fields as Record<string, string>)[name] ?? key;
}

export function ResumeReview({ jobId, draft, context, status = "ready", onSaved, onCancel }: {
  jobId: string; draft: ResumeDraft; context: ReviewContext; status?: JobStatus;
  onSaved: (result: SaveResult) => Promise<void>; onCancel: () => void;
}) {
  const [choices, setChoices] = useState(() => initialChoices(draft, context));
  const [saving, setSaving] = useState(false);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState("");
  useUnsavedGuard(!applied);
  async function save() {
    if (saving) return;
    setError("");
    try {
      const review = selectedReview(choices.fields, choices.entries);
      for (const f of review.fields) if (!validValue(f.key, f.value)) throw new Error(`Check ${label(f.key)}.`);
      for (const e of review.entries) for (const [k, v] of Object.entries(e.fields)) if (!validValue(k, v)) throw new Error(`Check ${k.replaceAll("_", " ")} in your experience.`);
      for (const e of review.entries) {
        const f = e.fields;
        if (f.start_year && f.end_year && (+f.start_year > +f.end_year || +f.start_year === +f.end_year && f.start_month && f.end_month && +f.start_month > +f.end_month)) {
          throw new Error("An experience end date is before its start date. Check the dates before saving.");
        }
      }
      setSaving(true);
      const result = await applyResumeReview(jobId, review.fields, review.entries);
      // An older backend ignores saves for suggestions saved before. Say so; never report it as success.
      if (result.alreadyApplied) throw new Error("Nothing was changed: these suggestions were already saved once, and this save could not apply more. Edit the remaining answers directly in your profile and questionnaire.");
      setApplied(true);
      await onSaved(result);
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t save. Try again."); }
    finally { setSaving(false); }
  }
  const count = choices.fields.filter(willSave).length + choices.entries.filter(e => e.selected).length;
  return <div className="space-y-5">
    <div><p className="text-xs font-bold uppercase tracking-widest text-brand-700">Your resume, your say</p>
      <h2 className="mt-2 text-2xl font-semibold tracking-tight text-navy-900">Review your information</h2>
      <p className="mt-2 text-sm leading-6 text-slate-500">AI suggestions can be wrong. Check the quoted source and edit anything below. Existing answers stay unchanged unless you explicitly approve replacing them.</p></div>
    {status === "applied" && <Notice tone="info">You saved suggestions from this resume before. Answers that already match your profile are marked “Already in your profile”. You can still approve anything you skipped; nothing changes until you save.</Notice>}
    {draft.fields.length === 0 && draft.entries.length === 0 && <Notice tone="info">We couldn’t confidently identify any supported fields. Your resume is saved; you can complete your profile manually.</Notice>}
    {choices.fields.map((choice, index) => {
      const change = (patch: Partial<typeof choice>) => setChoices(c => ({ ...c, fields: c.fields.map((f, i) => i === index ? { ...f, ...patch } : f) }));
      const declined = Array.isArray(context.questionnaire.declined_questions) && context.questionnaire.declined_questions.includes(choice.fact.key.split(".")[1]);
      const current = typeof choice.expected === "object" && choice.expected ? Object.values(choice.expected).filter(Boolean).join(" · ") : String(choice.expected ?? "");
      // Matches what is saved: nothing to approve. Editing the value to something different re-enables it.
      const same = choice.existing && sameAsCurrent(choice.fact.key, choice.value, choice.expected);
      return <Card key={choice.fact.key} className="p-5">
        <label className="flex items-start gap-3 text-sm font-semibold text-navy-900"><input type="checkbox" className="mt-1 size-4 accent-emerald-700" checked={choice.selected && !same} disabled={saving || !!declined || same}
          onChange={e => change({ selected: e.target.checked })} />Use {label(choice.fact.key)}
          {same ? <span className="ml-auto rounded-full bg-slate-100 px-2 py-1 text-[10px] text-slate-600">Already in your profile</span>
            : <span className="ml-auto rounded-full bg-brand-50 px-2 py-1 text-[10px] text-brand-700">AI suggestion</span>}</label>
        {choice.existing && <p className="mt-3 break-words text-xs text-slate-500">Current answer: {current}</p>}
        {choice.fact.key === "profile.degree_level" || choice.fact.key === "profile.graduation_month" ?
          <Select id={`resume-${index}`} label={label(choice.fact.key)} value={choice.value} disabled={saving || !!declined} className="mt-3"
            options={choice.fact.key === "profile.degree_level" ? DEGREE_LEVELS : MONTHS} onChange={e => change({ value: e.target.value })} /> :
          <Field id={`resume-${index}`} label={label(choice.fact.key)} value={choice.value} disabled={saving || !!declined} className="mt-3"
            type={choice.fact.key === "profile.contact_email" ? "email" : choice.fact.key.endsWith("_url") ? "url" : choice.fact.key === "profile.gpa" || choice.fact.key.endsWith("_year") ? "number" : "text"}
            step={choice.fact.key === "profile.gpa" ? "0.01" : undefined} onChange={e => change({ value: e.target.value })} />}
        <details className="mt-3 text-xs text-slate-500"><summary className="cursor-pointer">Show resume evidence</summary><blockquote className="mt-2 whitespace-pre-wrap break-words border-l-2 border-brand-200 pl-3">{choice.fact.evidence}</blockquote></details>
        {choice.existing && !same && <label className="mt-3 flex items-start gap-2 text-xs font-medium text-slate-600"><input type="checkbox" checked={choice.replace} disabled={saving || !!declined}
          onChange={e => change({ replace: e.target.checked, selected: e.target.checked })} />I approve replacing this existing answer.</label>}
        {declined && <p className="mt-2 text-xs text-slate-500">You previously declined this question. It will stay unchanged.</p>}
      </Card>;
    })}
    {choices.entries.length > 0 && <div><h3 className="font-bold text-navy-900">Experience, education & projects</h3>
      <p className="mt-1 text-xs leading-6 text-slate-500">Matched existing entries are kept as they are. Unstated dates remain blank. “Current” is only suggested when your resume says so.</p></div>}
    {choices.entries.map((entry, index) => {
      function changeField(key: string, value: string) { setChoices(c => ({ ...c, entries: c.entries.map((e, i) => i === index ? { ...e, fields: { ...e.fields, [key]: value } } : e) })); }
      return <Card key={index} className="p-5">
        <label className="flex items-center gap-3 text-sm font-bold text-navy-900"><input type="checkbox" className="size-4 accent-emerald-700" checked={entry.selected} disabled={saving}
          onChange={event => setChoices(c => ({ ...c, entries: c.entries.map((e, i) => i === index ? { ...e, selected: event.target.checked } : e) }))} /><span className="min-w-0 break-words">Include {ENTRY_META[entry.entry_type].label}: {entry.fields.title}</span></label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Select id={`entry-${index}-type`} label="Entry category" value={entry.entry_type} disabled={saving}
            options={ENTRY_TYPES.map(value => ({ value, label: ENTRY_META[value].label }))}
            onChange={event => setChoices(c => ({ ...c, entries: c.entries.map((e, i) => i === index ? { ...e, entry_type: event.target.value as typeof e.entry_type } : e) }))} />
          {ENTRY_FIELDS.map(key => key === "is_current" ? <Select key={key} id={`entry-${index}-${key}`} label="Currently involved?" optional disabled={saving}
            value={entry.fields[key] ?? ""} options={[{ value: "true", label: "Yes" }, { value: "false", label: "No" }]} placeholder="Not stated"
            onChange={e => changeField(key, e.target.value)} /> : key === "description" ?
            <div key={key} className="sm:col-span-2"><label htmlFor={`entry-${index}-${key}`} className="text-[13px] font-semibold text-navy-900">Description, technologies & links</label>
              <textarea id={`entry-${index}-${key}`} rows={5} className={inputStyles({ className: "mt-1 p-3" })} disabled={saving} value={entry.fields[key] ?? ""} onChange={e => changeField(key, e.target.value)} /></div> :
            key.endsWith("_month") ? <Select key={key} id={`entry-${index}-${key}`} label={key === "start_month" ? "Start month" : "End month"} optional options={MONTHS} placeholder="Not stated" disabled={saving} value={entry.fields[key] ?? ""}
              onChange={e => changeField(key, e.target.value)} /> :
            <Field key={key} id={`entry-${index}-${key}`} label={key.charAt(0).toUpperCase() + key.slice(1).replaceAll("_", " ")} optional={key !== "title"} disabled={saving} value={entry.fields[key] ?? ""}
              type={key.endsWith("_year") ? "number" : "text"} onChange={e => changeField(key, e.target.value)} />)}
        </div>
        <details className="mt-3 text-xs text-slate-500"><summary className="cursor-pointer">Show resume evidence</summary>
          {draft.entries[index].fields.map(f => <p className="mt-2 whitespace-pre-wrap break-words" key={f.key}><strong>{f.key.replaceAll("_", " ")}:</strong> {f.evidence}</p>)}</details>
      </Card>;
    })}
    {error && <Notice tone="error">{error}</Notice>}
    <div className="sticky bottom-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-lg">
      <Button type="button" variant="ghost" disabled={saving} onClick={() => { if (window.confirm("Discard these unsaved suggestions? Your existing answers will stay unchanged.")) onCancel(); }}>Discard suggestions</Button>
      <Button type="button" loading={saving} disabled={count === 0} onClick={() => void save()}>{count === 0 ? "Nothing selected to save" : `Save ${count} reviewed ${count === 1 ? "item" : "items"}`}</Button>
    </div>
  </div>;
}
