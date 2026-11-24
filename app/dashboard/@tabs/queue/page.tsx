"use client";

import { NoTeam } from "@/components/ui/NoTeam";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { Reorder } from "framer-motion";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import { GripVertical, Trash2 } from "lucide-react";
import { GhostButton, PrimaryButton } from "@/components/Buttons/Buttons";
import { Card, Page } from "@/components/ui/ui";

const kindLabel = (kind: PlatesJobKind): string => (kind === "cam" ? "CAM" : "arrange");
import styles from "./queue.module.css";

type ApiPartCategory = {
  id: number;
  material: string;
  thickness: number;
};

type ApiPlate = {
  id: number;
  name: string;
  width: number;
  length: number;
  true_depth: number;
};

type PlatesJobKind = "arrange" | "cam";
type PlatesJobStatus = "pending" | "in progress" | "completed";

type ApiPlateJob = {
  id: number;
  kind: PlatesJobKind;
  status: PlatesJobStatus;
  queue_position: number;
  created_at?: string;
  payload?: Record<string, unknown>;
};

type QueueItem = {
  id: number;
  kind: PlatesJobKind;
  status: PlatesJobStatus;
  queue_position: number;
  created_at?: string;
  payload: Record<string, unknown>;
  plateId: number;
  plateName: string;
  material: string;
  thickness: number;
  machineId?: number;
  toolId?: number;
};

type IdName = { id: number; name: string };

function idsEqual(a: Array<{ id: number }>, b: number[]) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i]) return false;
  }
  return true;
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

