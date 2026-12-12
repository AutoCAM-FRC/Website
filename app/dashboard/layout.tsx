import { DashboardShell } from "./DashboardShell";

export default function DashboardLayout({ tabs }: { tabs: React.ReactNode }) {
  return <DashboardShell>{tabs}</DashboardShell>;
}
