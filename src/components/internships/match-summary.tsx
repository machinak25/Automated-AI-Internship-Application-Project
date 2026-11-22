
import type { MatchResult } from "@/lib/internship-matching";

const eligibilityLabels = {
  eligible: {
    text: "Known requirements met",
    style: "bg-emerald-50 text-emerald-700",
  },
  needs_review: {
    text: "Needs review",
    style: "bg-amber-50 text-amber-700",
  },
  ineligible: {
    text: "Requirement mismatch",
    style: "bg-red-50 text-red-700",
  },
};

export function MatchSummary({
  match,
  detailed = false,
}: {
  match: MatchResult | null;
  detailed?: boolean;
}) {
  if (!match) return null;

  const eligibility = eligibilityLabels[match.eligibility];

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-medium text-slate-500">
            Personalized preference match
          </p>

          <p className="mt-1 text-lg font-semibold text-navy-900">
            {match.score === null
              ? "Not enough information"
              : `${match.score}%`}
          </p>
        </div>

        <span
          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${eligibility.style}`}
        >
          {eligibility.text}
        </span>
      </div>

      {match.score !== null && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full rounded-full bg-brand-600"
            style={{ width: `${match.score}%` }}
          />
        </div>
      )}

      <p className="mt-2 text-[11px] text-slate-500">
        Preference data coverage: {match.coverage}%
        {match.coverage < 50 && " · Limited information"}
      </p>

      {!detailed && match.concerns.length > 0 && (
        <p className="mt-2 text-[12px] text-slate-600">
          {match.concerns[0]}
        </p>
      )}

      {detailed && (
        <div className="mt-4 space-y-4 border-t border-slate-200 pt-4">
          <div>
            <h4 className="text-sm font-semibold text-navy-900">
              Mandatory requirements
            </h4>

            {match.hardChecks.length === 0 && (
              <p className="mt-2 text-xs text-slate-500">
                No mandatory requirements could be confirmed.
              </p>
            )}

            <ul className="mt-2 space-y-3">
              {match.hardChecks.map(check => (
                <li key={check.id} className="text-[12px]">
                  <span className={`font-semibold ${
                    check.status === "pass"
                      ? "text-emerald-700"
                      : check.status === "fail"
                        ? "text-red-700"
                        : "text-amber-700"
                  }`}>
                    {check.status === "pass"
                      ? "Passed"
                      : check.status === "fail"
                        ? "Mismatch"
                        : "Needs review"}
                  </span>

                  <p className="mt-0.5 text-slate-600">
                    {check.reason}
                  </p>

                  {check.evidence && (
                    <p className="mt-1 border-l-2 border-slate-300 pl-2 italic text-slate-500">
                      Employer wording: {check.evidence}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-navy-900">
              Your preferences
            </h4>

            {match.preferenceChecks.length === 0 && (
              <p className="mt-2 text-xs text-slate-500">
                No applicable preferences available.
              </p>
            )}

            <ul className="mt-2 space-y-3">
              {match.preferenceChecks.map(check => (
                <li key={check.id} className="text-[12px]">
                  <span className={`font-semibold ${
                    check.status === "match"
                      ? "text-emerald-700"
                      : check.status === "mismatch"
                        ? "text-red-700"
                        : "text-slate-500"
                  }`}>
                    {check.status === "match"
                      ? "Match"
                      : check.status === "mismatch"
                        ? "Not aligned"
                        : "Unknown"}
                  </span>

                  <p className="mt-0.5 text-slate-600">
                    {check.reason}
                  </p>

                  {check.evidence && (
                    <p className="mt-1 text-slate-500">
                      {check.evidence}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <p className="border-t border-slate-200 pt-3 text-[11px] leading-5 text-slate-500">
            Preference scores reflect alignment with your saved
            preferences, not your probability of receiving an offer.
            Matching does not guarantee eligibility or override
            mandatory requirements. Review the employer's original
            posting before applying.
          </p>
        </div>
      )}
    </div>
  );
}
