import { reserveGuestJob } from '@/lib/demo/limits';
import { PracticeWorkspaces,TutorialProgress } from "../../db/schema/tutorial";
import { BoxTubeJobs, BoxTubes, Jobs } from "@/lib/db/schema/cam";
import { and, eq, isNull } from "drizzle-orm";
import zod from "zod";
import { registry } from "@/lib/openapi/registry";
import { checkUserTeam, CommonAuthorization, Conflict, parseSchema, routeFactory, routeResponse, ValidationError } from "../common";
import { apiKey, userSession } from "../auth";
import { scopeNames as scopes } from "@/lib/scopes";
import { Job, queuePositionSubquery } from "../jobs";
import { camEtas } from "../camEta";

import { Materials, Teams } from "@/lib/db/schema/core";
import { ToolSelection, validateToolSelection } from "../jobValidation";

const CreateSchema = ToolSelection.extend({
  orientation: zod
    .string()
    .transform((value) => value.trim().toLowerCase())
    .pipe(zod.enum(["vertical", "horizontal"]))
    .optional(),
  material_id: zod.number().optional(),
});

const JobSchema = Job.transform(({ kind, ...rest }) => {
  void kind;
  return rest;
});

registry.registerPath({
  method: "get",
  path: "/api/boxTubes/{id}/jobs",
  tags: ["Box Tube Jobs"],
  summary: "Get Box Tube Jobs",
  security: [
    { [userSession.name]: [] },
    { [apiKey.name]: [scopes.jobs.read] }
  ],
  request: {
    params: zod.object({ id: zod.number().openapi({ description: "Box tube ID" }) })
  },
  responses: {
    200: {
      description: "This endpoint returns the box tube jobs for a given box tube",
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
  path: "/api/boxTubes/{id}/jobs",
  tags: ["Box Tube Jobs"],
  summary: "Create Box Tube Job",
  security: [
    { [userSession.name]: [] },
    { [apiKey.name]: [scopes.jobs.create] }
  ],
  request: {
    params: zod.object({ id: zod.number().openapi({ description: "Box tube ID" }) }),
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
      description: "Returns the ID of the created box tube job",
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
  const tube = await tx.query.BoxTubes.findFirst({ where: eq(BoxTubes.id, id) });
  await checkUserTeam(tx, authType, tube?.team_id);
  const subquery = queuePositionSubquery(tx);
  const result = (await tx.select().from(BoxTubeJobs)
    .innerJoin(subquery, eq(BoxTubeJobs.job_id, subquery.id))
    .where(eq(BoxTubeJobs.box_tube_id, id))).map(x => x.job);
  const jobs = await parseSchema(result, zod.array(JobSchema));
  // How long the job still going should take, for the page's countdown.
  const etas = await camEtas(tx, tube!.team_id, "box_tube", result.filter((job) => job.response === null).map((job) => job.id));
  return routeResponse(200, jobs.map((job) => (etas.has(job.id) ? { ...job, eta: etas.get(job.id) } : job)));
}, { user: {}, apiKey: { scopes: [scopes.jobs.read] } });

export const POST = routeFactory(async (req, authType, tx, box_tube_id) => {
  if (!box_tube_id) return routeResponse(422);
  const tube = await tx.query.BoxTubes.findFirst({ where: eq(BoxTubes.id, box_tube_id) });
  if (!tube) return routeResponse(404);
  await checkUserTeam(tx, authType, tube.team_id);

  await tx.select().from(BoxTubes).where(eq(BoxTubes.id,box_tube_id)).for('update');
  const active=await tx.select().from(BoxTubeJobs).innerJoin(Jobs,eq(BoxTubeJobs.job_id,Jobs.id)).where(and(eq(BoxTubeJobs.box_tube_id,box_tube_id),isNull(Jobs.response)));
  if(active.length) return routeResponse(409,{message:'This tube already has an active job'});
  if(await tx.query.PracticeWorkspaces.findFirst({where:and(eq(PracticeWorkspaces.team_id,tube.team_id),eq(PracticeWorkspaces.mode,"onboarding"))})) return routeResponse(422,{message:"The tutorial uses the saved battery plate. Try the demo workspace for a real tube job."});
  const workspace=await tx.query.PracticeWorkspaces.findFirst({where:eq(PracticeWorkspaces.team_id,tube.team_id)});
  const tour=workspace?await tx.query.TutorialProgress.findFirst({where:eq(TutorialProgress.user_id,workspace.owner)}):null;
  if(tour&&!tour.completed_at)return routeResponse(422,{message:'Finish the cached plate walkthrough before running your own tube parts.'});
  const requested = await parseSchema(await req.json(), CreateSchema);
  const team=await tx.query.Teams.findFirst({where:eq(Teams.id,tube.team_id)});
  const materialId=requested.material_id??team?.box_tube_material_id;
  if(!materialId) return routeResponse(422,{message:'Select a tube material'});
  const material=await tx.query.Materials.findFirst({where:eq(Materials.id,materialId)});
  if(!material || material.team_id!==tube.team_id) return routeResponse(422,{message:'Material does not belong to this team'});
  const selection=ToolSelection.safeParse(requested);
  if(!selection.success) return routeResponse(422,{message:'Choose a machine and specific tools'});
  await validateToolSelection(tx,tube.team_id,selection.data,material.name,true);
  const payload={...requested,material:material.name,material_id:materialId};

  await reserveGuestJob(tx,authType.userId);
  const [id] = await tx.insert(Jobs).values({
    team_id: tube.team_id,
    kind: "box_tube",
    payload: { ...payload, box_tube_id }
  }).returning({ id: Jobs.id });
  await tx.insert(BoxTubeJobs).values({ job_id: id.id, box_tube_id });
  return routeResponse(201, id);
}, { user: { emailVerified: true }, apiKey: { scopes: [scopes.jobs.create] } });
