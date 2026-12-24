import { tutorialResultReady } from '@/lib/tutorial/cachedDemo';
import { DemoGuests } from '@/lib/db/schema/guest';
import { PracticeWorkspaces } from "../db/schema/tutorial";
import { hasDownloadableResult } from "../jobResult";
import { randomUUID } from "node:crypto";
import { Arrangement } from "./jobValidation";
import { LEASE_MS, claimFrom, expired, ownsClaim } from "./jobClaims";
import { and, asc, eq, getTableColumns, isNull, isNotNull, sql } from "drizzle-orm";
import { JobKind, Jobs, PlateJobs } from "../db/schema/cam";
import { TeamKeys } from "../db/schema/entities";
import zod, { ZodType } from "zod";
import { createSelectSchema } from "drizzle-zod";
import { client } from "../aws";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { scopeNames as scopes } from "../scopes";
import { teamIdFromDigest } from "../auth/server";
import { Transaction } from "../db";
import { routeFactory, routeResponse, parseSchema, checkUserTeam, parseFormData } from "./common";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const RequestSchema = createSelectSchema(Jobs).pick({ id: true, kind: true, payload: true });
export const Job = createSelectSchema(Jobs).extend({
  queue_position: zod.number().nullable()
}).omit({ team_id: true }).transform(({ queue_position, ...x }) => {
  let status = "pending";
  if (x.claimed_by) status = "in progress";
  if (x.response !== null) status = tutorialResultReady(x.payload) ? "completed" : "in progress";
  if (queue_position === null) return { ...x, status };
  return { ...x, status, queue_position };
}).openapi("Job");

const SuccessJobResponse = zod.object({
  file: zod.instanceof(File).refine(file=>file.size>0 && file.size<=100*1024*1024,"Result file must contain between 1 byte and 100 MiB"),
  data: zod.strictObject({ arrangement: Arrangement })
})

const CamSuccessJobResponse = zod.object({
  file: zod.instanceof(File).refine(file=>file.size>0 && file.size<=100*1024*1024,"Result file must contain between 1 byte and 100 MiB"),
  data: zod.strictObject({
    total_machining_time: zod.number().nonnegative().optional(),
    review_required: zod.literal(true),
    program_count: zod.number().int().positive()
  })
})

const ErrorJobResponse = zod.object({
  data: zod.object({
    error: zod.string()
  })
});

const PartQuantitySchema = zod.object({
  part_id: zod.number(),
  quantity: zod.number()
});

const JobResponses = {
  "box_tube": zod.union([CamSuccessJobResponse, ErrorJobResponse]),
  "plate:cam": zod.union([CamSuccessJobResponse, ErrorJobResponse]),
  "plate:arrange": zod.union([SuccessJobResponse, ErrorJobResponse.extend({
    data: ErrorJobResponse.shape.data.extend({
      excess_parts: zod.array(PartQuantitySchema),
      oversized_parts: zod.array(PartQuantitySchema).optional()
    })
  })])
} as const satisfies Record<(typeof JobKind.enumValues)[number], ZodType>;

export function queuePositionSubquery(tx: Transaction) {
  const subquery = tx.select({
    id: Jobs.id,
    queue_position: sql<number>`ROW_NUMBER() OVER (
      PARTITION BY ${Jobs.team_id}
      ORDER BY ${Jobs.created_at} ASC
    )`.mapWith(Number).as("queue_position")
  }).from(Jobs).where(isNull(Jobs.claimed_by)).as('queue_position');
  return tx.select({
    ...getTableColumns(Jobs),
    queue_position: subquery.queue_position
  }).from(Jobs).leftJoin(subquery, eq(Jobs.id, subquery.id)).as("job");
}

