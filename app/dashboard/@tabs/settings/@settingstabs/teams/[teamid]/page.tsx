"use client";

import { DangerButton, SecondaryButton } from "@/components/Buttons/Buttons";
import ui from "../../../settings.module.css";
import { SettingsDialog } from "../../../SettingsDialog";
import { useEffect, useState } from "react";
import FusionInputs from "./FusionInputs/FusionInputs";
import CollaboratorsSettingsPage from "./Collaborators/Collaborators";
import { useTabEvents } from "../../../../settings/teamUpdate";
import { useParams, useRouter } from "next/navigation";
import ApiKeys from "./ApiKeys/ApiKeys";
import FusionServer from "./FusionServer/FusionServer";
import { authClient } from "@/lib/auth/client";


function TeamName({
  oldTeamName,
  handleFormSubmit,
}: {
  oldTeamName: string;
  handleFormSubmit: (teamName: string) => Promise<boolean>;
}) {
  const [teamName, setTeamName] = useState(oldTeamName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = teamName.trim();
  const changed = trimmed.length > 0 && trimmed !== oldTeamName;
  return (
    <form
      className={ui.section}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!changed) return;
        setSaving(true);
        setError(null);
        const ok = await handleFormSubmit(trimmed);
        setSaving(false);
        if (!ok) setError("Could not rename the team. Try again.");
      }}
    >
      <h2 className={ui.sectionTitle}>Team name</h2>
      <div className={ui.inline}>
        <input
          className={ui.input}
          type="text"
          aria-label="Team name"
          value={teamName}
          minLength={3}
          onChange={(val) => setTeamName(val.target.value)}
        />
        <SecondaryButton type="submit" disabled={!changed} loading={saving}>
          Rename
        </SecondaryButton>
      </div>
      {error && <p role="alert" className={ui.error}>{error}</p>}
    </form>
  );
}

