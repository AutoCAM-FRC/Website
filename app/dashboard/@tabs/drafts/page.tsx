"use client";

import { NoTeam } from "@/components/ui/NoTeam";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { motion, AnimatePresence } from "framer-motion";
import styles from "./drafts.module.css";
import { useState, useEffect } from "react";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import { Button, DangerButton, LinkButton, SecondaryButton } from "@/components/Buttons/Buttons";
import { Badge, Card, CardGrid, EmptyState, Page } from "@/components/ui/ui";
import { useRouter } from "next/navigation";
import { Draft } from "@/app/types";

function formatRelativeTime(date: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);

  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function calculateCompleteness(draft: Draft): number {
  const requiredFields = ["name", "epic", "ticket", "quantity", "has_file"];
  if (draft.type === "part") {
    requiredFields.push("category");
  }

  let completed = 0;
  if (draft.name) completed++;
  if (draft.epic) completed++;
  if (draft.ticket) completed++;
  if (draft.quantity) completed++;
  if (draft.has_file) completed++;
  if (draft.type === "part" && (draft.category_id || draft.pending_category)) completed++;

  return Math.round((completed / requiredFields.length) * 100);
}

function getMissingFields(draft: Draft): string[] {
  const missing: string[] = [];
  if (!draft.name) missing.push("Name");
  if (!draft.epic) missing.push("Subsystem");
  if (!draft.ticket) missing.push("Ticket");
  if (!draft.quantity) missing.push("Quantity");
  if (!draft.has_file) missing.push("File");
  if (draft.type === "part" && !draft.category_id && !draft.pending_category) {
    missing.push("Category");
  }
  return missing;
}

function DraftCard({
  draft,
  delay,
  onResume,
  onDelete,
  isDeleting
}: {
  draft: Draft;
  delay: number;
  onResume: () => void;
  onDelete: () => void;
  isDeleting: boolean;
}) {
  const completeness = calculateCompleteness(draft);
  const missingFields = getMissingFields(draft);
  const complete = missingFields.length === 0;
  const [confirming, setConfirming] = useState(false);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ delay, duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
    >
      <Card className={styles.draftCard}>
        <div className={styles.cardHeader}>
          <Badge>
            {draft.type === "part" ? "Part" : "Box tube"}
          </Badge>
          <span className={styles.draftDate}>
            {formatRelativeTime(new Date(draft.updated_at))}
          </span>
        </div>

        <h3 className={styles.draftName}>{draft.name || "Untitled draft"}</h3>

        <div className={`${styles.draftMeta} num`}>
          {draft.epic && <span>{draft.epic}</span>}
          {draft.ticket && <span>{draft.ticket}</span>}
          {draft.quantity ? <span>&times;{draft.quantity}</span> : null}
        </div>

        <div
          className={styles.progressContainer}
          role="progressbar"
          aria-valuenow={completeness}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Draft completeness"
        >
          <div
            className={`${styles.progressBar} ${complete ? styles.progressComplete : ""}`}
            style={{ width: `${completeness}%` }}
          />
        </div>
        <p className={styles.progressText}>
          {complete
            ? "All fields filled in. Not uploaded yet."
            : `Missing ${missingFields.join(", ").toLowerCase()}`}
        </p>

        <div className={styles.cardActions}>
          {confirming ? (
            <>
              <span className={styles.confirmText} role="status">Delete this draft?</span>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} disabled={isDeleting}>
                Keep
              </Button>
              <DangerButton size="sm" onClick={onDelete} loading={isDeleting}>
                Delete
              </DangerButton>
            </>
          ) : (
            <>
              <SecondaryButton size="sm" onClick={onResume} disabled={isDeleting}>
                {complete ? "Resume and upload" : "Resume"}
              </SecondaryButton>
              <DangerButton size="sm" onClick={() => setConfirming(true)} disabled={isDeleting}>
                Delete
              </DangerButton>
            </>
          )}
        </div>
      </Card>
    </motion.div>
  );
}

export default function DraftsPage() {
  const { team, teamsLoaded, notifyDraftCountChange } = useDashboardEvents();
  const router = useRouter();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [deletingIds, setDeletingIds] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!team) {
      setDrafts([]);
      setIsLoading(false);
      return;
    }

    const teamId = team.id;
    let mounted = true;

    async function loadDrafts() {
      setIsLoading(true);
      try {
        const res = await fetch(`/api/teams/${teamId}/drafts`);
        if (!mounted) return;
        if (res.ok) {
          setDrafts(await res.json());
        } else {
          setError("Drafts could not be loaded. Refresh the page to try again.");
        }
      } catch (err) {
        console.error("Failed to load drafts:", err);
        if (mounted) setError("Drafts could not be loaded. Check your connection and refresh.");
      } finally {
        if (mounted) setIsLoading(false);
      }
    }

    loadDrafts();
    return () => { mounted = false; };
  }, [team]);

  async function handleDelete(draftId: number) {
    setDeletingIds(prev => new Set([...prev, draftId]));
    setError(null);
    try {
      const res = await fetch(`/api/drafts/${draftId}`, { method: "DELETE" });
      if (res.ok) {
        setDrafts(prev => prev.filter(d => d.id !== draftId));
        notifyDraftCountChange?.();
      } else {
        const problem = await res.json().catch(() => null);
        setError(problem?.message ?? "The draft could not be deleted. Try again.");
      }
    } catch (err) {
      console.error("Failed to delete draft:", err);
      setError("The draft could not be deleted. Check your connection and try again.");
    } finally {
      setDeletingIds(prev => {
        const next = new Set(prev);
        next.delete(draftId);
        return next;
      });
    }
  }

  function handleResume(draft: Draft) {
    router.push(`/dashboard/upload?draft=${draft.id}`);
  }

  if (!team && teamsLoaded) {
    return <NoTeam />;
  }
  if (!team || isLoading) return <PageSkeleton />;

  return (
    <Page
      title="Drafts"
      actions={
        drafts.length > 0 ? (
          <LinkButton variant="primary" href="/dashboard/upload">
            New upload
          </LinkButton>
        ) : undefined
      }
    >
      {error && <p className={styles.error} role="alert">{error}</p>}
      {drafts.length === 0 ? (
        <EmptyState title="No drafts yet">
          <p className={styles.emptyText}>Uploads you start save here automatically until you finish them.</p>
          <LinkButton variant="primary" href="/dashboard/upload">
            New upload
          </LinkButton>
        </EmptyState>
      ) : (
        <CardGrid>
          <AnimatePresence mode="popLayout">
            {drafts.map((draft, index) => (
              <DraftCard
                key={draft.id}
                draft={draft}
                delay={Math.min(index, 8) * 0.04}
                onResume={() => handleResume(draft)}
                onDelete={() => handleDelete(draft.id)}
                isDeleting={deletingIds.has(draft.id)}
              />
            ))}
          </AnimatePresence>
        </CardGrid>
      )}
    </Page>
  );
}
