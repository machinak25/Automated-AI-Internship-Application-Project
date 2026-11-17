import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { autoApplyReturn } from "./auto-apply-links";

/**
 * "Continue with Google" through Supabase Auth's own Google provider (signInWithOAuth). No other auth system.
 * Shown only when the site is built with NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true, i.e. after the Google provider has been
 * configured in that Supabase project, so no visitor ever sees a button that cannot work.
 */
export const GOOGLE_AUTH_ENABLED = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true";
/**
 * True while the Google Cloud app is still in "Testing": Google then admits only listed test users and shows everyone
 * else its own "access blocked" page (they never return here). The website says so up front. Build without it
 * (build-site --google-public) once the app is published.
 */
export const GOOGLE_AUTH_LIMITED = process.env.NEXT_PUBLIC_GOOGLE_AUTH_LIMITED === "true";

/** The one exact return URL path; add `<origin>/auth/callback` for each site to Supabase's redirect allow list. */
export const AUTH_CALLBACK_PATH = "/auth/callback";
const NEXT_KEY = "aplyvio.auth.next";

/**
 * Starts Google sign-in. The destination after sign-in is kept in this tab's sessionStorage (never in the OAuth URL),
 * and only ever as a value already accepted by the internal allow list, so it cannot become an open redirect.
 */
export async function startGoogleSignIn(next: string | null) {
  // If this Supabase project has not enabled Google, say so here instead of sending the student to a raw error page.
  if (await googleProviderEnabled() === false) throw new Error(describeOAuthError(null, "provider is not enabled"));
  try { sessionStorage.setItem(NEXT_KEY, autoApplyReturn(next)); } catch { /* storage blocked: the dashboard is used */ }
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}${AUTH_CALLBACK_PATH}`, queryParams: { prompt: "select_account" } },
  });
  if (error) throw new Error(describeOAuthError(null, error.message));
}

/** true / false from Supabase's public auth settings; null when it cannot be checked (then sign-in proceeds). */
async function googleProviderEnabled(): Promise<boolean | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  try {
    const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key }, signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const settings = await response.json();
    return typeof settings?.external?.google === "boolean" ? settings.external.google : null;
  } catch { return null; }
}

/** Where to go after the callback: the stored destination if it is still allowed, otherwise the dashboard. */
export function takeStoredNext() {
  let value: string | null = null;
  try { value = sessionStorage.getItem(NEXT_KEY); sessionStorage.removeItem(NEXT_KEY); } catch { /* none */ }
  return autoApplyReturn(value);
}

export function describeOAuthError(code: string | null, description: string | null) {
  const text = `${code ?? ""} ${description ?? ""}`;
  if (/access_denied|cancel|denied/i.test(text)) return "Google sign-in was cancelled. You can try again or use your email and password.";
  if (/provider is not enabled|unsupported provider/i.test(text)) return "Google sign-in isn't available yet. Please use your email and password.";
  if (/expired|invalid.*(flow|state|grant)|already used/i.test(text)) return "This sign-in link has expired. Please try signing in again.";
  return "We couldn't sign you in with Google. Please try again, or use your email and password.";
}

/** An OAuth error returned in the callback URL (query or fragment), as a student-friendly message, or null. */
export function oauthErrorFromUrl(search: string, hash: string): string | null {
  for (const raw of [search.replace(/^\?/, ""), hash.replace(/^#/, "")]) {
    const params = new URLSearchParams(raw);
    const code = params.get("error_code") ?? params.get("error");
    if (code || params.get("error_description")) return describeOAuthError(code, params.get("error_description"));
  }
  return null;
}

export function signedInWithGoogle(user: User) {
  const providers = (user.app_metadata?.providers as string[] | undefined) ?? [];
  return providers.includes("google") || user.app_metadata?.provider === "google" || (user.identities ?? []).some(i => i.provider === "google");
}

const clean = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 120) : "");

/** Name fields from the Google identity for a brand-new profile. Nothing else is taken (no photo, no birthday). */
export function profileFromGoogle(user: User): { full_name: string; first_name: string | null; last_name: string | null } | null {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const full = clean(meta.full_name) || clean(meta.name);
  if (!full) return null;
  const given = clean(meta.given_name), family = clean(meta.family_name);
  if (given || family) return { full_name: full, first_name: given || null, last_name: family || null };
  const parts = full.split(" ");
  return { full_name: full, first_name: parts.length > 1 ? parts.slice(0, -1).join(" ") : full, last_name: parts.length > 1 ? parts.at(-1)! : null };
}
