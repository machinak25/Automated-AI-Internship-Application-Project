"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from "react";
import { Bookmark, BriefcaseBusiness, LoaderCircle } from "lucide-react";
import { AppSidebar, ShellFrame } from "@/components/app/app-sidebar";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { isSchemaError, type DbError } from "@/lib/db-errors";
import {
  INTERNSHIPS_PATH,
  INTERNSHIP_ID,
  SAVED_INTERNSHIPS_HREF,
  hasActiveFilters,
  type DiscoveryState,
} from "@/lib/internship-view";
import {
  INTERNSHIP_COLUMNS,
  INTERNSHIP_PAGE_SIZE,
  queryInternships,
  fetchAllFilteredInternships,
  type Internship,
  type InternshipFilters,
} from "@/lib/internships";
import { rankInternships } from "@/lib/internship-ranking";
import { displayName, fetchProfile } from "@/lib/profile";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import {
  useApplyAccess,
  startBatchApply,
  ApplyApiError,
  type BatchApplyResult,
} from "@/lib/one-click-apply";
import { DiscoveryRail, type Shortlist, type ShortlistItem } from "./discovery-rail";
import { FilterToolbar } from "./filter-toolbar";
import { useInternshipMatching } from "./use-internship-matching";
import { InternshipCard, InternshipCardSkeleton } from "./internship-card";
import { InternshipDetails } from "./internship-details";
import type { SaveState } from "./listing-parts";
import { isPlainClick, useDiscoveryUrl, useUrlText } from "./use-discovery-url";

const CLEARED: Partial<DiscoveryState> = {
  search: "",
  location: "",
  workMode: "",
  opportunityType: "",
  category: "",
  sort: "newest",
  savedOnly: false,
  page: 0,
};

/** The details panel sits beside the feed from this width up; below it, it covers the page. */
const SPLIT_VIEW = "(min-width: 1024px)";

