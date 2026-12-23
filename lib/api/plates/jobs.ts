import { cachedDemoJob } from '@/lib/tutorial/cachedDemo';
import { TutorialProgress } from '@/lib/db/schema/tutorial';
import { reserveGuestJob } from '@/lib/demo/limits';
import { PracticeWorkspaces } from "../../db/schema/tutorial";
import { recordedJob } from "../../tutorial/practice";
import { Jobs, PartCategoryAssignments, PlateJobs, Plates, Parts } from "@/lib/db/schema/cam";
import { and, eq, isNull } from "drizzle-orm";
import zod from "zod";
import type { Transaction } from "@/lib/db";
import { registry } from "@/lib/openapi/registry";
import { apiKey, userSession } from "../auth";
import { scopeNames as scopes } from "@/lib/scopes";
import { checkUserTeam, CommonAuthorization, Conflict, parseSchema, routeFactory, routeResponse, ValidationError } from "../common";
import { Job, queuePositionSubquery } from "../jobs";

import { Assignments, Arrangement, Layout, layoutProblem, plateStock, ToolSelection, validateToolSelection } from "../jobValidation";

type PlateCategoryRef = { team_id: number };

const CreateSchema = zod.discriminatedUnion("type", [
  zod.object({ type: zod.literal("arrange"), layout: Layout.optional().openapi({ description: "A true-shape nest to place parts by instead of the runner's bounding-box packer. Accepted only where enabled." }) }),
  ToolSelection.extend({ type: zod.literal("cam"), arrange_job_id: zod.number().int().positive() })
]);

const JobSchema = Job.transform(x => ({ ...x, kind: x.kind.replace(/^(plate:)/, "") }));

registry.registerPath({
  method: "get",
  path: "/api/plates/{id}/jobs",
  tags: ["Plate Jobs"],
  summary: "Get Plate Jobs",
  security: [
    { [userSession.name]: [] },
    { [apiKey.name]: [scopes.jobs.read] }
  ],
  request: {
    params: zod.object({ id: zod.number().openapi({ description: "Plate ID" }) })
  },
  responses: {
    200: {
      description: "This endpoint returns the plate jobs for a given plate",
      content: {
        "application/json": {
          schema: zod.array(JobSchema)
        }
      }
    },
    ...CommonAuthorization,
    ...ValidationError
  }
});

registry.registerPath({
  method: "post",
  path: "/api/plates/{id}/jobs",
  tags: ["Plate Jobs"],
  summary: "Create Plate Job",
  security: [
    { [userSession.name]: [] },
    { [apiKey.name]: [scopes.jobs.create] }
  ],
  request: {
    params: zod.object({ id: zod.number().openapi({ description: "Plate ID" }) }),
    body: {
      content: {
        "application/json": {
          schema: CreateSchema
        }
      }
    }
  },
  responses: {
    201: {
      description: "Returns the ID of the created plate job",
      content: {
        "application/json": {
          schema: zod.object({ id: zod.number() })
        }
      }
    },
    ...CommonAuthorization,
    ...ValidationError,
    ...Conflict
  }
});

export const GET = routeFactory(async (req, authType, tx, id) => {
  if (!id) return routeResponse(422);
  const plate = await tx.query.Plates.findFirst({
    where: eq(Plates.id, id),
    with: { category: true }
  });
  await checkUserTeam(
    tx,
    authType,
    (plate?.category as PlateCategoryRef | null)?.team_id
  );
  const subquery = queuePositionSubquery(tx);
  const result = (await tx.select().from(PlateJobs)
    .innerJoin(subquery, eq(PlateJobs.job_id, subquery.id))
    .where(eq(PlateJobs.plate_id, id))).map(x => x.job);
  return routeResponse(200, await parseSchema(result, zod.array(JobSchema)));
}, { user: {}, apiKey: { scopes: [scopes.jobs.read] } });

export const POST = routeFactory(async (req, authType, tx, plate_id) => {
  if (!plate_id) return routeResponse(422);
  await tx.select().from(Plates).where(eq(Plates.id, plate_id)).for("update");
  const plate = await tx.query.Plates.findFirst({
    where: eq(Plates.id, plate_id),
    with: { category: true }
  });
  if (!plate) return routeResponse(404);
  await checkUserTeam(
    tx,
    authType,
    (plate?.category as PlateCategoryRef | null)?.team_id
  );
  const body = await parseSchema(await req.json(), CreateSchema);
  return createPlateJob(tx, authType, plate, body);
}, { user: { emailVerified: true }, apiKey: { scopes: [scopes.jobs.create] } });

export type PlateJobRequest = zod.infer<typeof CreateSchema>;
type JobPlate = Parameters<typeof plateStock>[0] & { id: number; category_id: number };

/**
 * Queue an arrange or CAM job for a plate the caller may use (checked already),
 * with the same rules as POST /api/plates/{id}/jobs. Returns that route's response.
 */
