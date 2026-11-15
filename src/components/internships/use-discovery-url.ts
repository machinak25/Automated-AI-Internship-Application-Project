"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  discoveryHref,
  parseDiscoveryState,
  type DiscoveryState,
} from "@/lib/internship-view";

type Change = Partial<DiscoveryState>;

/**
 * The discovery page's state lives in the address bar, so every view is a
 * shareable link and the browser's back/forward buttons work.
 *
 * Updates use the History API directly (which Next.js keeps in sync with
 * `useSearchParams`), so changing a filter never reloads or refetches the page
 * shell. `push` adds a history entry; `replace` rewrites the current one.
 */
export function useDiscoveryUrl() {
  const params = useSearchParams();
  const query = params.toString();
  const state = useMemo(() => parseDiscoveryState(new URLSearchParams(query)), [query]);

  /** The link for the current view with some values changed. */
  const hrefFor = useCallback((change: Change) => discoveryHref({ ...state, ...change }), [state]);

  const navigate = useCallback((change: Change, mode: "push" | "replace") => {
    // Read the live URL so quick successive updates never overwrite each other.
    const current = parseDiscoveryState(new URLSearchParams(window.location.search));
    const href = discoveryHref({ ...current, ...change });
    if (href === `${window.location.pathname}${window.location.search}`) return;
    if (mode === "push") window.history.pushState(null, "", href);
    else window.history.replaceState(null, "", href);
  }, []);

  const push = useCallback((change: Change) => navigate(change, "push"), [navigate]);
  const replace = useCallback((change: Change) => navigate(change, "replace"), [navigate]);

  return { state, hrefFor, push, replace };
}

/**
 * A text box that mirrors a URL value. Typing updates the URL after a short
 * pause; a URL change made elsewhere (back/forward, "Clear filters", a nav
 * link) updates the text box.
 */
export function useUrlText(urlValue: string, commit: (value: string) => void) {
  const [draft, setDraft] = useState(urlValue);
  const [seen, setSeen] = useState(urlValue);
  const [written, setWritten] = useState(urlValue);

  if (urlValue !== seen) {
    setSeen(urlValue);
    // Our own write arriving back must not clobber what was typed since.
    if (urlValue !== written) {
      setDraft(urlValue);
      setWritten(urlValue);
    }
  }

  useEffect(() => {
    if (draft === written) return;
    const timer = setTimeout(() => {
      setWritten(draft);
      commit(draft);
    }, 300);
    return () => clearTimeout(timer);
  }, [draft, written, commit]);

  return [draft, setDraft] as const;
}

/** Plain left-clicks are handled in-page; modified clicks keep normal link behaviour. */
export function isPlainClick(event: React.MouseEvent) {
  return !(
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}
