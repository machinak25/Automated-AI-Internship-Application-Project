"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { supabase } from "@/lib/supabase";

type Overview = Record<string, unknown>;
type State =
  | { status: "loading" }
  | { status: "ready"; data: Overview; loadedAt: Date }
  | { status: "denied" }
  | { status: "missing" }
  | { status: "error" };

const SECTIONS: Array<{ title: string; items: Array<[key: string, label: string, hint?: string]> }> = [
  {
    title: "Students see",
    items: [
      ["activePublishedInternships", "Internships visible now", "Includes manually approved listings such as Stripe"],
      ["pipelineManagedActiveInternships", "Active pipeline listings"],
      ["newInternships24h", "New in the last 24 hours"],
      ["newInternships7d", "New in the last 7 days"],
    ],
  },
  {
    title: "Employers",
    items: [
      ["companies", "Discovered companies"],
      ["boards", "Registered boards"],
      ["verifiedBoards", "Verified boards"],
      ["authorizedBoards", "Authorized to import"],
      ["publishingBoards", "Publishing automatically"],
      ["boardsWithMatches", "Boards with student roles"],
    ],
  },
  {
    title: "Needs attention",
    items: [
      ["pendingPermissionReviews", "Pending permission reviews"],
      ["failedBoards", "Failed boards"],
      ["staleBoards", "Not verified for 7+ days"],
      ["boardsHoldingListingsWithoutMatches", "Holding listings with no current roles"],
      ["policiesExpiringSoon", "Permissions expiring in 14 days"],
      ["blockedBoards", "Blocked boards"],
    ],
  },
];

const number = (value: unknown) => (typeof value === "number" ? value.toLocaleString("en-US") : "—");
function when(value: unknown) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return "Never";
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function PipelineOverview() {
  const [state, setState] = useState<State>({ status: "loading" });

  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let active = true;
    async function fetchOverview() {
      let next: State;
      try {
        const { data, error } = await supabase.rpc("pipeline_admin_overview");
        if (error) next = { status: error.code === "42501" ? "denied" : error.code === "PGRST202" ? "missing" : "error" };
        else next = data && typeof data === "object" ? { status: "ready", data: data as Overview, loadedAt: new Date() } : { status: "error" };
      } catch {
        next = { status: "error" };
      }
      if (active) setState(next);
    }
    void fetchOverview();
    return () => {
      active = false;
    };
  }, [reloads]);

  const load = () => {
    setState({ status: "loading" });
    setReloads((n) => n + 1);
  };

  if (state.status === "loading") {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-slate-500">
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        Loading pipeline status…
      </p>
    );
  }
  if (state.status === "denied") {
    return <Notice tone="error">This page is only available to Applyra administrators.</Notice>;
  }
  if (state.status === "missing") {
    return (
      <Notice tone="error">
        Pipeline monitoring isn&apos;t installed yet. Apply <code className="font-mono">supabase/migrations/0006_pipeline_operations.sql</code> to enable it.
      </Notice>
    );
  }
  if (state.status === "error") {
    return (
      <div className="space-y-3">
        <Notice tone="error">The pipeline status couldn&apos;t be loaded. Check your connection and try again.</Notice>
        <Button variant="secondary" size="sm" onClick={load}>Try again</Button>
      </div>
    );
  }

  const { data } = state;
  const latest = (data.latestRun ?? null) as { startedAt?: string; finishedAt?: string | null; summary?: Record<string, unknown> } | null;
  const failures = (data.failuresByReason ?? {}) as Record<string, unknown>;

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex flex-wrap gap-2">
          <Flag on={data.importsPaused === true} onLabel="Imports paused" offLabel="Imports running" />
          <Flag on={data.publishingPaused === true} onLabel="Publishing paused" offLabel="Publishing allowed" />
        </div>
        <div className="flex items-center gap-3 text-[13px] text-slate-500">
          <span>Updated {when(state.loadedAt.toISOString())}</span>
          <Button variant="secondary" size="sm" onClick={load}>
            <RefreshCw className="size-3.5" aria-hidden="true" /> Refresh
          </Button>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-3">
        {SECTIONS.map((section) => (
          <Card key={section.title} className="p-5">
            <h2 className="text-[15px] font-semibold text-navy-900">{section.title}</h2>
            <dl className="mt-3 divide-y divide-slate-100">
              {section.items.map(([key, label, hint]) => (
                <div key={key} className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="text-[13px] text-slate-600">
                    {label}
                    {hint && <span className="block text-[12px] text-slate-400">{hint}</span>}
                  </dt>
                  <dd className="text-sm font-semibold tabular-nums text-navy-900">{number(data[key])}</dd>
                </div>
              ))}
            </dl>
          </Card>
        ))}
      </div>

      <Card className="p-5">
        <h2 className="text-[15px] font-semibold text-navy-900">Synchronization</h2>
        <dl className="mt-3 grid gap-x-8 gap-y-3 text-[13px] sm:grid-cols-2">
          <Row label="Last fully successful run" value={when(data.lastSuccessfulRunAt)} />
          <Row label="Last board verified" value={when(data.lastBoardVerifiedAt)} />
          <Row label="Latest run started" value={when(latest?.startedAt)} />
          <Row label="Latest run finished" value={latest ? when(latest.finishedAt) : "—"} />
          {latest?.summary && (
            <Row
              label="Latest run"
              value={["boards", "refreshed", "published", "closed", "verifiedNoMatches", "failures"]
                .map((key) => `${key} ${number(latest.summary?.[key])}`)
                .join(" · ")}
            />
          )}
          <Row
            label="Failure reasons"
            value={Object.keys(failures).length ? Object.entries(failures).map(([k, v]) => `${k.replaceAll("_", " ")}: ${number(v)}`).join(" · ") : "None"}
          />
        </dl>
      </Card>
      <p className="text-[12px] text-slate-400">
        Counts only. Employer names, URLs and permission records stay in the private database tables.
      </p>
    </div>
  );
}

function Flag({ on, onLabel, offLabel }: { on: boolean; onLabel: string; offLabel: string }) {
  return (
    <span
      className={
        on
          ? "rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[12px] font-medium text-amber-800"
          : "rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[12px] font-medium text-emerald-800"
      }
    >
      {on ? onLabel : offLabel}
    </span>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 font-medium text-navy-900">{value}</dd>
    </div>
  );
}
