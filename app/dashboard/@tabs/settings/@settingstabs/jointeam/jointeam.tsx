"use client";

import styles from "./jointeam.module.css";
import ui from "../../settings.module.css";
import { TeamInvite } from "@/app/types";
import { Users } from "lucide-react";
import { GhostButton, SecondaryButton } from "@/components/Buttons/Buttons";
import { authClient } from "@/lib/auth/client";
import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useTabEvents } from "../../teamUpdate";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import trpcClient from '@/lib/trpc/client';

export default function JoinTeamSettingsPage() {
  const [invites, setInvites] = useState<TeamInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    authClient
      .getSession()
      .then(({ data }) => {
        if (mounted) setEmail(data?.user?.email ?? null);
      })
      .catch((err) => console.error("Error loading session:", err));
    return () => {
      mounted = false;
    };
  }, []);

  const fetchInvites = useCallback(async () => {
    try {
      const response = await fetch("/api/user/invites");
      if (response.ok) {
        const data = await response.json();
        // Map the API response to match the TeamInvite type
        const mappedInvites: TeamInvite[] = data.map(
          (invite: { id: string; team: string }) => ({
            id: invite.id,
            teamName: invite.team,
          })
        );
        setInvites(mappedInvites);
      }
    } catch (error) {
      console.error("Error fetching invites:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInvites();
  }, [fetchInvites]);

  return (
    <section className={ui.section} aria-busy={loading || undefined}>
      <h2 className={ui.sectionTitle}>Join a team</h2>
      {loading ? (
        <p className={ui.hint}>Checking for invites…</p>
      ) : invites.length === 0 ? (
        <div className={ui.emptyRow}>
          <p className={ui.emptyTitle}>No pending invites</p>
          <p className={ui.hint}>
            Ask a team admin to invite {email ? <strong>{email}</strong> : "your email"}. Invites show up here.
          </p>
        </div>
      ) : (
        <ul className={styles.list}>
          {invites.map((invite) => (
            <JoinCard key={invite.id} invite={invite} setInvites={setInvites} />
          ))}
        </ul>
      )}
    </section>
  );
}

function JoinCard({
  invite,
  setInvites,
}: {
  invite: TeamInvite;
  setInvites: React.Dispatch<React.SetStateAction<TeamInvite[]>>;
}) {
  const { notifyUpdate, setTeams } = useTabEvents();
  const { triggerTeamsRefresh } = useDashboardEvents();
  const router = useRouter();
  const [isJoining, setIsJoining] = useState(false);

  const handleJoin = async () => {
    setIsJoining(true);
    try {
      // Call the accept endpoint via fetch to get the team_id
      const response = await fetch(`/api/user/invites/accept/${invite.id}`, {
        headers: {
          "Accept": "application/json",
        },
      });

      if (response.ok) {
        const { team_id } = await response.json();

        // Remove the invite from the local list
        setInvites((prev) => prev.filter((i) => i.id !== invite.id));

        // Reload the teams list
        try {
          const teamsData = await trpcClient.teams.get.query();
          teamsData.sort((a: { id: number }, b: { id: number }) => a.id - b.id);
          setTeams(teamsData);

          // Trigger refresh for dashboard team dropdown
          triggerTeamsRefresh();

          notifyUpdate();
          router.push(`/dashboard/settings/teams/${team_id}`);
        } catch (err) {
          console.error("Error reloading teams:", err);
        }
      } else {
        console.error("Failed to accept invite");
        setIsJoining(false);
      }
    } catch (error) {
      console.error("Error accepting invite:", error);
      setIsJoining(false);
    }
  };

  const handleDecline = () => {
    // Note: There's no API endpoint to decline invites, so we just remove from UI
    // The invite will remain in the database until it's accepted or cancelled by the team admin
    setInvites((prev) => prev.filter((i) => i.id !== invite.id));
    notifyUpdate();
  };

  return (
    <li className={styles.row}>
      <Users className={styles.icon} aria-hidden="true" />
      <span className={styles.teamName}>{invite.teamName}</span>
      <div className={ui.actions}>
        <GhostButton size="sm" onClick={handleDecline} disabled={isJoining}>
          Hide
        </GhostButton>
        <SecondaryButton size="sm" onClick={handleJoin} loading={isJoining}>
          Join team
        </SecondaryButton>
      </div>
    </li>
  );
}