export const SingleGET = routeFactory(async (req, authType, tx, id) => {
  if (!id) return routeResponse(422);
  const subquery = queuePositionSubquery(tx);
  const jobs = await tx.select()
    .from(subquery)
    .where(eq(subquery.id, id));
  if (jobs.length === 0) return routeResponse(404);
  const [job] = jobs;
  await checkUserTeam(tx, authType, job.team_id);
  return routeResponse(200, {
    // FIXME: Move file into schema and move parseJsonBody up a level
    ...await parseSchema(job, Job),
    ...((job.payload as Record<string,unknown>)._recorded_tutorial ? {file:(job.payload as Record<string,unknown>)._tutorial_fixture==='multi-part' ? (job.kind === "plate:arrange" ? "/demo-assets/multi-part-arrangement.png" : "/demo-assets/multi-part-review.zip") : job.kind === "plate:arrange" ? "/demo-assets/battery-plate-arrangement.png" : "/demo-assets/battery-plate-review.zip"} : hasDownloadableResult(job) ? { file: await getSignedUrl(client, new GetObjectCommand({
      Bucket: process.env.AUTOCAM_BUCKET,
      Key: `teams/${job.team_id}/jobs/${id}`
    }), { expiresIn: 120 }) } : {})
  })
}, { user: { emailVerified: true }, apiKey: { scopes: [scopes.jobs.read] } });

async function sweepExpired(tx: Transaction, teamId:number) {
  const active=await tx.select().from(Jobs).where(and(eq(Jobs.team_id,teamId),isNotNull(Jobs.claimed_by),isNull(Jobs.response))).for('update',{skipLocked:true});
  for(const job of active) if(expired(job)) await tx.update(Jobs).set({response:{error:'Runner stopped responding. Review the previous attempt, then retry this job.'}}).where(eq(Jobs.id,job.id));
}

export const Request = routeFactory(async (req, authType, tx) => {
  if (!authType.keyDigest) return routeResponse(401);
  const teamId = await teamIdFromDigest(tx, authType);
  await tx.select().from(TeamKeys).where(eq(TeamKeys.digest,authType.keyDigest)).for('update');
  await sweepExpired(tx,teamId);
  const runnerKey=await tx.query.TeamKeys.findFirst({where:eq(TeamKeys.digest,authType.keyDigest)});
  const hosted=runnerKey?.id===Number(process.env.AUTOCAM_DEMO_RUNNER_KEY_ID);
  if(hosted) for(const practice of await tx.query.PracticeWorkspaces.findMany({where:eq(PracticeWorkspaces.mode,"demo")})) await sweepExpired(tx,practice.team_id);
  await tx.update(TeamKeys).set({last_activity:new Date()}).where(eq(TeamKeys.digest,authType.keyDigest));
  const outstanding=await tx.query.Jobs.findFirst({where:and(eq(Jobs.claimed_by,authType.keyDigest),isNull(Jobs.response))});
  if(outstanding) return routeResponse(204);
  const [next]=await tx.select().from(Jobs).where(and(sql`(${Jobs.team_id} = ${teamId} OR (${hosted} AND EXISTS (SELECT 1 FROM ${PracticeWorkspaces} WHERE ${PracticeWorkspaces.team_id} = ${Jobs.team_id} AND ${PracticeWorkspaces.mode} = 'demo'))) AND NOT EXISTS (SELECT 1 FROM ${PracticeWorkspaces} WHERE ${PracticeWorkspaces.team_id} = ${Jobs.team_id} AND ${PracticeWorkspaces.mode} = 'onboarding') AND NOT EXISTS (SELECT 1 FROM ${PracticeWorkspaces} JOIN ${DemoGuests} ON ${PracticeWorkspaces.owner} = ${DemoGuests.user_id} WHERE ${PracticeWorkspaces.team_id} = ${Jobs.team_id} AND ${DemoGuests.expires_at} <= now())`,isNull(Jobs.claimed_by),isNull(Jobs.response))).orderBy(asc(Jobs.created_at),asc(Jobs.id)).for('update',{skipLocked:true}).limit(1);
  if(!next) return routeResponse(204);
  const token=randomUUID();
  const payload={...(next.payload as Record<string,unknown>),_claim:{token,expires_at:Date.now()+LEASE_MS,started_at:Date.now()}};
  const [job]=await tx.update(Jobs).set({claimed_by:authType.keyDigest,payload}).where(eq(Jobs.id,next.id)).returning();
  return routeResponse(200,{...await parseSchema(job,RequestSchema),claim_token:token});
}, { apiKey: { scopes: [scopes.jobs.process] } });

