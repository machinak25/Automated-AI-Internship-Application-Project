
"use client";

import { useCallback, useEffect, useState } from "react";

import {
  fetchApplicationPreferences,
  fetchWorkAuthorizations,
} from "@/lib/application-preferences";

import { fetchProfile } from "@/lib/profile";
import { fetchQuestionnaire } from "@/lib/questionnaire";

import type { Internship } from "@/lib/internships";
import { toMatchingJob } from "@/lib/internship-matching-adapter";
export { toMatchingJob } from "@/lib/internship-matching-adapter";
import { detectInternshipCountry } from "@/lib/internship-country";

import {
  evaluateInternship,
  type InternshipMatchingInput,
  type MatchResult,
} from "@/lib/internship-matching";

type StudentContext = Omit<
  InternshipMatchingInput,
  "job"
>;

type MatchingState = {
  userId: string;
  context: StudentContext | null;
  error: string | null;
};

export function useInternshipMatching(
  userId: string | null
) {
  const [state, setState] =
    useState<MatchingState | null>(null);

  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!userId) {
      setState(null);
      return;
    }

    let active = true;

    const currentUserId = userId;

    async function load() {
      try {
        const [
          profileResult,
          preferencesResult,
          questionnaireResult,
          authorizationResult,
        ] = await Promise.all([
          fetchProfile(currentUserId),
          fetchApplicationPreferences(currentUserId),
          fetchQuestionnaire(currentUserId),
          fetchWorkAuthorizations(currentUserId),
        ]);

        if (!active) return;

        if (
          profileResult.error ||
          preferencesResult.error ||
          questionnaireResult.error ||
          authorizationResult.error
        ) {
          setState({
            userId: currentUserId,
            context: null,
            error: "Matching information could not be loaded.",
          });

          return;
        }

        setState({
          userId: currentUserId,

          context: {
            profile: profileResult.profile,
            preferences: preferencesResult.preferences,
            questionnaire: questionnaireResult.questionnaire,
            workAuthorizations:
              authorizationResult.workAuthorizations,
          },

          error: null,
        });
      } catch {
        if (!active) return;

        setState({
          userId: currentUserId,
          context: null,
          error: "Personalized matching is temporarily unavailable.",
        });
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [userId, version]);

  const current =
    userId && state?.userId === userId
      ? state
      : null;

  const context = current?.context ?? null;

  const getMatch = useCallback(
    (internship: Internship): MatchResult | null => {
      if (!context) return null;

      const result = evaluateInternship({
        ...context,
        job: toMatchingJob(internship),
      });

      const detection = detectInternshipCountry(
        internship.location
      );

      return {
        ...result,
        hardChecks: result.hardChecks.map(check =>
          check.id === "job_country" && detection.countryCode
            ? {
                ...check,
                reason:
                  `Listing country: ${detection.countryCode} (${detection.confidence}). Employment jurisdiction needs confirmation.`,
                evidence: detection.evidence ?? undefined,
              }
            : check
        ),

        // Discovery results cannot authorize submission.
        // Backend enforcement will be implemented separately.
        canAutoApply: false,
      };
    },
    [context]
  );

  const refresh = useCallback(() => {
    setState(null);
    setVersion(value => value + 1);
  }, []);

  return {
    getMatch,
    refresh,
    ready: context !== null,
    loading: Boolean(userId && !current),
    error: current?.error ?? null,
  };
}
