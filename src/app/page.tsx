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

const OPPORTUNITIES: Array<{ title: string; description: string; icon: LucideIcon }> = [
  {
    title: "Internships",
    description:
      "Summer and semester roles that line up with your major and when you graduate.",
    icon: Briefcase,
  },
  {
    title: "Research opportunities",
    description:
      "Faculty labs, undergraduate research programs, and projects in your field.",
    icon: FlaskConical,
  },
  {
    title: "Fellowships",
    description:
      "Funded programs, scholarships, and academic awards worth applying for.",
    icon: Award,
  },
];

const STEPS = [
  {
    title: "Build your profile once",
    description:
      "Add your university, major, and graduation year. It takes a couple of minutes and you never retype it.",
  },
  {
    title: "See what fits",
    description:
      "Applyra organizes internships, research, and fellowships around your profile instead of making you search site by site.",
  },
  {
    title: "Apply with less repetition",
    description:
      "Reuse what you've already entered and keep every application in one place from start to decision.",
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
      <p className="text-[13px] font-medium text-brand-600">{eyebrow}</p>
      <h2 className="mt-2 text-balance text-2xl font-semibold tracking-tight text-navy-900 sm:text-3xl">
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
          <div aria-hidden="true" className="bg-grid absolute inset-0 -z-10 h-[560px]" />
          <div className="mx-auto max-w-6xl px-5 pb-16 pt-16 sm:px-8 sm:pt-24">
            <div className="mx-auto max-w-3xl animate-fade-up text-center">
              <p className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-[12px] font-medium text-slate-600 shadow-xs">
                <span className="size-1.5 rounded-full bg-brand-600" />
                The career platform for college students
              </p>
              <h1 className="mt-6 text-balance text-4xl font-semibold leading-[1.08] tracking-[-0.03em] text-navy-900 sm:text-6xl">
                Your next opportunity, without the busywork.
              </h1>
              <p className="mx-auto mt-5 max-w-xl text-pretty text-base leading-7 text-slate-600 sm:text-lg">
                Applyra brings internships, research opportunities, and fellowships
                into one place. Build your profile once and spend your time on the
                applications that matter.
              </p>
              <div className="mt-8 flex items-center justify-center gap-3">
                <ButtonLink href="/login?mode=signup" className="group">
                  Get started
                  <ArrowRight
                    className="size-4 transition-transform duration-150 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </ButtonLink>
                <ButtonLink href="/login" variant="secondary">
                  Log in
                </ButtonLink>
              </div>
            </div>

            <div className="mt-14 animate-fade-up [animation-delay:120ms] sm:mt-16">
              <DashboardPreview />
            </div>
          </div>
        </section>

        {/* Opportunity types */}
        <section id="opportunities" className="scroll-mt-14 border-t border-slate-200 bg-white">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <SectionHeading
              eyebrow="What you'll find"
              title="Three kinds of opportunity, one place to look"
              description="Students usually track these across job boards, department emails, and bookmarked pages. Applyra keeps them together."
            />
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {OPPORTUNITIES.map((item) => (
                <div
                  key={item.title}
                  className="rounded-xl border border-slate-200 bg-canvas p-6 transition-colors duration-150 hover:border-slate-300"
                >
                  <span className="flex size-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-navy-800 shadow-xs">
                    <item.icon className="size-4" aria-hidden="true" />
                  </span>
                  <h3 className="mt-5 text-[15px] font-semibold text-navy-900">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-slate-600">{item.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-14 border-t border-slate-200">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <SectionHeading
              eyebrow="How it works"
              title="From profile to application in three steps"
              description="No long onboarding. Start with the basics and build from there."
            />
            <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-6">
              {STEPS.map((step, index) => (
                <li key={step.title} className="relative border-t border-slate-200 pt-6">
                  <span className="absolute -top-px left-0 h-px w-10 bg-brand-600" />
                  <span className="font-mono text-[12px] font-medium text-brand-600">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3 className="mt-3 text-[15px] font-semibold text-navy-900">{step.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-slate-600">{step.description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-14 border-t border-slate-200 bg-white">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <SectionHeading
              eyebrow="Features"
              title="Built to remove the repetitive parts"
              description="Applyra is early. Here is what's available today and what's on the way."
            />
            <div className="mt-10 grid gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => (
                <div key={feature.title} className="bg-white p-6">
                  <div className="flex items-center justify-between">
                    <feature.icon className="size-5 text-brand-600" aria-hidden="true" />
                    {feature.soon && (
                      <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                        Coming soon
                      </span>
                    )}
                  </div>
                  <h3 className="mt-4 text-[15px] font-semibold text-navy-900">
                    {feature.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-6 text-slate-600">
                    {feature.description}
                  </p>
                </div>
              ))}
              <div className="flex flex-col justify-between bg-navy-900 p-6">
                <p className="text-[15px] font-semibold leading-6 text-white">
                  Set up your profile now and be ready as new features arrive.
                </p>
                <ButtonLink
                  href="/login?mode=signup"
                  variant="secondary"
                  size="sm"
                  className="group mt-6 self-start border-transparent"
                >
                  Create your account
                  <ArrowRight
                    className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </ButtonLink>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </>
  );
}
