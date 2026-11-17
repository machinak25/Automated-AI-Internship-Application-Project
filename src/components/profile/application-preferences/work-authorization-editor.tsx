"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useSession } from "@/components/app/session-provider";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { YesNo } from "@/components/ui/yes-no";
import { WORK_AUTH_COUNTRIES } from "@/lib/application-options";
import {
  deleteWorkAuthorization,
  saveWorkAuthorization,
  type WorkAuthorization,
} from "@/lib/application-preferences";
import { describeDbError } from "@/lib/db-errors";

const countryName = (code: string) => WORK_AUTH_COUNTRIES.find((c) => c.value === code)?.label ?? code;
const yesNo = (v: boolean | null) => (v == null ? "not answered" : v ? "Yes" : "No");

/** Work authorization outside the U.S. (U.S. answers live in Application questions). */
export function WorkAuthorizationEditor({
  items,
  onChanged,
}: {
  items: WorkAuthorization[];
  onChanged: () => Promise<void>;
}) {
  const { userId } = useSession();
  const [country, setCountry] = useState("");
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [sponsorship, setSponsorship] = useState<boolean | null>(null);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const available = WORK_AUTH_COUNTRIES.filter((c) => !items.some((i) => i.country_code === c.value));

  async function add() {
    if (!country) return setError("Choose a country.");
    if (authorized == null && sponsorship == null) return setError("Answer at least one question.");
    setBusy(true);
    setError("");
    const { error: saveError } = await saveWorkAuthorization(userId, {
      country_code: country,
      authorized,
      requires_sponsorship: sponsorship,
      notes: notes.trim() || null,
    });
    setBusy(false);
    if (saveError) return setError(describeDbError(saveError));
    setCountry(""); setAuthorized(null); setSponsorship(null); setNotes("");
    await onChanged();
  }

  async function remove(id: string) {
    setBusy(true);
    const { error: deleteError } = await deleteWorkAuthorization(id);
    setBusy(false);
    if (deleteError) setError(describeDbError(deleteError));
    else await onChanged();
  }

  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      {items.length > 0 && (
        <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-navy-900">{countryName(item.country_code)}</p>
                <p className="mt-0.5 text-[13px] text-slate-500">
                  Authorized: {yesNo(item.authorized)} · Needs sponsorship: {yesNo(item.requires_sponsorship)}
                  {item.confirmed_at && ` · Confirmed ${new Date(item.confirmed_at).toLocaleDateString()}`}
                </p>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => remove(item.id)} disabled={busy} aria-label={`Remove ${countryName(item.country_code)}`}>
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
        <Select
          id="work_auth_country"
          label="Country"
          options={available}
          value={country}
          onChange={(e) => setCountry(e.target.value)}
          className="sm:col-span-2"
        />
        <YesNo id="work_auth_authorized" label="Are you legally authorized to work there?" value={authorized} onChange={setAuthorized} className="sm:col-span-2" />
        <YesNo id="work_auth_sponsorship" label="Will you now or in the future need visa sponsorship there?" value={sponsorship} onChange={setSponsorship} className="sm:col-span-2" />
        <Textarea id="work_auth_notes" label="Notes" optional rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="sm:col-span-2" />
        <div className="sm:col-span-2">
          <Button type="button" onClick={add} loading={busy}>Save country</Button>
        </div>
      </div>
    </div>
  );
}