function subscribeToSplitView(onChange: () => void) {
  const media = window.matchMedia(SPLIT_VIEW);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function errorMessage(error: DbError) {
  return isSchemaError(error)
    ? "Internship discovery is being set up. Please check back soon."
    : "We couldn’t load internships. Please check your connection and try again.";
}

type Auth = { loading: boolean; userId: string | null; email: string };
type Results = { key: string; jobs: Internship[]; count: number; error: string | null };
type Detail = { key: string; job: Internship | null; error: string | null };
type Bookmarks = { key: string; ids: string[]; error: string | null };

export function InternshipDiscovery() {
  const { state, hrefFor, push, replace } = useDiscoveryUrl();
  const selectedId = state.job;
  const validSelection = INTERNSHIP_ID.test(selectedId);

  // ---- Session -------------------------------------------------------------
  // The page is public, so it tracks the session itself instead of using the
  // signed-in SessionProvider (which redirects visitors to /login).
  const [auth, setAuth] = useState<Auth>({ loading: true, userId: null, email: "" });
  const authUser = useRef<string | null>(null);
  const userId = auth.userId;
  const applyAccess = useApplyAccess();
  const batchAllowed = Boolean(
    userId &&
    applyAccess?.allowed &&
    applyAccess.ready &&
    applyAccess.standing?.batch_apply_enabled
  );

  const [batchJobs, setBatchJobs] = useState<Internship[]>([]);
  const [batchReview, setBatchReview] = useState(false);
  const [batchResume, setBatchResume] = useState("");
  const [batchConfirmed, setBatchConfirmed] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchError, setBatchError] = useState("");
  const [batchResults, setBatchResults] = useState<BatchApplyResult[]>([]);
  const batchLock = useRef(false);
  const batchGeneration = useRef(0);

  async function executeBatch() {
    if (!batchAllowed || !batchConfirmed || batchLock.current ||
        !batchJobs.length || !batchResume) return;

    batchLock.current = true;
    const generation = batchGeneration.current;
    setBatchBusy(true);
    setBatchConfirmed(false);
    setBatchError("");
    setBatchResults([]);

    try {
      const response = await startBatchApply(
        batchJobs.map(job => job.id),
        batchResume
      );

      if (generation !== batchGeneration.current) return;

      setBatchResults(response.results);
      const started = new Set(
        response.results.filter(item => item.ok)
          .map(item => item.internshipId)
      );
      setBatchJobs(current =>
        current.filter(job => !started.has(job.id))
      );
    } catch {
      if (generation === batchGeneration.current)
        setBatchError("Batch status could not be confirmed. Check In Progress before retrying.");
    } finally {
      batchLock.current = false;
      setBatchBusy(false);
    }
  }


  useEffect(() => {
    batchGeneration.current += 1;
    setBatchJobs([]);
    setBatchReview(false);
    setBatchConfirmed(false);
    setBatchResume("");
    setBatchResults([]);
    setBatchError("");
  }, [userId, batchAllowed]);

  useEffect(() => {
    setBatchConfirmed(false);
  }, [batchJobs, batchResume]);

  function toggleBatch(job: Internship) {
    if (!batchAllowed || batchLock.current) return;
    setBatchJobs(current => {
      if (current.some(item => item.id === job.id))
        return current.filter(item => item.id !== job.id);
      if (current.length >= 10) return current;
      return [...current, job];
    });
  }
  const matching = useInternshipMatching(userId);
  const { getMatch, ready: matchingReady, error: matchingError, refresh: refreshMatching } = matching;
  const [profileName, setProfileName] = useState<{ userId: string; name: string } | null>(null);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      authUser.current = session?.user.id ?? null;
      setAuth({ loading: false, userId: authUser.current, email: session?.user.email ?? "" });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    fetchProfile(userId)
      .then(({ profile }) => {
        if (active) setProfileName({ userId, name: displayName(profile, "") });
      })
      .catch(() => {
        /* The sidebar falls back to the account email. */
      });
    return () => {
      active = false;
    };
  }, [userId]);

  // ---- Filters -------------------------------------------------------------
  const commitSearch = useCallback((search: string) => replace({ search, page: 0 }), [replace]);
  const commitLocation = useCallback(
    (location: string) => replace({ location, page: 0 }),
    [replace]
  );
  const [searchText, setSearchText] = useUrlText(state.search, commitSearch);
  const [locationText, setLocationText] = useUrlText(state.location, commitLocation);

  const savedOnly = state.savedOnly && Boolean(userId);
  /** "Saved only" needs an account: wait for the session, then ask the visitor to sign in. */
  const bestMatch = state.sort === "best_match";
  const needsAccount = (state.savedOnly || bestMatch) && !userId;
  const waitingForMatching =
    bestMatch && Boolean(userId) && !matchingReady && !matchingError;
  const resultsKey = JSON.stringify({
    search: state.search,
    location: state.location,
    workMode: state.workMode,
    opportunityType: state.opportunityType,
    category: state.category,
    sort: state.sort,
    page: state.page,
    savedOnly,
    userId: savedOnly || bestMatch ? userId : null,
  });

  // ---- Listings ------------------------------------------------------------
  const [results, setResults] = useState<Results>({ key: "", jobs: [], count: 0, error: null });
  const [detail, setDetail] = useState<Detail>({ key: "", job: null, error: null });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (needsAccount || waitingForMatching) return;
    const controller = new AbortController();
    const parsed = JSON.parse(resultsKey) as InternshipFilters & { userId: string | null };
    async function load() {
      try {
        if (parsed.sort === "best_match") {
          if (!matchingReady) {
            setResults({
              key: resultsKey,
              jobs: [],
              count: 0,
              error: "Personalized matching is unavailable. Please try again.",
            });
            return;
          }

          const allJobs = await fetchAllFilteredInternships(
            parsed,
            parsed.userId,
            controller.signal
          );

          if (controller.signal.aborted) return;

          const ranked = rankInternships(allJobs, getMatch);
          const start = parsed.page * INTERNSHIP_PAGE_SIZE;
          const jobs = ranked.slice(start, start + INTERNSHIP_PAGE_SIZE);

          if (jobs.length === 0 && ranked.length > 0 && parsed.page > 0) {
            replace({ page: 0 });
            return;
          }

          setResults({
            key: resultsKey,
            jobs,
            count: ranked.length,
            error: null,
          });

          return;
        }

        const { data, count, error } = await queryInternships(parsed, parsed.userId).abortSignal(
          controller.signal
        );
        if (controller.signal.aborted) return;
        const jobs = (data ?? []) as unknown as Internship[];
        // A page past the end (for example after un-saving its last listing)
        // falls back to the first page instead of showing an empty list.
        if (!error && jobs.length === 0 && (count ?? 0) > 0 && parsed.page > 0) {
          replace({ page: 0 });
          return;
        }
        setResults({
          key: resultsKey,
          jobs,
          count: count ?? 0,
          error: error ? errorMessage(error) : null,
        });
      } catch {
        if (!controller.signal.aborted) {
          setResults({
            key: resultsKey,
            jobs: [],
            count: 0,
            error: "We couldn’t load internships. Please try again.",
          });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [
    resultsKey,
    needsAccount,
    waitingForMatching,
    matchingReady,
    getMatch,
    retry,
    replace,
  ]);

  const fresh = results.key === resultsKey;
  // While new results load, the previous ones stay on screen (dimmed) so the
  // feed doesn't flash empty on every keystroke.
  const shown =
    needsAccount || waitingForMatching || (bestMatch && !fresh)
      ? null
      : fresh || (results.key && !results.error)
        ? results
        : null;
  const updating = !needsAccount && !fresh;
  const listJob = (validSelection && shown?.jobs.find((job) => job.id === selectedId)) || null;
  const needsDetailFetch = validSelection && !listJob;

  useEffect(() => {
    if (!needsDetailFetch) return;
    const controller = new AbortController();
    async function load() {
      try {
        const { data, error } = await supabase
          .from("internships")
          .select(INTERNSHIP_COLUMNS)
          .eq("id", selectedId)
          .eq("is_active", true)
          .eq("is_approved", true)
          .abortSignal(controller.signal)
          .maybeSingle();
        if (!controller.signal.aborted) {
          setDetail({
            key: selectedId,
            job: data as Internship | null,
            error: error ? errorMessage(error) : null,
          });
        }
      } catch {
        if (!controller.signal.aborted) {
          setDetail({
            key: selectedId,
            job: null,
            error: "We couldn’t load this internship. Please try again.",
          });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [needsDetailFetch, selectedId, retry]);

  const fetched = detail.key === selectedId ? detail : null;
  const detailJob = listJob ?? fetched?.job ?? null;
  const detailLoading = needsDetailFetch && !fetched;
  const detailError = !selectedId
    ? null
    : !validSelection
      ? "This internship link is invalid."
      : listJob
        ? null
        : (fetched?.error ?? null);

  // ---- Bookmarks -----------------------------------------------------------
  const [bookmarkState, setBookmarkState] = useState<Bookmarks>({ key: "", ids: [], error: null });
  const [pending, setPending] = useState<string[]>([]);
  const [saveError, setSaveError] = useState("");
  const [shortlistVersion, setShortlistVersion] = useState(0);
  const [shortlistState, setShortlistState] = useState<{
    userId: string;
    data: Shortlist;
  } | null>(null);

  const visibleIds = Array.from(
    new Set([...(shown?.jobs ?? []), ...(detailJob ? [detailJob] : [])].map((job) => job.id))
  )
    .sort()
    .join(",");
  const bookmarksKey = userId ? `${userId}:${visibleIds}` : "";
  const bookmarksLoading = Boolean(userId && bookmarkState.key !== bookmarksKey);
  const savedIds = bookmarkState.key === bookmarksKey ? bookmarkState.ids : [];
  const bookmarkError = userId && bookmarkState.key === bookmarksKey ? bookmarkState.error : null;

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const ids = visibleIds ? visibleIds.split(",") : [];
    const failed = "We couldn’t load your saved internships. Please try again.";
    async function load() {
      try {
        const response = ids.length
          ? await supabase
              .from("saved_internships")
              .select("internship_id")
              .eq("user_id", userId!)
              .in("internship_id", ids)
              .abortSignal(controller.signal)
          : { data: [], error: null };
        if (!controller.signal.aborted) {
          setBookmarkState({
            key: bookmarksKey,
            ids: (response.data ?? []).map((row) => row.internship_id),
            error: response.error ? failed : null,
          });
        }
      } catch {
        if (!controller.signal.aborted) setBookmarkState({ key: bookmarksKey, ids: [], error: failed });
      }
    }
    void load();
    return () => controller.abort();
  }, [bookmarksKey, visibleIds, userId, retry]);

  // The visitor's most recent saves, for the right-hand column.
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    async function load() {
      try {
        const { data, count, error } = await supabase
          .from("saved_internships")
          .select("internship_id,created_at,internships!inner(id,title,company)", { count: "exact" })
          .eq("user_id", userId!)
          .order("created_at", { ascending: false })
          .limit(4)
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) {
          setShortlistState({ userId: userId!, data: { status: "error" } });
          return;
        }
        const rows = (data ?? []) as unknown as Array<{
          internships: ShortlistItem | ShortlistItem[] | null;
        }>;
        const items = rows.flatMap((row) => row.internships ?? []);
        setShortlistState({
          userId: userId!,
          data: { status: "ready", count: count ?? items.length, items },
        });
      } catch {
        if (!controller.signal.aborted) {
          setShortlistState({ userId: userId!, data: { status: "error" } });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [userId, shortlistVersion, retry]);

  const shortlist: Shortlist =
    userId && shortlistState?.userId === userId ? shortlistState.data : { status: "loading" };

  async function toggleSaved(job: Internship) {
    if (!userId || pending.includes(job.id) || bookmarksLoading || bookmarkError) return;
    const account = userId;
    const wasSaved = savedIds.includes(job.id);
    setPending((current) => [...current, job.id]);
    setSaveError("");
    try {
      const { error } = wasSaved
        ? await supabase
            .from("saved_internships")
            .delete()
            .eq("user_id", account)
            .eq("internship_id", job.id)
        : await supabase.from("saved_internships").insert({ user_id: account, internship_id: job.id });
      if (error && error.code !== "23505") throw error;
      if (authUser.current !== account) return;
      setBookmarkState((current) =>
        current.key === bookmarksKey
          ? {
              ...current,
              ids: wasSaved
                ? current.ids.filter((id) => id !== job.id)
                : [...new Set([...current.ids, job.id])],
            }
          : current
      );
      setShortlistVersion((current) => current + 1);
      // Removing a bookmark while viewing only saved listings refreshes the list.
      if (savedOnly && wasSaved) setRetry((current) => current + 1);
    } catch {
      if (authUser.current === account) {
        setSaveError(
          "We couldn’t update your saved internships. The listing may no longer be available. Please try again."
        );
      }
    } finally {
      setPending((current) => current.filter((id) => id !== job.id));
    }
  }

  function saveStateFor(job: Internship): SaveState {
    return {
      signedIn: Boolean(userId),
      saved: savedIds.includes(job.id),
      busy: pending.includes(job.id),
      unavailable: bookmarksLoading || Boolean(bookmarkError),
    };
  }

  // ---- Details panel -------------------------------------------------------
  const splitView = useSyncExternalStore(
    subscribeToSplitView,
    () => window.matchMedia(SPLIT_VIEW).matches,
    () => false
  );
  const overlay = Boolean(selectedId) && !splitView;
  const panelRef = useRef<HTMLElement>(null);
  const feedRef = useRef<HTMLElement>(null);
  /** True when this page added the history entry for the open listing. */
  const openedHere = useRef(false);
  const previousSelection = useRef(selectedId);

  function openJob(event: MouseEvent<HTMLAnchorElement>, id: string) {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    if (id === selectedId) return;
    if (selectedId) {
      // Switching between listings keeps a single history entry, so Back
      // returns to the feed rather than replaying every listing viewed.
      replace({ job: id });
    } else {
      push({ job: id });
      openedHere.current = true;
    }
  }

  const closeJob = useCallback(() => {
    if (openedHere.current) {
      openedHere.current = false;
      window.history.back();
    } else {
      replace({ job: "" });
    }
  }, [replace]);

  useEffect(() => {
    function onPopState() {
      if (!new URLSearchParams(window.location.search).get("job")) openedHere.current = false;
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Escape closes the panel.
  useEffect(() => {
    if (!selectedId) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, select, textarea")) return;
      closeJob();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selectedId, closeJob]);

  // Move focus into the panel when a listing opens, and back to its card when it closes.
  useEffect(() => {
    const previous = previousSelection.current;
    previousSelection.current = selectedId;
    if (previous === selectedId) return;
    if (selectedId) {
      panelRef.current?.focus({ preventScroll: true });
      document
        .querySelector(`[data-job-card="${CSS.escape(selectedId)}"]`)
        ?.scrollIntoView({ block: "nearest" });
    } else if (previous) {
      document
        .querySelector<HTMLElement>(`[data-job-link="${CSS.escape(previous)}"]`)
        ?.focus({ preventScroll: true });
    }
  }, [selectedId]);

  // The page behind a full-screen panel shouldn't scroll.
  useEffect(() => {
    if (!overlay) return;
    document.body.classList.add("overflow-hidden");
    return () => document.body.classList.remove("overflow-hidden");
  }, [overlay]);

  // ---- Actions -------------------------------------------------------------
  function changeFilters(change: Partial<DiscoveryState>) {
    replace({ ...change, page: 0 });
  }

  function clearFilters() {
    replace(CLEARED);
  }

  function goToPage(page: number) {
    push({ page });
    feedRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }

  function showSaved(event: MouseEvent<HTMLAnchorElement>) {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    push({ ...CLEARED, savedOnly: true });
  }

  async function signOut() {
    await supabase.auth.signOut();
  }

  const filtered = hasActiveFilters(state);
  const count = shown?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(count / INTERNSHIP_PAGE_SIZE));
  const noun = `${savedOnly ? "saved " : ""}${count === 1 ? "opportunity" : "opportunities"}`;
  const account = auth.loading
    ? "loading"
    : userId
      ? {
          name: (profileName?.userId === userId && profileName.name) || auth.email,
          email: auth.email,
          signOut,
        }
      : null;

  return (
    <ShellFrame
      logoHref={userId ? "/dashboard" : "/"}
      navigationInert={overlay}
      sidebar={(close) => (
        <AppSidebar
          activeHref={state.savedOnly ? SAVED_INTERNSHIPS_HREF : INTERNSHIPS_PATH}
          account={account}
          onNavigate={close}
        />
      )}
    >
      <div className="flex min-h-[calc(100dvh-3.5rem)] flex-col bg-canvas lg:h-[calc(100dvh-3.5rem)] lg:min-h-0 lg:overflow-hidden">
        <FilterToolbar
          inert={overlay}
          state={state}
          searchText={searchText}
          locationText={locationText}
          filtered={filtered}
          onSearchText={setSearchText}
          onLocationText={setLocationText}
          onChange={changeFilters}
          onClear={clearFilters}
        />

        <div
          className={cn(
            "mx-auto w-full max-w-[1600px] flex-1 lg:grid lg:min-h-0 lg:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(20rem,0.9fr)_minmax(0,1.25fr)]"
          )}
        >
          <section
            ref={feedRef}
            inert={overlay}
            aria-label="Internship results"
            className={cn(
              "discovery-scrollbar relative min-w-0 px-4 py-4 lg:overflow-y-auto"
            )}
          >
            <div className="@container">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div role="status" aria-live="polite">
                  {needsAccount ? (
                    <p className="text-sm font-semibold text-navy-900">
                      {bestMatch ? "Personalized matches" : "Saved internships"}
                    </p>
                  ) : !shown ? (
                    <p className="text-sm font-semibold text-navy-900">
                      Finding internships…
                    </p>
                  ) : shown.error ? (
                    <p className="text-sm font-semibold text-navy-900">
                      Listings unavailable
                    </p>
                  ) : (
                    <p className="flex items-center gap-2 text-[13px] font-semibold text-navy-900">
                      <span>
                        <span className="tabular-nums">{count}</span> {noun}
                      </span>
                      {updating && (
                        <LoaderCircle
                          className="size-4 animate-spin text-slate-400"
                          aria-label="Updating results"
                        />
                      )}
                    </p>
                  )}
                  <p className="mt-1 text-[11px] text-slate-500">
                    {state.sort === "deadline"
                      ? "Sorted by application deadline"
                      : bestMatch
                        ? "Best personalized matches first"
                        : "Newest first"}{" "}
                    · Posted by employers · You apply on their site
                  </p>
                </div>
                {shown && !shown.error && totalPages > 1 && (
                  <p className="text-[13px] tabular-nums text-slate-500 @max-xl:hidden">
                    Page {state.page + 1} of {totalPages}
                  </p>
                )}
              </div>

              {batchAllowed && (batchJobs.length > 0 || batchResults.length > 0) && (
                <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-navy-900">
                        {batchJobs.length} of 10 internships selected
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Review your selections before applying.
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="ghost" size="sm" disabled={batchBusy} onClick={() => {
                        setBatchResults([]);
                        setBatchError("");
                        setBatchJobs([]);
                        setBatchReview(false);
                      }}>
                        Clear
                      </Button>
                      <Button size="sm" onClick={() => setBatchReview(v => !v)}>
                        {batchReview ? "Close review" : "Review batch"}
                      </Button>
                    </div>
                  </div>

                  {batchReview && (
                    <div className="mt-4 space-y-3 border-t border-slate-200 pt-4">
                      <p className="text-sm font-semibold text-navy-900">
                        Review selected internships
                      </p>

                      {batchJobs.map(job => (
                        <div key={job.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium">{job.title}</p>
                            <p className="text-xs text-slate-500">{job.company}</p>
                          </div>
                          <Button variant="ghost" size="sm" onClick={() => toggleBatch(job)}>
                            Remove
                          </Button>
                        </div>
                      ))}

                      <p className="text-xs text-slate-500">
                        Aplyvio checks each application individually.
                        Applications requiring additional information may pause for your review.
                      </p>

                      {batchJobs.length > 0 && (
                        <div className="space-y-3 border-t border-slate-200 pt-3">
                          <label className="block text-sm font-medium">
                            Résumé for this batch
                            <select
                              value={batchResume}
                              disabled={batchBusy}
                              onChange={e => setBatchResume(e.target.value)}
                              className="mt-2 w-full rounded-lg border border-slate-200 bg-white p-2 text-sm"
                            >
                              <option value="">Select a résumé</option>
                              {applyAccess?.allowed && applyAccess.resumes.map(resume => (
                                <option key={resume.id} value={resume.id}>
                                  {resume.name}{resume.isDefault ? " (Default)" : ""}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="flex items-start gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={batchConfirmed}
                              disabled={batchBusy}
                              onChange={e => setBatchConfirmed(e.target.checked)}
                              className="mt-1"
                            />
                            I authorize Aplyvio to complete and submit applications
                            to these selected internships using my chosen résumé
                            and approved application information.
                          </label>

                          <Button
                            disabled={batchBusy || !batchConfirmed || !batchResume}
                            onClick={executeBatch}
                          >
                            {batchBusy
                              ? "Starting applications..."
                              : `Apply to ${batchJobs.length} selected internships`}
                          </Button>
                        </div>
                      )}

                      {batchError && (
                        <Notice tone="error">{batchError}</Notice>
                      )}

                      {batchResults.length > 0 && (
                        <div className="space-y-2 border-t border-slate-200 pt-3">
                          <p className="text-sm font-semibold">Batch results</p>
                          <p className="text-sm text-slate-600">
                            {batchResults.filter(item => item.ok).length} started ·{" "}
                            {batchResults.filter(item => !item.ok).length} not started
                          </p>

                          {batchResults.map(item => (
                            <div key={item.internshipId} className="rounded-lg border p-3 text-sm">
                              {item.ok ? (
                                <>
                                  <p className="font-medium">{item.run.title}</p>
                                  <p className="text-xs text-slate-500">{item.run.company}</p>
                                  <p className="text-green-700">Application started</p>
                                </>
                              ) : (
                                <>
                                  <p className="font-medium">
                                    {batchJobs.find(job => job.id === item.internshipId)?.title ?? "Internship"}
                                  </p>
                                  <p className="text-red-600">
                                    {new ApplyApiError(item.error).message}
                                  </p>
                                </>
                              )}
                            </div>
                          ))}

                          <p className="text-xs text-slate-500">
                            Started applications are not necessarily submitted.
                            Check In Progress for their latest status.
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {(saveError || bookmarkError) && (
                <div className="mb-4">
                  <Notice tone="error">{saveError || bookmarkError}</Notice>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-2"
                    onClick={() => {
                      setSaveError("");
                      setRetry((current) => current + 1);
                    }}
                  >
                    Retry saved internships
                  </Button>
                </div>
              )}

              {needsAccount ? (
                auth.loading ? (
                  <FeedSkeleton />
                ) : (
                  <EmptyState
                    icon={<Bookmark aria-hidden="true" />}
                    title={bestMatch ? "Sign in to see your best matches" : "Sign in to see your saved internships"}
                    description={bestMatch
                      ? "Personalized ranking uses your profile and application preferences."
                      : "Your shortlist is kept with your account. Log in, or keep browsing every published internship."}
                    action={
                      <div className="flex flex-wrap justify-center gap-2">
                        <ButtonLink href="/login" size="sm">
                          Log in
                        </ButtonLink>
                        <Button variant="secondary" size="sm" onClick={clearFilters}>
                          Browse all internships
                        </Button>
                      </div>
                    }
                  />
                )
              ) : !shown ? (
                <FeedSkeleton />
              ) : shown.error ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6">
                  <Notice tone="error">{shown.error}</Notice>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-4"
                    onClick={() => {
                      if (bestMatch && matchingError) refreshMatching();
                      setRetry((current) => current + 1);
                    }}
                  >
                    Try again
                  </Button>
                </div>
              ) : shown.jobs.length === 0 ? (
                <EmptyState
                  icon={<BriefcaseBusiness aria-hidden="true" />}
                  title={
                    savedOnly
                      ? "Your shortlist starts here"
                      : filtered
                        ? "No internships match these filters"
                        : "New opportunities are on the way"
                  }
                  description={
                    savedOnly
                      ? "Save an internship to keep it here. Closed or unavailable listings are hidden."
                      : filtered
                        ? "Try a broader search or clear your filters."
                        : "There are no approved active listings yet. Check back as employer boards are added."
                  }
                  action={
                    filtered ? (
                      <Button variant="secondary" size="sm" onClick={clearFilters}>
                        {savedOnly ? "Browse all internships" : "Clear filters"}
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <>
                  <ul
                    aria-busy={updating || undefined}
                    className={cn(
                      "space-y-3 transition-opacity duration-150",
                      updating && "opacity-60"
                    )}
                  >
                    {shown.jobs.map((job) => (
                      <li key={job.id}>
                        <InternshipCard
                          batchSelected={batchJobs.some(item => item.id === job.id)}
                          batchDisabled={batchJobs.length >= 10 && !batchJobs.some(item => item.id === job.id)}
                          onToggleBatch={batchAllowed ? () => toggleBatch(job) : undefined}
                          match={matching.getMatch(job)}
                          job={job}
                          href={hrefFor({ job: job.id })}
                          selected={job.id === selectedId}
                          save={saveStateFor(job)}
                          onToggleSave={() => void toggleSaved(job)}
                          onOpen={(event) => openJob(event, job.id)}
                        />
                      </li>
                    ))}
                  </ul>
                  {totalPages > 1 && (
                    <nav
                      aria-label="Internship result pages"
                      className="mt-6 flex items-center justify-between gap-3"
                    >
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={state.page === 0}
                        onClick={() => goToPage(state.page - 1)}
                      >
                        Previous
                      </Button>
                      <span className="text-[13px] tabular-nums text-slate-500">
                        Page {state.page + 1} of {totalPages}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={state.page + 1 >= totalPages}
                        onClick={() => goToPage(state.page + 1)}
                      >
                        Next
                      </Button>
                    </nav>
                  )}
                </>
              )}
            </div>
          </section>

          {selectedId ? (
            <InternshipDetails
              match={detailJob ? matching.getMatch(detailJob) : null}
              key={selectedId}
              job={detailJob}
              loading={detailLoading}
              error={detailError}
              save={detailJob ? saveStateFor(detailJob) : null}
              onToggleSave={() => {
                if (detailJob) void toggleSaved(detailJob);
              }}
              overlay={overlay}
              closeHref={hrefFor({ job: "" })}
              panelRef={panelRef}
              onClose={closeJob}
              onRetry={() => setRetry((current) => current + 1)}
            />
          ) : (
            <DiscoveryRail
              className="discovery-scrollbar relative hidden min-h-0 border-l border-slate-200 bg-white lg:flex lg:flex-col lg:overflow-y-auto"
              signedIn={auth.loading ? null : Boolean(userId)}
              shortlist={shortlist}
              hrefForJob={(id) => hrefFor({ job: id })}
              savedHref={SAVED_INTERNSHIPS_HREF}
              onOpenJob={openJob}
              onShowSaved={showSaved}
            />
          )}
        </div>
      </div>
    </ShellFrame>
  );
}

function FeedSkeleton() {
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">Loading internships…</span>
      {[0, 1, 2, 3].map((index) => (
        <InternshipCardSkeleton key={index} />
      ))}
    </div>
  );
}
