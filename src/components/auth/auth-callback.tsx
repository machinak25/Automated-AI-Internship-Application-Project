"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { describeOAuthError, oauthErrorFromUrl, profileFromGoogle, signedInWithGoogle, takeStoredNext } from "@/lib/google-auth";
import { fetchProfile, saveProfile } from "@/lib/profile";
import { supabase } from "@/lib/supabase";

// Captured as early as possible: Supabase's client may clear an OAuth error from the URL while it starts up.
// Used once, so a later visit in the same tab never shows an old error.
let initialUrl = typeof window === "undefined" ? { search: "", hash: "" } : { search: window.location.search, hash: window.location.hash };

/**
 * Static-hosting OAuth return page. Supabase's client reads the session from the URL fragment on load; this page
 * waits for it, gives a brand-new Google account its name (nothing else, never overwriting an existing profile), then
 * continues to the stored, allow-listed destination. The dashboard sends new accounts on to onboarding.
 */
export function AuthCallback() {
  const router = useRouter();
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const captured = initialUrl; initialUrl = { search: "", hash: "" };
      const urlError = oauthErrorFromUrl(captured.search, captured.hash) ?? oauthErrorFromUrl(window.location.search, window.location.hash)
        ?? await (async () => {
          // The client records the URL error it consumed during start-up.
          const { error } = await supabase.auth.initialize();
          if (!error) return null;
          const details = (error as { details?: { error?: string; code?: string } }).details;
          return describeOAuthError(details?.code ?? details?.error ?? error.name, error.message);
        })();
      if (urlError) {
        // Drop the error details from the address bar; the message below explains what happened.
        window.history.replaceState(null, "", window.location.pathname);
        if (active) setError(urlError);
        return;
      }
      const { data: { session } } = await supabase.auth.getSession();
      if (!active) return;
      if (!session) { setError("This sign-in link has expired or was already used. Please sign in again."); return; }
      const user = session.user;
      if (signedInWithGoogle(user)) {
        const { profile, error: loadError } = await fetchProfile(user.id);
        const names = profileFromGoogle(user);
        // Only a missing profile is created; an existing student's answers are never touched here.
        if (!loadError && !profile && names) await saveProfile(user.id, { ...names, onboarding_step: 0 });
      }
      if (active) router.replace(takeStoredNext());
    })().catch(() => { if (active) setError("We couldn't finish signing you in. Please try again."); });
    return () => { active = false; };
  }, [router]);

  if (error) {
    return (
      <div className="animate-fade-in">
        <h1 className="text-2xl font-semibold tracking-tight text-navy-900">Sign-in didn&apos;t finish</h1>
        <Notice tone="info" className="mt-4">{error}</Notice>
        <ButtonLink href="/login" className="mt-6 w-full">Back to log in</ButtonLink>
      </div>
    );
  }
  return (
    <p role="status" className="flex items-center justify-center gap-3 py-10 text-sm text-slate-600">
      <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />Signing you in…
    </p>
  );
}
