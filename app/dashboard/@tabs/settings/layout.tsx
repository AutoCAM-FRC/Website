"use client";
import Link from "next/link";
import { useEffect } from "react";
import { useSelectedLayoutSegments } from "next/navigation";
import { CircleUser, LogIn, Plus, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import trpcClient from "@/lib/trpc/client";
import { TabEventsProvider, useTabEvents } from "./teamUpdate";
import styles from "./layout.module.css";

/** The settings tab key: "personal", "newteam", "jointeam", or a team id. */
function useCurrentTab(): string {
  const segments = useSelectedLayoutSegments("settingstabs");
  if (segments.length === 0) return "personal";
  if (segments[1] === "teams") return segments[2] ?? "teams";
  const tab = segments[1] ?? "personal";
  return tab === "default" ? "personal" : tab;
}

interface NavItemProps {
  href: string;
  label: string;
  icon: LucideIcon;
  current: boolean;
}

function NavItem({ href, label, icon: Icon, current }: NavItemProps) {
  return (
    <li>
      <Link
        href={href}
        className={styles.navItem}
        aria-current={current ? "page" : undefined}
        title={label}
      >
        <Icon aria-hidden="true" className={styles.icon} />
        <span className={styles.navLabel}>{label}</span>
      </Link>
    </li>
  );
}

function SettingsNav() {
  const tab = useCurrentTab();
  const { updateCount, teams, setTeams } = useTabEvents();

  useEffect(() => {
    let mounted = true;
    (async function () {
      try {
        const loaded = await trpcClient.teams.get.query();
        if (!mounted) return;
        setTeams([...loaded].sort((a: { id: number }, b: { id: number }) => a.id - b.id));
      } catch (err) {
        if (mounted) console.error("Failed to fetch teams:", err);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [updateCount, setTeams]);

  return (
    <nav className={styles.nav} aria-label="Settings sections">
      <ul className={styles.navList}>
        <NavItem href="/dashboard/settings/personal" label="Personal" icon={CircleUser} current={tab === "personal"} />
        {teams.map((team) => (
          <NavItem
            key={team.id}
            href={`/dashboard/settings/teams/${team.id}`}
            label={team.name}
            icon={Users}
            current={tab === String(team.id)}
          />
        ))}
      </ul>
      <ul className={`${styles.navList} ${styles.navSecondary}`}>
        <NavItem href="/dashboard/settings/newteam" label="New team" icon={Plus} current={tab === "newteam"} />
        <NavItem href="/dashboard/settings/jointeam" label="Join team" icon={LogIn} current={tab === "jointeam"} />
      </ul>
    </nav>
  );
}

export default function SettingsLayout({ settingstabs }: { settingstabs: React.ReactNode }) {
  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>Settings</h1>
      </div>
      <TabEventsProvider>
        <div className={styles.body}>
          <SettingsNav />
          <section className={styles.content}>{settingstabs}</section>
        </div>
      </TabEventsProvider>
    </div>
  );
}