export default function TeamSettingsPage() {
  const router = useRouter();
  const [teamName, setTeamName] = useState<string>("");
  const { teamid } = useParams();
  const [teamDbId, setTeamDbId] = useState<number>(0);
  const { teams, notifyUpdate } = useTabEvents();
  const [isOwner, setIsOwner] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [emailVerified, setEmailVerified] = useState(true);
  const [isGuest, setIsGuest] = useState(false);
  const [adminCount, setAdminCount] = useState(0);
  const [otherMembers, setOtherMembers] = useState<
    { email: string; name: string; admin: boolean; isOwner: boolean }[]
  >([]);
  const [currentUserEmail, setCurrentUserEmail] = useState<string | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [selectedNewOwner, setSelectedNewOwner] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  // Load current user session info
  useEffect(() => {
    async function loadSession() {
      const { data } = await authClient.getSession();
      if (data?.user?.id) {
        setIsGuest((data as typeof data & { guest?: boolean }).guest === true);
        setCurrentUserEmail(data.user.email ?? null);
        setEmailVerified(data.user.emailVerified ?? false);
      }
    }
    loadSession();
  }, []);

  const routeTeamId = (() => {
    const idStr = Array.isArray(teamid) ? teamid[0] : teamid;
    const parsed = Number(idStr);
    return Number.isFinite(parsed) ? parsed : null;
  })();

  // Fetch members to check admin status
  useEffect(() => {
    if (!teamDbId || !currentUserEmail) return;
    async function fetchMembers() {
      try {
        const response = await fetch(`/api/teams/${teamDbId}/members`);
        if (response.ok) {
          const members: {
            email: string;
            name: string;
            admin: boolean;
            isOwner: boolean;
          }[] = await response.json();
          const admins = members.filter((m) => m.admin);
          setAdminCount(admins.length);

          const currentMember = members.find(
            (m) => m.email === currentUserEmail
          );
          setIsOwner(currentMember?.isOwner ?? false);
          // Owner is always treated as admin for settings access
          setIsAdmin(currentMember?.admin ?? currentMember?.isOwner ?? false);

          // Get other members (excluding current user) for ownership transfer
          setOtherMembers(members.filter((m) => m.email !== currentUserEmail));
        }
      } catch (err) {
        console.error("Error fetching members:", err);
      }
    }
    fetchMembers();
  }, [teamDbId, currentUserEmail]);

  useEffect(() => {
    // Wait for teams to load before checking access
    if (teams.length === 0) return;

    if (!routeTeamId) {
      router.push("/dashboard/settings/personal");
      return;
    }
    const team = teams.find((t) => t.id === routeTeamId);

    // If team doesn't exist, user doesn't have access - redirect
    if (!team) {
      router.push("/dashboard/settings/personal");
      return;
    }

    setTeamName(team.name);
    setTeamDbId(team.id);
  }, [teamid, teams, router]);

  const handleDeleteTeam = async () => {
    setIsDeleting(true);
    try {
      const response = await fetch(`/api/teams/${teamDbId}`, {
        method: "DELETE",
      });
      if (response.ok) {
        notifyUpdate();
        router.push("/dashboard/settings/personal");
      } else {
        console.error("Failed to delete team:", await response.text());
      }
    } catch (err) {
      console.error("Error deleting team:", err);
    } finally {
      setIsDeleting(false);
      setShowDeleteModal(false);
    }
  };

  const handleLeaveClick = () => {
    setLeaveError(null);

    // Check if owner needs to transfer ownership
    if (isOwner) {
      if (otherMembers.length === 0) {
        setLeaveError("You are the only member. Delete the team instead.");
        return;
      }
      setShowTransferModal(true);
      return;
    }

    // Check if sole admin trying to leave
    if (isAdmin && adminCount <= 1) {
      setLeaveError(
        "You are the only admin. Assign admin to someone else before leaving."
      );
      return;
    }

    setShowLeaveModal(true);
  };

  const handleLeaveTeam = async () => {
    if (!currentUserEmail) return;
    setIsLeaving(true);
    try {
      const response = await fetch(
        `/api/teams/${teamDbId}/members?email=${encodeURIComponent(currentUserEmail)}`,
        { method: "DELETE" }
      );
      if (response.ok) {
        notifyUpdate();
        router.push("/dashboard/settings/personal");
      } else {
        console.error("Failed to leave team:", await response.text());
      }
    } catch (err) {
      console.error("Error leaving team:", err);
    } finally {
      setIsLeaving(false);
      setShowLeaveModal(false);
    }
  };

  const handleTransferAndLeave = async () => {
    if (!currentUserEmail || !selectedNewOwner) return;
    setIsLeaving(true);
    try {
      // If owner is sole admin and new owner is not admin, make them admin first
      const newOwnerMember = otherMembers.find(
        (m) => m.email === selectedNewOwner
      );
      if (
        isAdmin &&
        adminCount <= 1 &&
        newOwnerMember &&
        !newOwnerMember.admin
      ) {
        // Make new owner an admin
        const adminResponse = await fetch(`/api/teams/${teamDbId}/members`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: selectedNewOwner, admin: true }),
        });
        if (!adminResponse.ok) {
          console.error(
            "Failed to make new owner admin:",
            await adminResponse.text()
          );
          setIsLeaving(false);
          return;
        }
      }

      // Transfer ownership
      const transferResponse = await fetch(`/api/teams/${teamDbId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner: selectedNewOwner }),
      });
      if (!transferResponse.ok) {
        console.error(
          "Failed to transfer ownership:",
          await transferResponse.text()
        );
        setIsLeaving(false);
        return;
      }

      // Now leave the team
      const leaveResponse = await fetch(
        `/api/teams/${teamDbId}/members?email=${encodeURIComponent(currentUserEmail)}`,
        { method: "DELETE" }
      );
      if (leaveResponse.ok) {
        notifyUpdate();
        router.push("/dashboard/settings/personal");
      } else {
        console.error("Failed to leave team:", await leaveResponse.text());
      }
    } catch (err) {
      console.error("Error transferring and leaving:", err);
    } finally {
      setIsLeaving(false);
      setShowTransferModal(false);
      setSelectedNewOwner(null);
    }
  };

  const canAdmin = isAdmin && emailVerified;

  return (
    <div className={ui.stack}>
      {canAdmin && teamName ? (
        <TeamName
          key={teamName}
          oldTeamName={teamName}
          handleFormSubmit={async (newName) => {
            const response = await fetch("/api/teams/" + teamDbId, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name: newName }),
            });
            if (response.ok) {
              setTeamName(newName);
              notifyUpdate();
              return true;
            }
            console.error("Error renaming team:", await response.text());
            return false;
          }}
        />
      ) : (
        <section className={ui.section}>
          <h2 className={ui.sectionTitle}>{teamName || "Team"}</h2>
        </section>
      )}
      <CollaboratorsSettingsPage teamDbId={teamDbId} readOnly={!canAdmin} />
      {(canAdmin || isGuest) && <FusionInputs teamId={teamDbId} readOnly={isGuest} />}
      {canAdmin && <ApiKeys />}
      {canAdmin && <FusionServer />}

      <section className={ui.danger}>
        <div>
          <h2 className={ui.sectionTitle}>Leave or delete</h2>
          <p className={ui.hint}>
            {isOwner
              ? "Owners transfer ownership before leaving. Deleting removes the team and all of its data for everyone."
              : "Leaving removes your access to this team's parts, plates and settings."}
          </p>
        </div>
        <div className={ui.actions}>
          <DangerButton onClick={handleLeaveClick}>Leave team</DangerButton>
          {isOwner && <DangerButton onClick={() => setShowDeleteModal(true)}>Delete team</DangerButton>}
        </div>
        {leaveError && <p role="alert" className={ui.error}>{leaveError}</p>}
      </section>

      {showLeaveModal && (
        <SettingsDialog
          title="Leave team?"
          busy={isLeaving}
          onClose={() => setShowLeaveModal(false)}
          actions={
            <>
              <SecondaryButton onClick={() => setShowLeaveModal(false)} disabled={isLeaving}>Cancel</SecondaryButton>
              <DangerButton onClick={handleLeaveTeam} loading={isLeaving}>
                {isLeaving ? "Leaving…" : "Leave team"}
              </DangerButton>
            </>
          }
        >
          <p>You will lose access to everything in <strong>{teamName}</strong>.</p>
        </SettingsDialog>
      )}

      {showTransferModal && (
        <SettingsDialog
          title="Transfer ownership"
          busy={isLeaving}
          onClose={() => {
            setShowTransferModal(false);
            setSelectedNewOwner(null);
          }}
          actions={
            <>
              <SecondaryButton
                onClick={() => {
                  setShowTransferModal(false);
                  setSelectedNewOwner(null);
                }}
                disabled={isLeaving}
              >
                Cancel
              </SecondaryButton>
              <DangerButton onClick={handleTransferAndLeave} loading={isLeaving} disabled={!selectedNewOwner}>
                {isLeaving ? "Transferring…" : "Transfer and leave"}
              </DangerButton>
            </>
          }
        >
          <p>
            Choose who owns <strong>{teamName}</strong> after you leave.
            {isAdmin && adminCount <= 1 && " You are the only admin, so the new owner will also become an admin."}
          </p>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="transfer-owner">New owner</label>
            <select
              id="transfer-owner"
              className={ui.select}
              value={selectedNewOwner || ""}
              onChange={(e) => setSelectedNewOwner(e.target.value || null)}
            >
              <option value="">Choose a member…</option>
              {otherMembers.map((member) => (
                <option key={member.email} value={member.email}>
                  {member.name} ({member.admin ? "admin" : "member"})
                </option>
              ))}
            </select>
          </div>
        </SettingsDialog>
      )}

      {showDeleteModal && (
        <SettingsDialog
          title="Delete team?"
          busy={isDeleting}
          onClose={() => setShowDeleteModal(false)}
          actions={
            <>
              <SecondaryButton onClick={() => setShowDeleteModal(false)} disabled={isDeleting}>Cancel</SecondaryButton>
              <DangerButton onClick={handleDeleteTeam} loading={isDeleting}>
                {isDeleting ? "Deleting…" : "Delete team"}
              </DangerButton>
            </>
          }
        >
          <p>
            This is permanent. Every material, machine, API key and member of <strong>{teamName}</strong> is removed.
          </p>
        </SettingsDialog>
      )}
    </div>
  );
}
