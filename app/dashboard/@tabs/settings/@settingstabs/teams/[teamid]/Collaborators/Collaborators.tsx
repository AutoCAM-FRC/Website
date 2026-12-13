"use client";

import styles from "./collaborators.module.css";
import { Button, DangerButton, SecondaryButton } from "@/components/Buttons/Buttons";
import { ChevronDown, Mail, X } from "lucide-react";
import ui from "../../../../settings.module.css";
import { SettingsDialog } from "../../../../SettingsDialog";
import { useEffect, useRef, useState, FormEvent, useCallback } from "react";
import { Collaborator } from "@/app/types";
import { authClient } from "@/lib/auth/client";
import { Alert } from "@/components/Auth/AuthVisuals";
import { Avatar } from "@/components/Avatar/Avatar";

interface CollaboratorsProps {
  optional?: boolean;
  teamDbId?: number;
  readOnly?: boolean;
  // For new team flow - local state management
  collaborators?: Collaborator[];
  setCollaborators?: React.Dispatch<React.SetStateAction<Collaborator[]>>;
}

export default function CollaboratorsSettingsPage({
  optional = false,
  teamDbId,
  readOnly = false,
  collaborators: externalCollaborators,
  setCollaborators: setExternalCollaborators,
}: CollaboratorsProps) {
  // Use external state if provided (new team flow), otherwise internal state
  const useLocalState = !teamDbId || teamDbId === 0;
  const [internalCollaborators, setInternalCollaborators] = useState<
    Collaborator[]
  >([]);

  const collaborators = useLocalState
    ? externalCollaborators ?? internalCollaborators
    : internalCollaborators;

  const setCollaborators = useLocalState
    ? setExternalCollaborators ?? setInternalCollaborators
    : setInternalCollaborators;

  const [isLoading, setIsLoading] = useState(!useLocalState);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentUserEmail, setCurrentUserEmail] = useState<string | null>(null);
  const [alertMessage, setAlertMessage] = useState<string | null>(null);
  const alertTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    open: boolean;
    collaborator: Collaborator | null;
    newRole: "Admin" | "Member" | null;
  }>({ open: false, collaborator: null, newRole: null });
  const [pendingRemoval, setPendingRemoval] = useState<Collaborator | null>(null);

  // Fetch current user's email
  useEffect(() => {
    async function loadCurrentUser() {
      const { data } = await authClient.getSession();
      if (data?.user?.email) {
        setCurrentUserEmail(data.user.email);
      }
    }
    loadCurrentUser();
  }, []);

  // Auto-dismiss alert after 4 seconds
  useEffect(() => {
    if (alertMessage) {
      if (alertTimeoutRef.current) {
        clearTimeout(alertTimeoutRef.current);
      }
      alertTimeoutRef.current = setTimeout(() => {
        setAlertMessage(null);
      }, 4000);
    }
    return () => {
      if (alertTimeoutRef.current) {
        clearTimeout(alertTimeoutRef.current);
      }
    };
  }, [alertMessage]);

  // Count number of users with admin privileges (Admins + Owners)
  // Owners have admin privileges, so they count toward maintaining admin coverage
  const adminPrivilegedCount = collaborators.filter(
    (c) => c.role === "Admin" || c.role === "Owner"
  ).length;

  // Fetch members and invites from API (only for existing teams)
  const fetchCollaborators = useCallback(async () => {
    if (!teamDbId || teamDbId === 0) return;

    try {
      const [membersRes, invitesRes] = await Promise.all([
        fetch(`/api/teams/${teamDbId}/members`),
        fetch(`/api/teams/${teamDbId}/invites`),
      ]);

      if (!membersRes.ok || !invitesRes.ok) {
        console.error("Failed to fetch collaborators");
        return;
      }

      const members: {
        email: string;
        name: string;
        admin: boolean;
        isOwner: boolean;
        userId: string;
        avatarUrl: string | null;
      }[] = await membersRes.json();
      const invites: { email: string; admin: boolean }[] =
        await invitesRes.json();

      const collaboratorsList: Collaborator[] = [
        ...members.map((m, idx) => ({
          id: idx + 1,
          email: m.email,
          name: m.name,
          userId: m.userId,
          avatarUrl: m.avatarUrl,
          role: (m.isOwner ? "Owner" : m.admin ? "Admin" : "Member") as
            | "Owner"
            | "Admin"
            | "Member",
        })),
        ...invites.map((inv, idx) => ({
          id: members.length + idx + 1,
          email: inv.email,
          name: inv.email.split("@")[0] || "Unknown",
          role: "pending" as const,
        })),
      ];

      setInternalCollaborators(collaboratorsList);
    } catch (err) {
      console.error("Error fetching collaborators:", err);
    } finally {
      setIsLoading(false);
    }
  }, [teamDbId]);

  useEffect(() => {
    if (!useLocalState && teamDbId) {
      fetchCollaborators();
    }
  }, [teamDbId, fetchCollaborators, useLocalState]);

  async function handleAddCollaborator(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const form = e.currentTarget;
    const formData = new FormData(form);
    const email = (formData.get("email") as string) || "";

    if (!email) return;

    // For new team flow, just add to local state
    if (useLocalState) {
      setCollaborators((prev) => [
        ...prev,
        {
          id: prev.length + 1,
          email,
          name: email.split("@")[0] || "Unknown",
          role: "pending",
        },
      ]);
      form.reset();
      return;
    }

    // For existing teams, call the API
    setIsSending(true);
    setError(null);

    try {
      const response = await fetch(`/api/teams/${teamDbId}/invites`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, admin: false }),
      });

      if (!response.ok) {
        const text = await response.text();
        if (response.status === 404) {
          setError("No user found with this email address");
        } else if (response.status === 409) {
          setError("An invite has already been sent to this email");
        } else {
          setError(text || "Failed to send invite");
        }
        return;
      }

      // Add to local state as pending
      setCollaborators((prev) => [
        ...prev,
        {
          id: prev.length + 1,
          email,
          name: email.split("@")[0] || "Unknown",
          role: "pending",
        },
      ]);

      form.reset();
    } catch (err) {
      console.error("Error sending invite:", err);
      setError("An error occurred while sending the invite");
    } finally {
      setIsSending(false);
    }
  }

  async function handleRoleChange(
    collaborator: Collaborator,
    newRole: "Admin" | "Member",
    confirmed: boolean = false
  ) {
    // Clear any previous alert
    setAlertMessage(null);

    if (collaborator.role === newRole) {
      return;
    }

    // Check if this would remove the last user with admin privileges
    // (Only block if demoting an Admin AND there are no other Admins or Owners left)
    if (
      collaborator.role === "Admin" &&
      newRole === "Member" &&
      adminPrivilegedCount <= 1
    ) {
      setAlertMessage("There must be at least one admin or owner in the team");
      return;
    }

    // Confirm role changes for all collaborators.
    if (!confirmed) {
      setConfirmModal({ open: true, collaborator, newRole });
      return;
    }

    // For new team flow, just update local state
    if (useLocalState) {
      setCollaborators((prev) =>
        prev.map((c) =>
          c.id === collaborator.id ? { ...c, role: newRole } : c
        )
      );
      return;
    }

    if (collaborator.role === "pending") return;

    try {
    const response = await fetch(`/api/teams/${teamDbId}/members`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: collaborator.email,
        admin: newRole === "Admin",
      }),
    });

      if (!response.ok) {
        console.error("Failed to update role:", await response.text());
        setAlertMessage("Failed to update role");
        return;
      }

      setCollaborators((prev) =>
        prev.map((c) =>
          c.id === collaborator.id ? { ...c, role: newRole } : c
        )
      );
    } catch (err) {
      console.error("Error updating role:", err);
      setAlertMessage("An error occurred while updating the role");
    }
  }

  function handleConfirmRoleChange() {
    if (confirmModal.collaborator && confirmModal.newRole) {
      handleRoleChange(confirmModal.collaborator, confirmModal.newRole, true);
    }
    setConfirmModal({ open: false, collaborator: null, newRole: null });
  }

  function handleCancelRoleChange() {
    setConfirmModal({ open: false, collaborator: null, newRole: null });
  }

  async function handleRemove(collaborator: Collaborator) {
    // Clear any previous alert
    setAlertMessage(null);

    // Check if this would remove the last user with admin privileges
    // (Only block if removing an Admin AND there are no other Admins or Owners left)
    if (collaborator.role === "Admin" && adminPrivilegedCount <= 1) {
      setAlertMessage("There must be at least one admin or owner in the team");
      return;
    }

    // For new team flow, just remove from local state
    if (useLocalState) {
      setCollaborators((prev) => prev.filter((c) => c.id !== collaborator.id));
      return;
    }

    try {
      const isPending = collaborator.role === "pending";
      const endpoint = isPending
        ? `/api/teams/${teamDbId}/invites`
        : `/api/teams/${teamDbId}/members`;

      const response = await fetch(
        `${endpoint}?email=${encodeURIComponent(collaborator.email)}`,
        { method: "DELETE" }
      );

      if (!response.ok) {
        console.error("Failed to remove collaborator:", await response.text());
        setAlertMessage("Failed to remove collaborator");
        return;
      }

      setCollaborators((prev) => prev.filter((c) => c.id !== collaborator.id));
    } catch (err) {
      console.error("Error removing collaborator:", err);
      setAlertMessage("An error occurred while removing the collaborator");
    }
  }

  const title = (
    <div className={ui.sectionTitleRow}>
      <h2 className={ui.sectionTitle}>Collaborators</h2>
      {optional ? <span className={ui.hint}>Optional</span> : null}
    </div>
  );

  if (isLoading) {
    return (
      <section className={ui.section} aria-busy="true">
        {title}
        <div className={styles.list}>
          <div className={styles.skeletonRow} />
          <div className={styles.skeletonRow} />
        </div>
      </section>
    );
  }

  return (
    <section className={ui.section}>
      {title}
      {!readOnly && (
        <form onSubmit={handleAddCollaborator} className={ui.field}>
          <label className={ui.label} htmlFor={`invite-email-${teamDbId ?? "new"}`}>
            Invite by email
          </label>
          <div className={ui.inline}>
            <div className={ui.inputWrap}>
              <Mail className={ui.inputIcon} aria-hidden="true" />
              <input
                id={`invite-email-${teamDbId ?? "new"}`}
                className={ui.input}
                type="email"
                name="email"
                placeholder="teammate@school.org"
                autoComplete="off"
                data-lpignore="true"
                data-form-type="other"
                required
              />
            </div>
            <SecondaryButton type="submit" loading={isSending}>
              {useLocalState ? "Add" : isSending ? "Sending…" : "Send invite"}
            </SecondaryButton>
          </div>
          {error && <p role="alert" className={ui.error}>{error}</p>}
        </form>
      )}
      {!readOnly && (
        <div className={styles.alertWrapper}>
          <Alert message={alertMessage || ""} open={!!alertMessage} />
        </div>
      )}
      {collaborators.length === 0 ? (
        <div className={ui.emptyRow}>
          <p className={ui.emptyTitle}>{readOnly ? "No collaborators yet" : "No one invited yet"}</p>
          {!readOnly && <p className={ui.hint}>Invite teammates by email. They can join from Settings, Join team.</p>}
        </div>
      ) : (
        <ul className={styles.list}>
          {collaborators.map((collaborator) => (
            <CollaboratorRow
              collaborator={collaborator}
              key={collaborator.id}
              onRoleChange={handleRoleChange}
              onRemove={(c) => setPendingRemoval(c)}
              readOnly={readOnly}
              isCurrentUser={collaborator.email === currentUserEmail}
            />
          ))}
        </ul>
      )}

      {confirmModal.open && (
        <SettingsDialog
          title="Change role?"
          onClose={handleCancelRoleChange}
          actions={
            <>
              <SecondaryButton onClick={handleCancelRoleChange}>Cancel</SecondaryButton>
              <Button variant="primary" onClick={handleConfirmRoleChange}>
                Change to {confirmModal.newRole?.toLowerCase()}
              </Button>
            </>
          }
        >
          <p>
            Change <strong>{confirmModal.collaborator?.name || confirmModal.collaborator?.email}</strong> from{" "}
            {confirmModal.collaborator?.role.toLowerCase()} to {confirmModal.newRole?.toLowerCase()}?
            {confirmModal.collaborator?.email === currentUserEmail && confirmModal.newRole === "Member" && (
              <> You will lose admin access to this team.</>
            )}
          </p>
        </SettingsDialog>
      )}

      {pendingRemoval && (
        <SettingsDialog
          title={pendingRemoval.role === "pending" ? "Cancel invite?" : "Remove collaborator?"}
          onClose={() => setPendingRemoval(null)}
          actions={
            <>
              <SecondaryButton onClick={() => setPendingRemoval(null)}>Keep</SecondaryButton>
              <DangerButton
                onClick={() => {
                  const target = pendingRemoval;
                  setPendingRemoval(null);
                  void handleRemove(target);
                }}
              >
                {pendingRemoval.role === "pending" ? "Cancel invite" : "Remove"}
              </DangerButton>
            </>
          }
        >
          <p>
            {pendingRemoval.role === "pending"
              ? <>The invite to <strong>{pendingRemoval.email}</strong> will stop working.</>
              : <><strong>{pendingRemoval.name || pendingRemoval.email}</strong> will lose access to this team.</>}
          </p>
        </SettingsDialog>
      )}
    </section>
  );
}

