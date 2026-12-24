/** How long running CAM jobs should take, from how long the team's earlier ones took (lib/nesting/eta.ts). */
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { Transaction } from "../db";
import { Jobs } from "../db/schema/cam";
import { expectedSeconds, type CamEta } from "@/lib/nesting/eta";
import { LEASE_MS } from "./jobClaims";

const HEARTBEAT_S = 20;
const claim = (field: "started_at" | "finished_at" | "expires_at") => sql`(${Jobs.payload}->'_claim'->>${sql.raw(`'${field}'`)})::float8 / 1000`;
// Jobs from before the run time was recorded: the lease was renewed every 20 s
// while they ran, so the last renewal says how many whole beats they took.
const leaseSeconds = sql`${claim("expires_at")} - ${sql.raw(String(LEASE_MS / 1000))} - extract(epoch from ${Jobs.created_at}::timestamptz)`;
const beats = sql.raw(String(HEARTBEAT_S));
const runSeconds = sql<number>`coalesce(${claim("finished_at")} - ${claim("started_at")}, floor((${leaseSeconds}) / ${beats}) * ${beats} + ${beats} / 2.0)::float8`;
const target = sql<number | null>`coalesce(${Jobs.payload}->>'plate_id', ${Jobs.payload}->>'box_tube_id')::int`;
const parts = sql<number>`coalesce(jsonb_array_length(${Jobs.payload}->'arrangement'->'placements'), 0)::int`;

const MIN_OWN_JOBS = 3;

/** The estimate for each of these unfinished jobs, by job id. All must be of one kind and team. */
export async function camEtas(tx: Transaction, teamId: number, kind: "plate:cam" | "box_tube", jobIds: number[]): Promise<Map<number, CamEta>> {
  if (!jobIds.length) return new Map();
  const recent = (team: boolean) =>
    tx
      .select({ id: Jobs.id, target, parts, seconds: runSeconds })
      .from(Jobs)
      .where(
        and(
          eq(Jobs.kind, kind),
          isNotNull(Jobs.response),
          sql`not (${Jobs.response} ? 'error')`,
          sql`${Jobs.payload} ? '_claim'`,
          team ? eq(Jobs.team_id, teamId) : undefined,
        ),
      )
      .orderBy(desc(Jobs.id))
      .limit(30);
  const own = await recent(true);
  const history = own.length >= MIN_OWN_JOBS ? own : await recent(false);
  const running = await tx
    .select({ id: Jobs.id, target, parts, claimed_by: Jobs.claimed_by, started: sql<number | null>`(${Jobs.payload}->'_claim'->>'started_at')::float8`, age: sql<number>`extract(epoch from (localtimestamp - ${Jobs.created_at}))::float8` })
    .from(Jobs)
    .where(inArray(Jobs.id, jobIds));
  const now = Date.now();
  return new Map(
    running.map((job) => [
      job.id,
      {
        // Only earlier jobs, so an estimate doesn't change while its job runs.
        expected: expectedSeconds(kind === "box_tube" ? "tube" : "plate", job, history.filter((h) => h.id < job.id)),
        elapsed: job.claimed_by ? Math.max(0, job.started ? (now - job.started) / 1000 : job.age) : 0,
      },
    ]),
  );
}
