"use client";

import { Button, DangerButton, PrimaryButton, SecondaryButton } from "@/components/Buttons/Buttons";
import { Check, Copy, Plus, Trash2 } from "lucide-react";
import styles from "./fusionserver.module.css";
import ui from "../../../../settings.module.css";
import { SettingsDialog } from "../../../../SettingsDialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import type { ApiKey } from "@/app/types";
import trpcClient from '@/lib/trpc/client';

// Scopes required for Fusion Server
const FUSION_SERVER_SCOPES = ["jobs:process", "parts:read", "plates:read", "tools:read", "materials:read", "machines:read", "box_tubes:read"];

// Check if server is active (had activity within the last 30 seconds)
function isServerActive(lastActivity: string | null): boolean {
  if (!lastActivity) return false;
  const lastActivityDate = new Date(lastActivity);
  const now = new Date();
  const diffMs = now.getTime() - lastActivityDate.getTime();
  return diffMs < 30000; // 30 seconds
}

export default function FusionServerPage() {
  const [fusionServers, setFusionServers] = useState<ApiKey[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { teamid } = useParams();
  const [modalOpen, setModalOpen] = useState(false);
  const [clipboardModalOpen, setClipboardModalOpen] = useState(false);
  const [generatedApiKey, setGeneratedApiKey] = useState("");
  const [alertOpen, setAlertOpen] = useState(false);
  const [alertText, setAlertText] = useState("");
  const [updates, setUpdates] = useState(true);
  const [copied, setCopied] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ApiKey | null>(null);
  const copyTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const teamDbId = Number(Array.isArray(teamid) ? teamid[0] : teamid);

  // Cleanup timeout on unmount to prevent memory leak
  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) {
        clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  const handleCopy = useCallback(() => {
    void navigator.clipboard.writeText(generatedApiKey);
    setCopied(true);
    if (copyTimeoutRef.current) {
      clearTimeout(copyTimeoutRef.current);
    }
    copyTimeoutRef.current = setTimeout(() => setCopied(false), 2000);
  }, [generatedApiKey]);

  // Load existing fusion server API keys
  useEffect(() => {
    if (!Number.isFinite(teamDbId)) return;
    let mounted = true;
    setIsLoading(true);
    async function loadFusionServers() {
      try {
        const data = await trpcClient.teams.keys.get.query(teamDbId);
        if (mounted) {
          // Filter to only show keys marked as fusion server
          const fusionKeys = data.filter((key) => key.is_fusion_server);
          setFusionServers(fusionKeys);
        }
      } catch (error) {
        console.error("Error loading fusion servers:", error);
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    }
    loadFusionServers();
    // Poll every 5 seconds to update status
    const interval = setInterval(loadFusionServers, 5000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [teamDbId, updates]);

  useEffect(() => {
    if (modalOpen === false) {
      setAlertOpen(false);
    }
  }, [modalOpen]);

  useEffect(() => {
    if (clipboardModalOpen === false) {
      setGeneratedApiKey("");
    }
  }, [clipboardModalOpen]);

  async function handleModalSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const name = formData.get("name") as string;

    if (!Number.isFinite(teamDbId)) return;

    setIsCreating(true);
    try {
      // Call the API key endpoint with fusion server scopes and flag
      const token = await trpcClient.teams.keys.create.mutate({
        name,
        scopes: FUSION_SERVER_SCOPES,
        is_fusion_server: true,
        team_id: teamDbId
      });
      setModalOpen(false);
      setUpdates(!updates);
      setGeneratedApiKey(token);
      setClipboardModalOpen(true);
    } catch (err) {
      console.error("Error creating Fusion server key:", err);
      setAlertText("A server with that name already exists. Choose another name.");
      setAlertOpen(true);
    } finally {
      setIsCreating(false);
    }
  }

  async function deleteFusionServer(apiKeyId: number) {
    if (apiKeyId == undefined) {
      return;
    }
    try {
      await trpcClient.teams.keys.delete.mutate(apiKeyId);
      setUpdates((value) => !value);
    } catch (err) {
      console.error("Error removing Fusion server:", err);
    }
  }

  return (
    <section className={ui.section}>
      <div className={ui.sectionHead}>
        <h2 className={ui.sectionTitle}>Fusion servers</h2>
        <SecondaryButton size="sm" onClick={() => setModalOpen(true)}>
          <Plus aria-hidden="true" />
          Add server
        </SecondaryButton>
      </div>
      {isLoading ? (
        <div className={styles.list} aria-busy="true">
          <div className={styles.skeletonRow} />
        </div>
      ) : fusionServers.length === 0 ? (
        <div className={ui.emptyRow}>
          <p className={ui.emptyTitle}>No Fusion servers yet</p>
          <p className={ui.hint}>Add a server to get a key for the computer running Fusion 360. It picks up CAM jobs from your queue.</p>
        </div>
      ) : (
        <ul className={styles.list}>
          {fusionServers.map((server) => {
            const active = isServerActive(server.last_activity);
            return (
              <li key={server.id} className={styles.row}>
                <span className={styles.serverName}>{server.name}</span>
                <span className={active ? styles.active : styles.inactive}>
                  <span className={styles.dot} aria-hidden="true" />
                  {active ? "Online" : "Offline"}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  iconOnly
                  className={styles.remove}
                  aria-label={`Remove Fusion server ${server.name}`}
                  onClick={() => setPendingDelete(server)}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {modalOpen && (
        <SettingsDialog
          title="Add Fusion server"
          busy={isCreating}
          onClose={() => setModalOpen(false)}
          actions={
            <>
              <SecondaryButton onClick={() => setModalOpen(false)} disabled={isCreating}>Cancel</SecondaryButton>
              <PrimaryButton type="submit" form="new-fusion-server-form" loading={isCreating}>
                Create server key
              </PrimaryButton>
            </>
          }
        >
          <form id="new-fusion-server-form" className={ui.field} onSubmit={handleModalSubmit}>
            <label className={ui.label} htmlFor="fusion-server-name">Name</label>
            <input
              id="fusion-server-name"
              className={ui.input}
              type="text"
              name="name"
              placeholder="e.g. Shop CAM PC"
              minLength={3}
              required
            />
            {alertOpen && <p role="alert" className={ui.error}>{alertText}</p>}
          </form>
        </SettingsDialog>
      )}

      {clipboardModalOpen && (
        <SettingsDialog
          title="Copy the server key"
          onClose={() => setClipboardModalOpen(false)}
          actions={<PrimaryButton onClick={() => setClipboardModalOpen(false)}>Done</PrimaryButton>}
        >
          <p>Use this key on the computer running Fusion 360. Copy it now and store it somewhere safe.</p>
          <div className={ui.inline}>
            <input
              className={`${ui.input} mono`}
              readOnly
              aria-label="Fusion server key"
              value={generatedApiKey}
              onFocus={(e) => e.currentTarget.select()}
            />
            <SecondaryButton onClick={handleCopy}>
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copied ? "Copied" : "Copy"}
            </SecondaryButton>
          </div>
        </SettingsDialog>
      )}

      {pendingDelete && (
        <SettingsDialog
          title="Remove Fusion server?"
          onClose={() => setPendingDelete(null)}
          actions={
            <>
              <SecondaryButton onClick={() => setPendingDelete(null)}>Cancel</SecondaryButton>
              <DangerButton
                onClick={() => {
                  const id = pendingDelete.id;
                  setPendingDelete(null);
                  void deleteFusionServer(id);
                }}
              >
                Remove server
              </DangerButton>
            </>
          }
        >
          <p><strong>{pendingDelete.name}</strong> stops picking up jobs as soon as its key is removed.</p>
        </SettingsDialog>
      )}
    </section>
  );
}