const ROLE_LABEL: Record<string, string> = { Owner: "Owner", Admin: "Admin", Member: "Member", pending: "Invited" };

function CollaboratorRow({
  collaborator,
  onRoleChange,
  onRemove,
  readOnly = false,
  isCurrentUser = false,
}: {
  collaborator: Collaborator;
  onRoleChange: (collaborator: Collaborator, newRole: "Admin" | "Member", confirmed?: boolean) => void;
  onRemove: (collaborator: Collaborator) => void;
  readOnly?: boolean;
  isCurrentUser?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function close(event: MouseEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") setMenuOpen(false);
        return;
      }
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  const canChangeRole = !readOnly && collaborator.role !== "pending" && collaborator.role !== "Owner";
  const canRemove = !readOnly && collaborator.role !== "Owner";
  const roleLabel = ROLE_LABEL[collaborator.role] ?? collaborator.role;

  return (
    <li className={styles.row}>
      <div className={styles.person}>
        <Avatar
          name={collaborator.role === "pending" ? null : collaborator.name}
          email={collaborator.email}
          seed={collaborator.userId ?? collaborator.email}
          src={collaborator.avatarUrl}
          size={32}
          decorative
          className={styles.personAvatar}
        />
        <div className={styles.who}>
          <span className={styles.name}>
            {collaborator.name}
            {isCurrentUser && <span className={styles.you}>You</span>}
          </span>
          {collaborator.email && collaborator.email !== collaborator.name && (
            <span className={styles.email}>{collaborator.email}</span>
          )}
        </div>
      </div>
      <div className={styles.roleCell} ref={menuRef}>
        {canChangeRole ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`Role: ${roleLabel}. Change role`}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {roleLabel}
              <ChevronDown aria-hidden="true" />
            </Button>
            {menuOpen && (
              <div className={styles.menu} role="menu">
                {(["Admin", "Member"] as const).map((role) => (
                  <button
                    key={role}
                    type="button"
                    role="menuitemradio"
                    aria-checked={collaborator.role === role}
                    className={styles.menuItem}
                    onClick={() => {
                      setMenuOpen(false);
                      if (collaborator.role !== role) onRoleChange(collaborator, role);
                    }}
                  >
                    {role}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <span className={collaborator.role === "pending" ? styles.pending : styles.roleText}>{roleLabel}</span>
        )}
      </div>
      <div className={styles.removeCell}>
        {canRemove && (
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            className={styles.remove}
            aria-label={`Remove ${collaborator.name || collaborator.email}`}
            onClick={() => onRemove(collaborator)}
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
    </li>
  );
}
