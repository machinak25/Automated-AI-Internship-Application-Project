import type { Metadata } from "next";
import { Suspense } from "react";
import { InternshipDiscovery } from "@/components/internships/internship-discovery";

export const metadata: Metadata = {
  title: "Find internships",
  description: "Discover published internships, co-ops, and student opportunities. Save the ones that interest you and apply on the employer’s site.",
};

export default function InternshipsPage() {
  return (
    <Suspense fallback={<p role="status" className="flex min-h-screen flex-1 items-center justify-center text-sm text-slate-500">Loading internships…</p>}>
      <InternshipDiscovery />
    </Suspense>
  );
}
