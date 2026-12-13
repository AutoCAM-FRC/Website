import { DashboardShell } from "@/app/dashboard/DashboardShell";

/** Part category workspaces render inside the dashboard shell so the sidebar stays put. */
export default function PartCategoryLayout({ children }: { children: React.ReactNode }) {
  return <DashboardShell>{children}</DashboardShell>;
}
