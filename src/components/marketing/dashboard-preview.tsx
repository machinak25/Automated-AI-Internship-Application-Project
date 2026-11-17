import {
  Award,
  ClipboardList,
  Compass,
  FileText,
  FlaskConical,
  LayoutDashboard,
  UserRound,
} from "lucide-react";
import { LogoMark } from "@/components/ui/logo";
import { cn } from "@/lib/utils";

const NAV = [
  { label: "Overview", icon: LayoutDashboard, active: true },
  { label: "Explore", icon: Compass },
  { label: "Research", icon: FlaskConical },
  { label: "Fellowships", icon: Award },
  { label: "Applications", icon: ClipboardList },
  { label: "Resume", icon: FileText },
  { label: "Profile", icon: UserRound },
];

const CATEGORIES = [
  { label: "Internships", icon: Compass },
  { label: "Research", icon: FlaskConical },
  { label: "Fellowships", icon: Award },
];

const ROWS = [
  { tag: "Internship", width: "w-40", status: "Saved" },
  { tag: "Research", width: "w-52", status: "In progress" },
  { tag: "Fellowship", width: "w-44", status: "Saved" },
];

function Line({ className }: { className?: string }) {
  return <div className={cn("h-2 rounded-full bg-slate-200/80", className)} />;
}

/**
 * Static, illustrative rendering of the dashboard layout for the homepage.
 * Listings are drawn as placeholder lines so no real opportunities are implied.
 */
export function DashboardPreview() {
  return (
    <figure className="mx-auto max-w-5xl">
      <div
        aria-hidden="true"
        className="overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_24px_60px_-28px_rgb(36_59_43/0.20)]"
      >
        {/* Window bar */}
        <div className="flex h-9 items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-3.5">
          <span className="size-2.5 rounded-full bg-slate-200" />
          <span className="size-2.5 rounded-full bg-slate-200" />
          <span className="size-2.5 rounded-full bg-slate-200" />
          <div className="mx-auto flex h-5 w-56 items-center justify-center rounded-md border border-slate-200 bg-white text-[10px] text-slate-400">
            aplyvio / dashboard
          </div>
        </div>

        <div className="flex text-left">
          {/* Sidebar */}
          <div className="hidden w-44 shrink-0 border-r border-slate-200 p-3 sm:block">
            <div className="flex items-center gap-2 px-1.5 pb-3 text-[12px] font-semibold text-navy-900">
              <LogoMark className="size-5" />
              Aplyvio
            </div>
            <ul className="space-y-0.5">
              {NAV.map((item) => (
                <li
                  key={item.label}
                  className={cn(
                    "flex h-7 items-center gap-2 rounded-md px-2 text-[11.5px] font-medium",
                    item.active ? "bg-brand-50 text-brand-700" : "text-slate-500"
                  )}
                >
                  <item.icon
                    className={cn(
                      "size-3.5",
                      item.active ? "text-brand-600" : "text-slate-400"
                    )}
                  />
                  {item.label}
                </li>
              ))}
            </ul>
          </div>

          {/* Main */}
          <div className="min-w-0 flex-1 bg-canvas p-4 sm:p-6">
            <p className="text-lg font-extrabold tracking-tight text-navy-900">
              Welcome back
            </p>
            <p className="mt-0.5 text-[11.5px] text-slate-500">
              Your profile, opportunities, and applications in one place.
            </p>

            <div className="mt-4 grid gap-3 md:grid-cols-5">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 md:col-span-3">
                <div className="flex items-center justify-between">
                  <p className="text-[12px] font-semibold text-navy-900">
                    Profile completion
                  </p>
                  <p className="text-[13px] font-semibold tabular-nums text-navy-900">75%</p>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full w-3/4 rounded-full bg-brand-600" />
                </div>
                <div className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-2 text-[11px] text-slate-600">
                  {["Full name", "University", "Major", "Graduation year"].map(
                    (field, index) => (
                      <div key={field} className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "size-3 rounded-full border",
                            index < 3
                              ? "border-emerald-500 bg-emerald-500"
                              : "border-slate-300 bg-white"
                          )}
                        />
                        {field}
                      </div>
                    )
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 md:col-span-2 md:grid-cols-1">
                {CATEGORIES.map((category) => (
                  <div
                    key={category.label}
                    className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-3 py-2.5"
                  >
                    <span className="hidden size-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500 min-[420px]:flex">
                      <category.icon className="size-3" />
                    </span>
                    <span className="truncate text-[11.5px] font-medium text-navy-900">
                      {category.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-3 rounded-2xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                <p className="text-[12px] font-semibold text-navy-900">Applications</p>
                <Line className="w-10" />
              </div>
              <ul className="divide-y divide-slate-100">
                {ROWS.map((row) => (
                  <li key={row.tag + row.width} className="flex items-center gap-3 px-4 py-3">
                    <span className="size-6 shrink-0 rounded-md bg-slate-100" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Line className={cn("max-w-full bg-slate-300/80", row.width)} />
                      <Line className="w-24" />
                    </div>
                    <span className="hidden rounded-full border border-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-500 sm:inline">
                      {row.tag}
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-medium",
                        row.status === "In progress"
                          ? "bg-brand-50 text-brand-700"
                          : "bg-slate-100 text-slate-600"
                      )}
                    >
                      {row.status}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-[12px] text-slate-400">
        Illustrative preview of the Aplyvio dashboard.
      </figcaption>
    </figure>
  );
}
