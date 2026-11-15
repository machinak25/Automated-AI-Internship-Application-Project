"use client";

import { useState } from "react";
import { useSession } from "@/components/app/session-provider";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import { US_PERSON_STATUSES } from "@/lib/application-options";
import {
  deleteExportControl,
  saveExportControl,
  type ExportControlEligibility,
} from "@/lib/application-preferences";
import { describeDbError } from "@/lib/db-errors";

/**
 * Optional. Only needed for employers covered by U.S. export-control rules.
 * Never inferred from, and never used to infer, work authorization.
 */
export function ExportControlEditor({
  value,
  onChanged,
}: {
  value: ExportControlEligibility | null;
  onChanged: () => Promise<void>;
}) {
  const { userId } = useSession();
  const [open, setOpen] = useState(Boolean(value));
  const [status, setStatus] = useState(value?.us_person_status ?? "");
  const [countries, setCountries] = useState((value?.citizenship_countries ?? []).join(", "));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-[13px] text-slate-500">
          Some employers in defense and aerospace must ask about U.S. citizenship or residency. Leave this empty until an application asks.
        </p>
        <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>Add an answer</Button>
      </div>
    );
  }

  async function save() {
    const codes = countries.split(/[,\s]+/).map((c) => c.trim().toUpperCase()).filter(Boolean);
    if (codes.some((c) => !/^[A-Z]{2}$/.test(c))) {
      return setMessage({ tone: "error", text: "Use two-letter country codes, e.g. US, CA." });
    }
    setBusy(true);
    const { error } = await saveExportControl(userId, { us_person_status: status || null, citizenship_countries: codes });
    setBusy(false);
    if (error) return setMessage({ tone: "error", text: describeDbError(error) });
    setMessage({ tone: "success", text: "Saved. Applyra will still ask you to confirm this on each application." });
    await onChanged();
  }

  async function clear() {
    setBusy(true);
    const { error } = await deleteExportControl(userId);
    setBusy(false);
    if (error) return setMessage({ tone: "error", text: describeDbError(error) });
    setStatus(""); setCountries(""); setOpen(false); setMessage(null);
    await onChanged();
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Select
        id="us_person_status"
        label="Which of these applies to you?"
        optional
        options={US_PERSON_STATUSES}
        value={status}
        onChange={(e) => setStatus(e.target.value)}
        className="sm:col-span-2"
      />
      <Field
        id="citizenship_countries"
        label="Countries of citizenship"
        optional
        hint="Two-letter codes, e.g. US, IN"
        value={countries}
        onChange={(e) => setCountries(e.target.value)}
        className="sm:col-span-2"
      />
      {message && <Notice tone={message.tone} className="sm:col-span-2">{message.text}</Notice>}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="button" onClick={save} loading={busy}>Save</Button>
        <Button type="button" variant="ghost" onClick={clear} disabled={busy}>Remove</Button>
      </div>
    </div>
  );
}
