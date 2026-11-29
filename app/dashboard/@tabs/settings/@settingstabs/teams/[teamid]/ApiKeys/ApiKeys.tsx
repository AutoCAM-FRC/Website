"use client";

import { Button, DangerButton, PrimaryButton, SecondaryButton } from "@/components/Buttons/Buttons";
import { Check, Copy, ExternalLink, Plus, Trash2 } from "lucide-react";
import ui from "../../../../settings.module.css";
import { SettingsDialog } from "../../../../SettingsDialog";
import styles from "./apikeys.module.css";
import type { ApiKey } from "@/app/types";
import {
  Dispatch,
  ReactNode,
  SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import Image from "next/image";
import { useParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { Alert } from "@/components/Auth/AuthVisuals";
import { ScopeEnum } from "@/lib/scopes";
import trpcClient from '@/lib/trpc/client';

const scopes = ScopeEnum.options;

export function Modal({
  children,
  open,
}: {
  children: ReactNode;
  open: boolean;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          id={styles.newApiKeyModal}
          initial={{ y: 50, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default function ApiKeysPage() {
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { teamid } = useParams();
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [selectedOpen, setSelectedOpen] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);
  const [updates, setUpdates] = useState(true);
  const [generatedapikey, setGeneratedapikey] = useState("");
  const teamDbId = Number(Array.isArray(teamid) ? teamid[0] : teamid);
  const [copied, setCopied] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ApiKey | null>(null);
  const copyTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Cleanup timeout on unmount to prevent memory leak
  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) {
        clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  const handleCopy = useCallback(() => {
    void navigator.clipboard.writeText(generatedapikey);
    setCopied(true);
    if (copyTimeoutRef.current) {
      clearTimeout(copyTimeoutRef.current);
    }
    copyTimeoutRef.current = setTimeout(() => setCopied(false), 2000);
  }, [generatedapikey]);

  useEffect(() => {
    if (!Number.isFinite(teamDbId)) return;
    let mounted = true;
    setIsLoading(true);
    async function loadApiKeys() {
      try {
        const data = await trpcClient.teams.keys.get.query(teamDbId);
        if (mounted) {
          // Filter out fusion server keys - they're shown in a separate section
          setApiKeys(data.filter((key) => !key.is_fusion_server));
        }
      } catch (error) {
        console.error("Error loading API keys:", error);
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    }
    loadApiKeys();
    return () => {
      mounted = false;
    };
  }, [teamDbId, updates]);
  useEffect(() => {
    if (modalOpen === false) {
      setSelectedScopes([]);
      setAlertOpen(false);
      setSelectedOpen(false);
    }
  }, [modalOpen]);
  useEffect(() => {
    if (selectedScopes.length > 0) {
      setAlertOpen(false);
    }
  }, [selectedScopes]);
  const [clipboardModalOpen, setClipboardModalOpen] = useState(false);
  const [alertText, setAlertText] = useState("");
  async function handleModalSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSelectedOpen(false);
    const formData = new FormData(e.currentTarget);
    const name = formData.get("name");
    if (!Number.isFinite(teamDbId)) return;
    if (selectedScopes.length === 0) {
      setAlertText("Choose at least one scope.");
      setAlertOpen(true);
      return;
    }
    setIsCreating(true);
    try {
      const token = await trpcClient.teams.keys.create.mutate({
        name: name as string,
        scopes: selectedScopes,
        team_id: teamDbId
      });
      setModalOpen(false);
      setUpdates(!updates);
      setGeneratedapikey(token);
      setClipboardModalOpen(true);
    } catch (err) {
      console.error("Error creating API key:", err);
      setAlertText("A key with that name already exists. Choose another name.");
      setAlertOpen(true);
    } finally {
      setIsCreating(false);
    }
  }
  useEffect(() => {
    if (clipboardModalOpen === false) {
      setGeneratedapikey("");
    }
  }, [clipboardModalOpen]);

  async function deleteApiKey(apiKeyId: number) {
    if (apiKeyId == undefined) {
      return;
    }
    try {
      await trpcClient.teams.keys.delete.mutate(apiKeyId);
      setUpdates((value) => !value);
    } catch (err) {
      console.error("Error deleting API key:", err);
    }
  }

  return (
    <section className={ui.section}>
      <div className={ui.sectionHead}>
        <div className={ui.sectionTitleRow}>
          <h2 className={ui.sectionTitle}>API keys</h2>
          <a href="/api/docs" target="_blank" rel="noopener noreferrer" className={styles.docsLink}>
            API docs
            <ExternalLink aria-hidden="true" />
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        </div>
        <SecondaryButton size="sm" onClick={() => setModalOpen(true)}>
          <Plus aria-hidden="true" />
          Add key
        </SecondaryButton>
      </div>
      {isLoading ? (
        <div className={styles.list} aria-busy="true">
          <div className={styles.skeletonRow} />
        </div>
      ) : apiKeys.length === 0 ? (
        <div className={ui.emptyRow}>
          <p className={ui.emptyTitle}>No API keys yet</p>
          <p className={ui.hint}>Create a key to let scripts and tools call the AutoCAM API for this team.</p>
        </div>
      ) : (
        <ul className={styles.list}>
          {apiKeys.map((apiKey) => {
            const scopeText = apiKey.scopes?.join(", ") ?? "";
            return (
              <li key={apiKey.id} className={styles.row}>
                <span className={styles.keyName}>{apiKey.name}</span>
                <span className={styles.scopes} title={scopeText}>{scopeText || "No scopes"}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  iconOnly
                  className={styles.remove}
                  aria-label={`Delete API key ${apiKey.name}`}
                  onClick={() => setPendingDelete(apiKey)}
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
          title="New API key"
          onClose={() => setModalOpen(false)}
          busy={isCreating}
          actions={
            <>
              <SecondaryButton onClick={() => setModalOpen(false)} disabled={isCreating}>Cancel</SecondaryButton>
              <PrimaryButton type="submit" form="new-api-key-form" loading={isCreating}>
                Create key
              </PrimaryButton>
            </>
          }
        >
          <form id="new-api-key-form" className={styles.form} onSubmit={handleModalSubmit}>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="api-key-name">Name</label>
              <input
                id="api-key-name"
                className={ui.input}
                type="text"
                name="name"
                placeholder="e.g. Shop laptop script"
                minLength={3}
                required
              />
            </div>
            <fieldset className={styles.scopeSet}>
              <legend className={ui.label}>Scopes</legend>
              <div className={styles.scopeGrid}>
                {scopes.map((scope) => (
                  <label key={scope} className={styles.scope}>
                    <input
                      type="checkbox"
                      checked={selectedScopes.includes(scope)}
                      onChange={() =>
                        setSelectedScopes((prev) =>
                          prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
                        )
                      }
                    />
                    <span>{scope}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            {alertOpen && <p role="alert" className={ui.error}>{alertText}</p>}
          </form>
        </SettingsDialog>
      )}

      {clipboardModalOpen && (
        <SettingsDialog
          title="Copy your API key"
          onClose={() => setClipboardModalOpen(false)}
          actions={<PrimaryButton onClick={() => setClipboardModalOpen(false)}>Done</PrimaryButton>}
        >
          <p>Copy it now and store it somewhere safe.</p>
          <div className={ui.inline}>
            <input
              className={`${ui.input} mono`}
              readOnly
              aria-label="New API key"
              value={generatedapikey}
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
          title="Delete API key?"
          onClose={() => setPendingDelete(null)}
          actions={
            <>
              <SecondaryButton onClick={() => setPendingDelete(null)}>Cancel</SecondaryButton>
              <DangerButton
                onClick={() => {
                  const id = pendingDelete.id;
                  setPendingDelete(null);
                  void deleteApiKey(id);
                }}
              >
                Delete key
              </DangerButton>
            </>
          }
        >
          <p>Anything using <strong>{pendingDelete.name}</strong> will stop working.</p>
        </SettingsDialog>
      )}
    </section>
  );
}

export function ErrorModal({
  open,
  setOpen,
}: {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
}) {
  return (
    <Modal open={open}>
      <form id={styles.modalContent}>
        <div className={styles.modalHeader}>
          <div id={styles.headerImage}>
            <Image
              src="/auth/Error.svg"
              width={2000}
              height={2000}
              alt="error"
              className={styles.nameIcon}
            />
          </div>
          <div id={styles.modalErrorTitle}>
            <h1 id={styles.errorTitle}>OOPS!</h1>
            <span>Looks like we had a problem</span>
          </div>
        </div>
        <hr className={styles.divider} />
        <div id={styles.inputContainer}>
          <span>
            Check your internet connection, reload, and try again. I&apos;m sorry for
            the inconvenience!{" "}
          </span>
        </div>
        <button
          id={styles.modalClose}
          type="button"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
        <Image
          src="/auth/Close.svg"
          width={2000}
          height={2000}
          alt="logo"
          onClick={() => setOpen(false)}
          className={styles.closeIcon}
        />
      </form>
    </Modal>
  );
}