export async function createPlateJob(tx: Transaction, authType: { userId?: string }, plate: JobPlate, body: PlateJobRequest, machining?: Record<string, unknown>) {
  const plate_id = plate.id;
  const { type, ...selection } = body;
  const layout = body.type === "arrange" ? body.layout : undefined;
  const tourWorkspace=await tx.query.PracticeWorkspaces.findFirst({where:eq(PracticeWorkspaces.team_id,(plate.category as PlateCategoryRef).team_id)});
  const progress=tourWorkspace?await tx.query.TutorialProgress.findFirst({where:eq(TutorialProgress.user_id,tourWorkspace.owner)}):null;
  const sampleMarker=tourWorkspace?await tx.query.Parts.findFirst({where:and(eq(Parts.category_id,tourWorkspace.category_id),eq(Parts.ticket,'TUTORIAL-EXTRA'))}):null;
  const cachedTour=tourWorkspace&&(tourWorkspace.mode==='demo'||sampleMarker)&&progress&&!progress.completed_at;
  if(cachedTour){
   // The tour answers with a saved Fusion result; the sheet's own layout is checked for parts and size only.
   if(plate.category_id!==tourWorkspace.category_id)return routeResponse(422,{message:'Use the walkthrough’s AL 6061 sheet. Finish the tour to process other materials.'});
   try {if(body.type==='cam')await validateToolSelection(tx,(plate.category as PlateCategoryRef).team_id,body,plateStock(plate).material);
    const recorded:Record<string,unknown>={...selection,plate_id};delete recorded.layout;
    return routeResponse(201,{id:await cachedDemoJob(tx,tourWorkspace,plate_id,`plate:${type}`,recorded)});
   }catch(error){return routeResponse(422,{message:error instanceof Error?error.message:'Use the walkthrough preset.'});}
  }

  const active = await tx.select().from(PlateJobs).innerJoin(Jobs, eq(PlateJobs.job_id, Jobs.id))
    .where(and(eq(PlateJobs.plate_id, plate_id), isNull(Jobs.response)));
  if (active.length) return routeResponse(409, { message: "This plate already has an active job" });
  const assignments = await tx.query.PartCategoryAssignments.findMany({
    where: eq(PartCategoryAssignments.plate_id, plate_id),
    columns: { part_id: true, quantity: true },
    orderBy: PartCategoryAssignments.part_id
  });
  const parsed = Assignments.safeParse(assignments);
  if (!parsed.success || assignments.reduce((n,r)=>n+r.quantity,0)>1000) return routeResponse(422,{message:"Assign between 1 and 1000 valid part instances"});
  for (const assignment of assignments) {
    const part = await tx.query.Parts.findFirst({where:eq(Parts.id,assignment.part_id)});
    if (!part || part.category_id!==plate.category_id) return routeResponse(422,{message:"Assigned part does not match this plate's category"});
  }
  let stock;
  try { stock=plateStock(plate); } catch { return routeResponse(422,{message:"Invalid dimensions or stock thickness"}); }
  const problem = layout ? layoutProblem(layout, assignments, stock) : null;
  if (problem) return routeResponse(422, { message: problem });
  let arrangement;
  let materialId: number | undefined;
  if (body.type === 'cam') {
    materialId = await validateToolSelection(tx,(plate.category as PlateCategoryRef).team_id,body,stock.material);
    const link=await tx.query.PlateJobs.findFirst({where:and(eq(PlateJobs.plate_id,plate_id),eq(PlateJobs.job_id,body.arrange_job_id)),with:{job:true}});
    const workspace=await tx.query.PracticeWorkspaces.findFirst({where:eq(PracticeWorkspaces.team_id,(plate.category as PlateCategoryRef).team_id)});
    if(workspace?.mode==='demo' && (link?.job?.payload as Record<string,unknown>|undefined)?._recorded_tutorial) return routeResponse(409,{message:'This preview is a saved tutorial result. Click Arrange again for a fresh live arrangement before requesting new CAM.'});
    const response=link?.job?.response as {arrangement?:unknown}|undefined;
    const approved=Arrangement.safeParse(response?.arrangement);
    if (!approved.success || JSON.stringify(approved.data.inputs.stock)!==JSON.stringify(stock) || JSON.stringify(approved.data.inputs.assignments)!==JSON.stringify(assignments)) return routeResponse(409,{message:"Arrange this plate again: the preview is missing or the inputs changed"});
    arrangement=approved.data;
  }
  // `machining`: what to do with holes and corners the tools can't cut as drawn, per part; older Runners ignore it.
  const payload={...selection,assignments,plate_id,stock,...(materialId?{material_id:materialId}:{}),...(arrangement?{arrangement}:{}),...(machining&&Object.keys(machining).length?{machining}:{})};
  const practice=await tx.query.PracticeWorkspaces.findFirst({where:eq(PracticeWorkspaces.team_id,(plate.category as PlateCategoryRef).team_id)});
  if(practice?.mode==='onboarding') {
    if(layout) return routeResponse(422,{message:'The tutorial uses its own arrangement. Arrange without a layout.'});
    if(plate_id!==practice.plate_id) return routeResponse(422,{message:'The tutorial only replays its saved battery plate. Finish the tour to use your own workspace.'});
    try { return routeResponse(201,{id:await recordedJob(tx,practice,`plate:${type}`,payload)}); }
    catch(error){return routeResponse(422,{message:error instanceof Error?error.message:'Restore the tutorial preset.'});}
  }
  await reserveGuestJob(tx,authType.userId);
  const [id] = await tx.insert(Jobs).values({
    team_id: (plate.category as PlateCategoryRef).team_id,
    kind: `plate:${type}`,
    payload
  }).returning({ id: Jobs.id });
  // Create plate job
  await tx.insert(PlateJobs).values({ job_id: id.id, plate_id });
  return routeResponse(201, id);
}
