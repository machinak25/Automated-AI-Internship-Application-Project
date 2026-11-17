import Link from "next/link";
import {
  ArrowRight,
  Award,
  Briefcase,
  ClipboardList,
  FileText,
  FlaskConical,
  LayoutDashboard,
  ListChecks,
  Sparkles,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { DashboardPreview } from "@/components/marketing/dashboard-preview";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { ButtonLink } from "@/components/ui/button";
import { LEGAL } from "@/lib/legal";

const OPPORTUNITIES: Array<{
  title: string;
  description: string;
  icon: LucideIcon;
  soon?: boolean;
  color: string;
}> = [
  {
    title: "Internships",
    description:
      "Summer and semester roles that line up with your major and when you graduate.",
    icon: Briefcase,
    color: "bg-slate-50",
  },
  {
    title: "Research opportunities",
    description:
      "Faculty labs, undergraduate research programs, and projects in your field.",
    icon: FlaskConical,
    color: "bg-slate-50",
    soon: true,
  },
  {
    title: "Fellowships",
    description:
      "Funded programs, scholarships, and academic awards worth applying for.",
    icon: Award,
    color: "bg-slate-50",
    soon: true,
  },
];

const STEPS = [
  {
    title: "Build your profile once",
    description:
      "Add your university, major, experience, and preferences. Come back and update it whenever you need to.",
  },
  {
    title: "Find your next possibility",
    description:
      "Browse published internships, filter by what matters to you, and save the ones that catch your eye.",
  },
  {
    title: "Take the next step",
    description:
      "Open the employer's application when you're ready. Your profile, resume, and shortlist stay together in Aplyvio.",
  },
];

const FEATURES: Array<{
  title: string;
  description: string;
  icon: LucideIcon;
  soon?: boolean;
}> = [
  {
    title: "One student profile",
    description:
      "Education, links, and preferences live in a single profile that powers everything else.",
    icon: UserRound,
  },
  {
    title: "Resume on file",
    description:
      "Upload your resume once, keep it private, and reuse it across applications.",
    icon: FileText,
  },
  {
    title: "Answer the common questions once",
    description:
      "Work authorization, start date, availability — saved once and reused, never guessed.",
    icon: ListChecks,
  },
  {
    title: "A focused dashboard",
    description:
      "Internships, research, and fellowships each get their own space, with a clear view of what's next.",
    icon: LayoutDashboard,
  },
  {
    title: "AI-assisted matching",
    description:
      "Opportunities ranked by how well they fit your background, not by who paid to be listed.",
    icon: Sparkles,
    soon: true,
  },
  {
    title: "Application tracking",
    description:
      "Saved, in progress, submitted — every application and deadline in one list.",
    icon: ClipboardList,
    soon: true,
  },
];

function SectionHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="max-w-2xl">
      <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand-700">{eyebrow}</p>
      <h2 className="mt-3 text-balance text-3xl font-extrabold tracking-[-0.04em] text-navy-900 sm:text-4xl">
        {title}
      </h2>
      <p className="mt-3 text-[15px] leading-7 text-slate-600">{description}</p>
    </div>
  );
}

