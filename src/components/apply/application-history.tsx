
'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Clock3,
  RefreshCw,
  ClipboardList,
} from 'lucide-react';
import { useSession } from '@/components/app/session-provider';
import { supabase } from '@/lib/supabase';
import { formatWhen } from '@/lib/one-click-apply';
import {
  categoryOf,
  type HistoryRun,
  type Category,
  type Filter,
} from '@/lib/application-history';



const COLUMNS =
  'id, company, title, status, confirmation, submitted_at, created_at, internship_id, kind';

const LABELS: Record<Category, string> = {
  verified: 'Verified',
  unverified: 'Unverified',
  attention: 'Action needed',
  progress: 'In progress',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const COLORS: Record<Category, string> = {
  verified: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  unverified: 'bg-orange-50 text-orange-800 border-orange-200',
  attention: 'bg-amber-50 text-amber-800 border-amber-200',
  progress: 'bg-brand-50 text-brand-700 border-brand-200',
  failed: 'bg-red-50 text-red-700 border-red-200',
  cancelled: 'bg-slate-50 text-slate-600 border-slate-200',
};


function HistoryCard({ run }: { run: HistoryRun }) {
  const category = categoryOf(run);

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">
            {run.company}
          </p>

          <h3 className="mt-1 break-words text-sm font-semibold text-navy-900">
            {run.title}
          </h3>

          <p className="mt-2 flex items-center gap-1 text-xs text-slate-500">
            <Clock3 className="size-3" aria-hidden="true" />
            Started {formatWhen(run.created_at)}
          </p>
        </div>

        <span
          className={`rounded-md border px-2 py-1 text-xs font-semibold ${COLORS[category]}`}
        >
          {LABELS[category]}
        </span>
      </div>

      {category === 'verified' && (
        <details className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
          <summary className="cursor-pointer text-sm font-semibold text-emerald-800">
            View submission evidence
          </summary>

          <div className="mt-3 space-y-3">
            <p className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="size-4" aria-hidden="true" />
              Recorded employer confirmation
            </p>

            <blockquote className="break-words rounded-md bg-white p-3 text-sm leading-6 text-slate-700">
              {run.confirmation?.text}
            </blockquote>

            <p className="text-xs text-slate-500">
              Submitted: {formatWhen(run.submitted_at)}
            </p>

            <p className="text-xs text-slate-500">
              Based on confirmation evidence recorded by the application agent.
              This does not indicate a hiring decision.
            </p>
          </div>
        </details>
      )}

      {category === 'unverified' && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 p-3">
          <ShieldAlert
            className="mt-0.5 size-4 shrink-0 text-orange-700"
            aria-hidden="true"
          />

          <div>
            <p className="text-xs font-semibold text-orange-800">
              Submission could not be verified
            </p>

            <p className="mt-1 text-xs leading-5 text-orange-800">
              We cannot confirm that the employer received this application.
              Check with the employer before attempting another submission
              to avoid duplicates.
            </p>
          </div>
        </div>
      )}

      {category === 'attention' && (
        <p className="mt-3 text-xs leading-5 text-amber-800">
          This application requires your attention before it can continue.
        </p>
      )}

      {category === 'progress' && (
        <p className="mt-3 text-xs text-slate-500">
          Application preparation or submission is in progress.
        </p>
      )}

      {category === 'failed' && (
        <p className="mt-3 text-xs text-red-700">
          The agent reported that the application could not be completed.
        </p>
      )}

      {run.internship_id && (
        <a
          href={`/internships?job=${encodeURIComponent(run.internship_id)}`}
          className="mt-4 inline-block text-xs font-medium text-brand-700 underline"
        >
          View internship
        </a>
      )}
    </article>
  );
}

function HistoryContent({ userId }: { userId: string }) {
  const [runs, setRuns] = useState<HistoryRun[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const fetchRuns = useCallback(async () => {
    return await supabase
      .from('application_runs')
      .select(COLUMNS)
      .eq('user_id', userId)
      .eq('kind', 'employer')
      .order('created_at', { ascending: false })
      .limit(100);
  }, [userId]);

  useEffect(() => {
    let active = true;

    fetchRuns()
      .then(({ data, error }) => {
        if (!active) return;

        if (error) {
          setError('Application history could not be loaded.');
          return;
        }

        setRuns(data as HistoryRun[]);
      })
      .catch(() => {
        if (active) {
          setError('Application history could not be loaded.');
        }
      });

    return () => {
      active = false;
    };
  }, [fetchRuns]);

  async function refresh() {
    setRefreshing(true);
    setError('');

    try {
      const { data, error } = await fetchRuns();

      if (error) throw error;

      setRuns(data as HistoryRun[]);
    } catch {
      setError('Unable to refresh application history. Please try again.');
    } finally {
      setRefreshing(false);
    }
  }

  const records = runs ?? [];

  const count = (category: Category) =>
    records.filter((run) => categoryOf(run) === category).length;

  const visible = records.filter(
    (run) => filter === 'all' || categoryOf(run) === filter
  );

  const stats = [
    { label: 'Application attempts', value: records.length },
    { label: 'Verified submissions', value: count('verified') },
    { label: 'Action needed', value: count('attention') },
    { label: 'Unverified', value: count('unverified') },
  ];

  const filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'verified', label: 'Verified' },
    { value: 'unverified', label: 'Unverified' },
    { value: 'attention', label: 'Action needed' },
    { value: 'progress', label: 'In progress' },
    { value: 'failed', label: 'Failed' },
    { value: 'cancelled', label: 'Cancelled' },
  ];

  return (
    <div className="space-y-5">
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          Most recent 100 employer application attempts.
          Practice applications are excluded.
        </p>

        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 disabled:opacity-50"
        >
          <RefreshCw
            className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {refreshing ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {runs === null ? (
        !error && (
          <p role="status" className="py-8 text-center text-sm text-slate-500">
            Loading application history...
          </p>
        )
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {stats.map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <p className="text-xs text-slate-500">{stat.label}</p>

                <p className="mt-2 text-2xl font-semibold text-navy-900">
                  {stat.value}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {filters.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={filter === item.value}
                onClick={() => setFilter(item.value)}
                className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                  filter === item.value
                    ? 'border-brand-200 bg-brand-50 text-brand-700'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <ClipboardList
                className="mx-auto size-8 text-slate-400"
                aria-hidden="true"
              />

              <h3 className="mt-3 text-sm font-semibold text-navy-900">
                {records.length === 0
                  ? 'No employer applications yet'
                  : 'No matching applications'}
              </h3>

              <p className="mt-2 text-xs text-slate-500">
                {records.length === 0
                  ? 'Your real application attempts will appear here.'
                  : 'Choose another filter to see more applications.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visible.map((run) => (
                <HistoryCard key={run.id} run={run} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function ApplicationHistory() {
  const { userId } = useSession();

  if (!userId) {
    return (
      <p className="py-8 text-center text-sm text-slate-500">
        Sign in to view your application history.
      </p>
    );
  }

  return <HistoryContent key={userId} userId={userId} />;
}