async function claimedJob(req: Parameters<Parameters<typeof routeFactory>[0]>[0], authType:{keyDigest?:string}, tx:Transaction) {
  const id=Number(req.headers.get('x-autocam-job-id'));
  if(!Number.isSafeInteger(id)||id<=0) throw routeResponse(422,{message:'Job ID and claim token headers are required. Update the runner.'});
  const [job]=await tx.select().from(Jobs).where(eq(Jobs.id,id)).for('update');
  if(!job) throw routeResponse(404);
  if(job.claimed_by!==authType.keyDigest || !ownsClaim(job.payload,req.headers.get('x-autocam-claim-token'))) throw routeResponse(403,{message:'This claim does not own the job'});
  if(job.response===null && expired(job)) throw routeResponse(409,{message:'Job claim expired; do not upload a late result'});
  return job;
}

export const Heartbeat = routeFactory(async(req,authType,tx)=>{
  const job=await claimedJob(req,authType,tx);
  if(job.response!==null) return routeResponse(409,{message:'Job has already finished'});
  const payload={...(job.payload as Record<string,unknown>),_claim:{...claimFrom(job.payload)!,expires_at:Date.now()+LEASE_MS}};
  await tx.update(Jobs).set({payload}).where(eq(Jobs.id,job.id));
  return routeResponse(204);
},{apiKey:{scopes:[scopes.jobs.process]}});

export const Complete = routeFactory(async (req, authType, tx) => {
  const job=await claimedJob(req,authType,tx);
  if(job.response!==null) return routeResponse(204); // Same claim completion retries are idempotent.
  const body = await parseFormData(await req.formData(), JobResponses[job.kind]);
  if ("file" in body) {
    const bytes=await body.file.bytes();
    if(job.kind==='plate:arrange' ? !(bytes[0]===137 && bytes[1]===80 && bytes[2]===78 && bytes[3]===71) : !(bytes[0]===80 && bytes[1]===75)) return routeResponse(422,{message:'Invalid job artifact type'});
    await client.send(new PutObjectCommand({Bucket:process.env.AUTOCAM_BUCKET,Key:`teams/${job.team_id}/jobs/${job.id}`,ACL:'private',Body:bytes,ContentType:job.kind==='plate:arrange'?'image/png':'application/zip'}));
  }
  const payload={...(job.payload as Record<string,unknown>),_claim:{...claimFrom(job.payload)!,finished_at:Date.now()}};
  await tx.update(Jobs).set({response:body.data,payload}).where(eq(Jobs.id,job.id));
  if(job.kind==='plate:arrange') {
    // A nest sheet sent to CAM gets its CAM job as soon as the Runner approves its layout.
    // In a savepoint: a problem queueing CAM must never lose the Runner's result.
    const link=await tx.query.PlateJobs.findFirst({where:eq(PlateJobs.job_id,job.id)});
    if(link) {
      const { advanceNestCam }=await import('./nest');
      await tx.transaction(sp=>advanceNestCam(sp,link.plate_id)).catch(error=>console.error('Queueing nest CAM failed',error));
    }
  }
  return routeResponse(204);
}, { apiKey: { scopes: [scopes.jobs.process] } });

export const DELETE = routeFactory(async (req, authType, tx, id) => {
  if (!id) return routeResponse(422);
  const job = await tx.query.Jobs.findFirst({ where: eq(Jobs.id, id) });
  if (!job) return routeResponse(404);
  await checkUserTeam(tx, authType, job.team_id);

  if(job.claimed_by && job.response===null && !expired(job)) return routeResponse(409,{message:"Runner is processing this job. Wait for completion or claim expiry."});
  await tx.delete(Jobs).where(eq(Jobs.id, id));
  await client.send(new DeleteObjectCommand({
    Bucket: process.env.AUTOCAM_BUCKET,
    Key: `teams/${job.team_id}/jobs/${id}`
  }));
}, { user: { emailVerified: true }, apiKey: { scopes: [scopes.jobs.delete] } });
