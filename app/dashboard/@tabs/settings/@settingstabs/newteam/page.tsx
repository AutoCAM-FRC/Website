"use client";

import ui from "../../settings.module.css";
import CollaboratorsSettingsPage from "../teams/[teamid]/Collaborators/Collaborators";
import type { Collaborator } from "@/app/types";
import { PrimaryButton } from "@/components/Buttons/Buttons";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTabEvents } from "../../teamUpdate";
import { isTRPCClientError } from "@trpc/client";
import trpcClient from '@/lib/trpc/client';

export default function NewteamSettingsPage() {
  const [teamName, setTeamName] = useState("");
  const router = useRouter();
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { notifyUpdate } = useTabEvents();
  async function handleCreateTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!teamName.trim()) return;
    setIsCreating(true);
    setError(null);
    try {
      const id = await trpcClient.teams.create.mutate({ name: teamName });
      // Send invites to all collaborators
      for (const collaborator of collaborators) {
        try {
          await fetch(`/api/teams/${id}/invites`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email: collaborator.email,
              admin: collaborator.role === "Admin",
            }),
          });
        } catch (err) {
          console.error("Failed to send invite to:", collaborator.email, err);
        }
      }

      notifyUpdate();
      router.push("/dashboard/settings/teams/" + id);
    } catch (err) {
      if (isTRPCClientError(err)) console.error("Error creating team:", err.cause);
      else console.error("Error creating team:", err);
      setError("Could not create the team. Check the name and try again.");
      setIsCreating(false);
    }
  }
  return (
    <div className={ui.stack}>
      <form id="new-team-form" className={ui.section} onSubmit={handleCreateTeam}>
        <h2 className={ui.sectionTitle}>New team</h2>
        <div className={ui.field}>
          <label className={ui.label} htmlFor="new-team-name">Team name</label>
          <input
            id="new-team-name"
            className={ui.input}
            type="text"
            placeholder="e.g. Team 6800 Valor"
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
            required
          />
        </div>
      </form>
      <CollaboratorsSettingsPage
        optional
        collaborators={collaborators}
        setCollaborators={setCollaborators}
      />
      {error && <p role="alert" className={ui.error}>{error}</p>}
      <div className={ui.actions}>
        <PrimaryButton type="submit" form="new-team-form" loading={isCreating} disabled={!teamName.trim()}>
          Create team
        </PrimaryButton>
      </div>
    </div>
  );
}
