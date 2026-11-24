"use client";

import { NoTeam } from "@/components/ui/NoTeam";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { motion, AnimatePresence } from "framer-motion";
import styles from "./drafts.module.css";
import { useState, useEffect } from "react";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import { GhostButton, PrimaryButton, SecondaryButton } from "@/components/Buttons/Buttons";
import { Badge, Card, CardGrid, EmptyState, Page } from "@/components/ui/ui";
import { useRouter } from "next/navigation";
import { Draft, PendingCategory } from "@/app/types";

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
  if (!draft.epic) missing.push("Epic");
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
          <Badge accent={draft.type === "part"}>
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
          <div className={styles.progressBar} style={{ width: `${completeness}%` }} />
        </div>
        <p className={styles.progressText}>
          {missingFields.length > 0
            ? `Missing ${missingFields.join(", ").toLowerCase()}`
            : "Ready to upload"}
        </p>

        <div className={styles.cardActions}>
          <SecondaryButton onClick={onResume} disabled={isDeleting}>
            Resume
          </SecondaryButton>
          <GhostButton onClick={onDelete} disabled={isDeleting}>
            Delete
          </GhostButton>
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
        if (res.ok && mounted) {
          setDrafts(await res.json());
        }
      } catch (err) {
        console.error("Failed to load drafts:", err);
      } finally {
        if (mounted) setIsLoading(false);
      }
    }

    loadDrafts();
    return () => { mounted = false; };
  }, [team]);

  async function handleDelete(draftId: number) {
    setDeletingIds(prev => new Set([...prev, draftId]));
    try {
      const res = await fetch(`/api/drafts/${draftId}`, { method: "DELETE" });
      if (res.ok) {
        setDrafts(prev => prev.filter(d => d.id !== draftId));
        notifyDraftCountChange?.();
      }
    } catch (err) {
      console.error("Failed to delete draft:", err);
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
          <PrimaryButton onClick={() => router.push("/dashboard/upload")}>
            New upload
          </PrimaryButton>
        ) : undefined
      }
    >
      {drafts.length === 0 ? (
        <EmptyState title="No drafts yet">
          <PrimaryButton onClick={() => router.push("/dashboard/upload")}>
            New upload
          </PrimaryButton>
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