export default function Home() {
  return (
    <>
      <SiteHeader />

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="mx-auto max-w-6xl px-5 pb-16 pt-14 sm:px-8 sm:pt-20">
            <div className="mx-auto max-w-3xl animate-fade-up text-center">
              <p className="inline-flex items-center gap-2 rounded-md border border-brand-200/70 bg-brand-50 px-3 py-1.5 text-[11px] font-medium text-brand-700">
                <Briefcase className="size-3.5" aria-hidden="true" />
                A workspace for your internship search
              </p>
              <h1 className="mt-6 text-balance text-[36px] font-semibold leading-[1.14] tracking-[-0.045em] text-navy-900 sm:text-[50px]">
                Find your next internship.<br /><span className="text-brand-600">Keep the search organized.</span>
              </h1>
              <p className="mx-auto mt-5 max-w-xl text-pretty text-base leading-7 text-slate-600 sm:text-lg">
                Search internships and co-ops from employer career boards. Save your
                shortlist and keep your profile and resumes in one place.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <ButtonLink href="/internships" className="group h-12 px-6">
                  Explore internships
                  <ArrowRight
                    className="size-4 transition-transform duration-150 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </ButtonLink>
                <ButtonLink href="/login?mode=signup" variant="secondary" className="h-12 px-6">
                  Create your profile
                </ButtonLink>
              </div>
              <p className="mt-4 text-[12px] text-slate-500">Browse freely. Create an account to keep your shortlist.</p>
            </div>

            <div className="mt-14 animate-fade-up [animation-delay:120ms] sm:mt-16">
              <DashboardPreview />
            </div>
          </div>
        </section>

        {/* Opportunity types */}
        <section id="opportunities" className="scroll-mt-24 border-t border-slate-200 bg-white">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <SectionHeading
              eyebrow="What you'll find"
              title="Three kinds of opportunity, one place to look"
              description="Students usually track these across job boards, department emails, and bookmarked pages. Aplyvio keeps them together."
            />
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {OPPORTUNITIES.map((item) => (
                <div
                  key={item.title}
                  className={`rounded-[28px] border border-slate-200/60 p-7 sm:p-8 ${item.color}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-12 items-center justify-center rounded-2xl bg-white/80 text-navy-800">
                      <item.icon className="size-5" aria-hidden="true" />
                    </span>
                    <span className="rounded-full bg-white/70 px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-600">{item.soon ? "Coming soon" : "Explore now"}</span>
                  </div>
                  <h3 className="mt-7 text-xl font-extrabold tracking-tight text-navy-900">{item.title}</h3>
                  <p className="mt-2 text-sm leading-7 text-slate-600">{item.description}</p>
                  {!item.soon && (
                    <ButtonLink href="/internships" variant="ghost" size="sm" className="mt-4 -ml-3 text-brand-700">
                      Find your internship
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </ButtonLink>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-24 border-t border-slate-200">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <SectionHeading
              eyebrow="How it works"
              title="Small steps. Big possibilities."
              description="No long onboarding. Start with the basics and build from there."
            />
            <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-6">
              {STEPS.map((step, index) => (
                <li key={step.title} className="rounded-3xl border border-slate-200 bg-white p-7">
                  <span className="flex size-10 items-center justify-center rounded-full bg-brand-50 text-sm font-extrabold text-brand-700">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3 className="mt-5 text-lg font-extrabold tracking-tight text-navy-900">{step.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-slate-600">{step.description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-24 border-t border-slate-200 bg-white">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <SectionHeading
              eyebrow="Features"
              title="Built to remove the repetitive parts"
              description="Aplyvio is early. Here is what's available today and what's on the way."
            />
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => (
                <div key={feature.title} className="rounded-3xl border border-slate-200 bg-canvas/60 p-6">
                  <div className="flex items-center justify-between">
                    <span className="flex size-10 items-center justify-center rounded-xl bg-white text-brand-600"><feature.icon className="size-5" aria-hidden="true" /></span>
                    {feature.soon && (
                      <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                        Coming soon
                      </span>
                    )}
                  </div>
                  <h3 className="mt-5 text-base font-extrabold tracking-tight text-navy-900">
                    {feature.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-6 text-slate-600">
                    {feature.description}
                  </p>
                </div>
              ))}
            </div>
            <div className="mt-12 flex flex-col items-start justify-between gap-6 rounded-[32px] bg-navy-900 p-8 sm:flex-row sm:items-center sm:p-10">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#d8e8ba]">Make room for what&apos;s next</p>
                <p className="mt-3 max-w-lg text-2xl font-extrabold leading-tight tracking-tight text-white sm:text-3xl">Your future has a starting point.<br />Let&apos;s find yours.</p>
              </div>
              <ButtonLink
                href="/login?mode=signup"
                variant="secondary"
                size="sm"
                className="group shrink-0 border-transparent bg-[#eaf0de] px-5 text-navy-900 hover:bg-white"
              >
                Create your account
                <ArrowRight
                  className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </ButtonLink>
            </div>
          </div>
        </section>

        {/* Plain statement of purpose, Google sign-in and AI use (also what Google's OAuth review reads). */}
        <section id="your-data" aria-labelledby="your-data-title" className="scroll-mt-24 border-t border-slate-200">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <h2 id="your-data-title" className="text-balance text-2xl font-extrabold tracking-[-0.03em] text-navy-900 sm:text-3xl">Your data, Google sign-in and AI</h2>
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              <div className="rounded-3xl border border-slate-200 bg-white p-6">
                <h3 className="text-base font-extrabold tracking-tight text-navy-900">What Aplyvio does</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">Aplyvio helps college students find internships and co-ops from employer career boards, keep a shortlist and one profile, and prepare application answers. Students review everything and apply on the employer&apos;s own website; Aplyvio never submits applications.</p>
              </div>
              <div className="rounded-3xl border border-slate-200 bg-white p-6">
                <h3 className="text-base font-extrabold tracking-tight text-navy-900">Sign in with Google</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">Google is used only to create and sign in to your Aplyvio account. We receive your name, email address and profile photo. We do not access your Gmail, Drive, contacts or calendar, and we do not sell Google account data or use it for advertising or AI.</p>
              </div>
              <div className="rounded-3xl border border-slate-200 bg-white p-6">
                <h3 className="text-base font-extrabold tracking-tight text-navy-900">How Aplyvio uses AI</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">One optional feature, Fill from Resume, sends the text of a résumé you choose, only after you give consent, to OpenAI to suggest profile answers that you review before saving. Aplyvio does not create or edit images, audio or video.</p>
              </div>
            </div>
            {LEGAL.reviewed && (
              <p className="mt-6 text-sm text-slate-600">
                Read our <Link href="/privacy" className="font-semibold text-brand-700 underline">Privacy Policy</Link> and{" "}
                <Link href="/terms" className="font-semibold text-brand-700 underline">Terms of Service</Link>.
              </p>
            )}
          </div>
        </section>
      </main>

      <SiteFooter />
    </>
  );
}
