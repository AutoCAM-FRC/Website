import { registry } from "@/lib/openapi/registry";
import zod from "zod";
import { apiKey, userSession } from "../auth";
import { scopeNames as scopes } from "@/lib/scopes";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { PartCategories, PartCategoryAssignments, Plates, Parts, Jobs, PlateJobs } from "@/lib/db/schema/cam";
import { checkUserTeam, CommonAuthorization, parseSchema, routeFactory, routeResponse, ValidationError } from "../common";
import { and, eq, isNull, sql } from "drizzle-orm";

const CreateSchema = createInsertSchema(PartCategoryAssignments, { quantity:zod.number().int().nonnegative().max(10000) }).omit({ category_id: true });
const Assignment = createSelectSchema(PartCategoryAssignments).omit({ category_id: true }).openapi("Part Category Assignment");

registry.registerPath({
  method: "get",
  path: "/api/pc/{id}/assignments",
  tags: ["Part Category Assignments"],
  summary: "Get Part Category Assignments",
  security: [
    { [userSession.name]: [] },
    { [apiKey.name]: [scopes.pc.assignments.read] }
  ],
  request: {
    params: zod.object({ id: zod.number().openapi({ description: "ID of the part category" }) })
  },
  responses: {
    200: {
      description: "This endpoint returns the assignments of parts -> plates for a specified part category",
      content: {
        "application/json": {
          schema: zod.array(Assignment)
        }
      }
    },
    ...CommonAuthorization,
    ...ValidationError
  }
});

registry.registerPath({
  method: "put",
  path: "/api/pc/{id}/assignments",
  tags: ["Part Category Assignments"],
  summary: "Modify Part Category Assignments",
  description: "This endpoint requires the user's email to be verified",
  security: [
    { [userSession.name]: [] },
    { [apiKey.name]: [scopes.pc.assignments.write] }
  ],
  request: {
    params: zod.object({ id: zod.number().openapi({ description: "ID of the part category" }) }),
    body: {
      content: {
        "application/json": {
          schema: CreateSchema
        }
      }
    }
  },
  responses: {
    204: {
      description: "The assignment was modified (inserted, updated, deleted) successfully"
    },
    ...CommonAuthorization,
    ...ValidationError
  }
});

export const GET = routeFactory(async (req, authType, tx, id) => {
  if (!id) return routeResponse(422);
  const pc = await tx.query.PartCategories.findFirst({
    where: eq(PartCategories.id, id),
    with: { assignments: true }
  });
  if (!pc) return routeResponse(404);
  await checkUserTeam(tx, authType, pc.team_id);
  return routeResponse(200, await parseSchema(pc.assignments, zod.array(Assignment)));
}, { user: {}, apiKey: { scopes: [scopes.pc.assignments.read] } });

const BatchSchema=zod.object({plate_id:zod.number().int().positive(),assignments:zod.array(zod.object({part_id:zod.number().int().positive(),quantity:zod.number().int().nonnegative().max(10000)})).max(1000)});

export async function reserveAssignments(tx: import('@/lib/db').Transaction, plateId:number, categoryId:number, rows:{part_id:number;quantity:number}[], replace=false) {
  if(new Set(rows.map(r=>r.part_id)).size!==rows.length) throw routeResponse(422,{message:'Duplicate part assignments'});
  const old=await tx.select().from(PartCategoryAssignments).where(eq(PartCategoryAssignments.plate_id,plateId));
  const desired=new Map(rows.map(r=>[r.part_id,r.quantity]));
  if(replace) for(const r of old) if(!desired.has(r.part_id)) desired.set(r.part_id,0);
  const changes=[];
  for(const [partId,quantity] of [...desired].sort((a,b)=>a[0]-b[0])) {
    const [part]=await tx.select().from(Parts).where(eq(Parts.id,partId)).for('update');
    if(!part || part.category_id!==categoryId) throw routeResponse(422,{message:'Part and plate must have the same material/category'});
    const delta=quantity-(old.find(r=>r.part_id===partId)?.quantity??0);
    if(delta>part.quantity) throw routeResponse(409,{message:'Not enough unassigned parts'});
    changes.push({partId,quantity,delta});
  }
  for(const {partId,quantity,delta} of changes) {
    await tx.update(Parts).set({quantity:sql`${Parts.quantity} - ${delta}`}).where(eq(Parts.id,partId));
    if(quantity>0) await tx.insert(PartCategoryAssignments).values({plate_id:plateId,part_id:partId,category_id:categoryId,quantity}).onConflictDoUpdate({target:[PartCategoryAssignments.plate_id,PartCategoryAssignments.part_id],set:{quantity}});
    else await tx.delete(PartCategoryAssignments).where(and(eq(PartCategoryAssignments.plate_id,plateId),eq(PartCategoryAssignments.part_id,partId)));
  }
}

export const PUT = routeFactory(async (req, authType, tx, categoryId) => {
  const body=await parseSchema(await req.json(),zod.union([BatchSchema,CreateSchema]));
  await tx.select().from(Plates).where(eq(Plates.id,body.plate_id)).for('update');
  const plate=await tx.query.Plates.findFirst({where:eq(Plates.id,body.plate_id),with:{category:true}});
  if(!plate || Array.isArray(plate.category)) return routeResponse(404);
  await checkUserTeam(tx,authType,plate.category.team_id);
  if(categoryId!==plate.category_id) return routeResponse(422,{message:'Plate category does not match the request'});
  const active=await tx.select().from(PlateJobs).innerJoin(Jobs,eq(PlateJobs.job_id,Jobs.id)).where(and(eq(PlateJobs.plate_id,body.plate_id),isNull(Jobs.response)));
  if(active.length) return routeResponse(409,{message:'Wait for the active plate job before changing assignments'});
  await reserveAssignments(tx,body.plate_id,plate.category_id,'assignments' in body?body.assignments:[body],'assignments' in body);
  return routeResponse(204);
},{user:{emailVerified:true},apiKey:{scopes:[scopes.pc.assignments.write]}});
