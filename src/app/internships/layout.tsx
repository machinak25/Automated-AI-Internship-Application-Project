import type { ReactNode } from "react";
import "./internships.css";

export default function InternshipsLayout({ children }: { children: ReactNode }) {
  return <div className="internships-workspace min-h-screen">{children}</div>;
}