export default function QueueTab() {
  const { team, teamsLoaded } = useDashboardEvents();
  const teamId = team?.id;

  const [isLoading, setIsLoading] = useState(true);
  const [isApplying, setIsApplying] = useState<PlatesJobKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [arrangeQueue, setArrangeQueue] = useState<QueueItem[]>([]);
  const [camQueue, setCamQueue] = useState<QueueItem[]>([]);
  const [arrangeOriginalIds, setArrangeOriginalIds] = useState<number[]>([]);
  const [camOriginalIds, setCamOriginalIds] = useState<number[]>([]);
  const [camOriginalQueue, setCamOriginalQueue] = useState<QueueItem[]>([]);

  const [machinesById, setMachinesById] = useState<Record<number, string>>({});
  const [toolsById, setToolsById] = useState<Record<number, string>>({});

  const arrangeDirty = useMemo(
    () => !idsEqual(arrangeQueue, arrangeOriginalIds),
    [arrangeQueue, arrangeOriginalIds]
  );
  const camDirty = useMemo(
    () => !idsEqual(camQueue, camOriginalIds),
    [camQueue, camOriginalIds]
  );

  const loadQueues = useCallback(async (currentTeamId: number, signal?: AbortSignal) => {
    setError(null);
    setNotice(null);
    setIsLoading(true);

    const [categories, machines, tools] = await Promise.all([
      fetchJson<ApiPartCategory[]>(`/api/teams/${currentTeamId}/pc`, signal),
      fetchJson<IdName[]>(`/api/teams/${currentTeamId}/machines`, signal).catch(
        () => []
      ),
      fetchJson<IdName[]>(`/api/teams/${currentTeamId}/tools`, signal).catch(
        () => []
      ),
    ]);

    setMachinesById(Object.fromEntries(machines.map((m) => [m.id, m.name])));
    setToolsById(Object.fromEntries(tools.map((t) => [t.id, t.name])));

    const platesByCategory = await Promise.all(
      categories.map(async (category) => {
        const plates = await fetchJson<ApiPlate[]>(
          `/api/pc/${category.id}/plates`,
          signal
        ).catch(() => []);
        return plates.map((plate) => ({ plate, category }));
      })
    );

    const plateRows = platesByCategory.flat();

    const jobsByPlate = await Promise.all(
      plateRows.map(async ({ plate, category }) => {
        const jobs = await fetchJson<ApiPlateJob[]>(
          `/api/plates/${plate.id}/jobs`,
          signal
        ).catch(() => []);

        return jobs.map((job) => {
          const payload = job.payload ?? {};
          const machineId =
            typeof payload.machine_id === "number"
              ? (payload.machine_id as number)
              : undefined;
          const toolId =
            typeof payload.tool_id === "number"
              ? (payload.tool_id as number)
              : undefined;

          return {
            id: job.id,
            kind: job.kind,
            status: job.status,
            queue_position: job.queue_position,
            created_at: job.created_at,
            payload,
            plateId: plate.id,
            plateName: plate.name,
            material: category.material,
            thickness: category.thickness,
            machineId,
            toolId,
          } satisfies QueueItem;
        });
      })
    );

    const allJobs = jobsByPlate.flat();
    const nextArrange = allJobs
      .filter((j) => j.kind === "arrange" && j.status === "pending")
      .sort((a, b) => a.queue_position - b.queue_position);
    const nextCam = allJobs
      .filter((j) => j.kind === "cam" && j.status === "pending")
      .sort((a, b) => a.queue_position - b.queue_position);

    setArrangeQueue(nextArrange);
    setCamQueue(nextCam);
    setArrangeOriginalIds(nextArrange.map((j) => j.id));
    setCamOriginalIds(nextCam.map((j) => j.id));
    setCamOriginalQueue(nextCam);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    if (!teamId) {
      setArrangeQueue([]);
      setCamQueue([]);
      setArrangeOriginalIds([]);
      setCamOriginalIds([]);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    loadQueues(teamId, controller.signal).catch((err) => {
      if (err instanceof DOMException && err.name === "AbortError") return;
      console.error("Failed to load queues:", err);
      setError("Failed to load queues");
      setIsLoading(false);
    });
    return () => controller.abort();
  }, [loadQueues, teamId]);

  async function applyQueue(kind: PlatesJobKind) {
    if (!teamId) return;
    setError(null);
    setNotice(null);

    const items = kind === "arrange" ? arrangeQueue : camQueue;
    if (items.length === 0) {
      setNotice(`No pending ${kindLabel(kind)} jobs to reorder.`);
      return;
    }
    if (kind === "arrange" && !arrangeDirty) {
      setNotice("Arrange queue order is unchanged.");
      return;
    }
    if (kind === "cam" && !camDirty) {
      setNotice("CAM queue order is unchanged.");
      return;
    }

    const confirmed = window.confirm(
      `Apply the new ${kindLabel(kind)} order?\n\nPending ${kindLabel(kind)} jobs are requeued in the order shown.`
    );
    if (!confirmed) return;

    setIsApplying(kind);

    const skipped: number[] = [];

    try {
      for (const job of items) {
        const payloadPlateId =
          typeof job.payload.plate_id === "number"
            ? (job.payload.plate_id as number)
            : undefined;
        const plateId = payloadPlateId ?? job.plateId;

        const latestJobs = await fetchJson<ApiPlateJob[]>(
          `/api/plates/${plateId}/jobs`
        ).catch(() => null);

        const latest = latestJobs?.find((j) => j.id === job.id);
        if (!latest || latest.status !== "pending" || latest.kind !== kind) {
          skipped.push(job.id);
          continue;
        }

        const deleteRes = await fetch(`/api/jobs/${job.id}`, {
          method: "DELETE",
        });
        if (!deleteRes.ok) {
          throw new Error(
            `Failed to delete job ${job.id} (${deleteRes.status})`
          );
        }

        let body:
          | { type: "arrange" }
          | { type: "cam"; machine_id: number; tool_id: number };
        if (kind === "arrange") {
          body = { type: "arrange" };
        } else {
          if (typeof job.machineId !== "number") {
            throw new Error(`Missing machine_id for CAM job ${job.id}`);
          }
          if (typeof job.toolId !== "number") {
            throw new Error(`Missing tool_id for CAM job ${job.id}`);
          }
          body = { type: "cam", machine_id: job.machineId, tool_id: job.toolId };
        }

        const createRes = await fetch(`/api/plates/${plateId}/jobs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!createRes.ok) {
          throw new Error(
            `Failed to recreate job ${job.id} (${createRes.status})`
          );
        }

        await new Promise((r) => setTimeout(r, 25));
      }

      await loadQueues(teamId);
      if (skipped.length > 0) {
        setNotice(
          `Requeued ${kindLabel(kind)} jobs. Skipped ${skipped.length} that ${skipped.length === 1 ? "was" : "were"} no longer pending.`
        );
      } else {
        setNotice(`Requeued ${kindLabel(kind)} jobs.`);
      }
    } catch (err) {
      console.error("Failed to apply queue:", err);
      setError(err instanceof Error ? `Could not reorder the queue: ${err.message}` : "Could not reorder the queue. Refresh and try again.");
      await loadQueues(teamId).catch(() => null);
    } finally {
      setIsApplying(null);
    }
  }

  async function handleDelete(job: QueueItem) {
    if (!teamId) return;
    if (job.kind === "arrange") {
      setIsApplying("arrange");
      try {
        const res = await fetch(`/api/jobs/${job.id}`, { method: "DELETE" });
        if (!res.ok) {
          throw new Error(`Failed to delete job ${job.id} (${res.status})`);
        }
        await loadQueues(teamId);
        setNotice(`Deleted arrange job #${job.id}.`);
      } catch (err) {
        console.error("Failed to delete arrange job:", err);
        setError(
          err instanceof Error ? err.message : "Failed to delete arrange job"
        );
      } finally {
        setIsApplying(null);
      }
      return;
    }

    setCamQueue(camOriginalQueue);
    setNotice("CAM queue reset to its previous state.");
  }

  if (!teamId && teamsLoaded) return <NoTeam />;
  if (!teamId || isLoading) return <PageSkeleton />;

  const describeCam = (job: QueueItem) => {
    const parts = [`Job #${job.id}`];
    if (job.machineId) parts.push(machinesById[job.machineId] ?? String(job.machineId));
    if (job.toolId) parts.push(toolsById[job.toolId] ?? String(job.toolId));
    return parts.join(" \u00b7 ");
  };

  return (
    <Page title="Queue">
      {error ? <div className={styles.bannerError}>{error}</div> : null}
      {notice ? <div className={styles.bannerNotice}>{notice}</div> : null}
      <div className={styles.grid}>
        <QueuePanel
          title="Arrange"
          items={arrangeQueue}
          onReorder={setArrangeQueue}
          onApply={() => applyQueue("arrange")}
          applying={isApplying === "arrange"}
          disabled={Boolean(isApplying)}
          dirty={arrangeDirty}
          onDelete={handleDelete}
          describe={(job) => `Job #${job.id}`}
          deleteLabel="Delete arrange job"
        />
        <QueuePanel
          title="CAM"
          items={camQueue}
          onReorder={setCamQueue}
          onApply={() => applyQueue("cam")}
          applying={isApplying === "cam"}
          disabled={Boolean(isApplying)}
          dirty={camDirty}
          onDelete={handleDelete}
          describe={describeCam}
          deleteLabel="Delete CAM job"
        />
      </div>
    </Page>
  );
}

interface QueuePanelProps {
  title: string;
  items: QueueItem[];
  onReorder: (items: QueueItem[]) => void;
  onApply: () => void;
  applying: boolean;
  disabled: boolean;
  dirty: boolean;
  onDelete: (job: QueueItem) => void;
  describe: (job: QueueItem) => string;
  deleteLabel: string;
}

function QueuePanel({
  title,
  items,
  onReorder,
  onApply,
  applying,
  disabled,
  dirty,
  onDelete,
  describe,
  deleteLabel,
}: QueuePanelProps) {
  return (
    <Card className={styles.panel}>
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>{title}</h2>
          {items.length > 0 ? <div className={`${styles.panelMeta} num`}>{items.length} pending</div> : null}
        </div>
        {dirty || applying ? (
          <PrimaryButton size="sm" onClick={onApply} disabled={disabled} loading={applying}>
            {applying ? "Applying\u2026" : "Apply order"}
          </PrimaryButton>
        ) : null}
      </div>
      {items.length === 0 ? (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>Nothing pending</p>
          <p>{title === "CAM" ? "Plates you send to CAM wait here until a Fusion server picks them up." : "Plates you arrange wait here until a runner lays out the parts."}</p>
        </div>
      ) : (
        <Reorder.Group axis="y" values={items} onReorder={onReorder} className={styles.list}>
          {items.map((job, index) => (
            <Reorder.Item key={job.id} value={job} className={styles.item}>
              <GripVertical size={16} className={styles.dragHandle} aria-hidden />
              <span className={`${styles.itemIndex} num`}>{index + 1}</span>
              <div className={styles.itemMain}>
                <div className={styles.itemTitle}>
                  {job.plateName} &middot; {job.material}{" "}
                  <span className="num">{job.thickness} in</span>
                </div>
                <div className={styles.itemSub}>{describe(job)}</div>
              </div>
              <GhostButton
                size="sm"
                iconOnly
                onClick={() => onDelete(job)}
                disabled={disabled}
                aria-label={`${deleteLabel} #${job.id}`}
                title="Delete job"
              >
                <Trash2 aria-hidden />
              </GhostButton>
            </Reorder.Item>
          ))}
        </Reorder.Group>
      )}
    </Card>
  );
}
