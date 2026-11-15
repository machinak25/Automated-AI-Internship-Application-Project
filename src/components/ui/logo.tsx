import Link from "next/link";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className ?? "size-8"}
    >
      <rect width="24" height="24" rx="6.5" className="fill-navy-900" />
      <path
        d="M7.25 17 12 7l4.75 10"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9.9 13.4h4.2"
        className="stroke-brand-500"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Logo({
  href = "/",
  className,
}: {
  href?: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      aria-label="Applyra"
      className={cn(
        "inline-flex items-center gap-2.5 rounded-md text-[20px] font-extrabold tracking-[-0.04em] text-navy-900 outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
        className
      )}
    >
      <LogoMark />
      Applyra
    </Link>
  );
}
