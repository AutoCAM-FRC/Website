import z from 'zod';
import { and, eq, inArray } from 'drizzle-orm';
import { Machines, Tools, ToolMachines, ToolMaterials } from '../db/schema/cam';
import { Materials } from '../db/schema/core';
import type { Transaction } from '../db';
import { routeResponse } from './common';

export const PositiveId = z.number().int().positive();
export const Assignments = z.array(z.object({ part_id: PositiveId, quantity: z.number().int().positive().max(10000) })).min(1).max(1000);
export const Stock = z.object({ length:z.number().positive().max(1000), width:z.number().positive().max(1000), true_depth:z.number().positive().max(100), thickness:z.number().positive().max(100), material:z.string().trim().min(1) }).refine(v=>v.true_depth>=v.thickness,{message:'Actual stock is thinner than the declared part thickness'});
export const Arrangement = z.object({
  version:z.literal(1), mode:z.literal('conservative-bounding-box'),
  fingerprint:z.string().regex(/^[a-f0-9]{64}$/),
  inputs:z.object({ assignments:Assignments, stock:Stock, files:z.record(z.string(),z.string().regex(/^[a-f0-9]{64}$/)) }),
  placements:z.array(z.object({index:z.number().int().nonnegative(),transform:z.array(z.number()).length(16)})).min(1).max(1000),
  geometry:z.array(z.object({thickness:z.number().positive(),body_count:z.literal(1),supported_geometry:z.literal('single-sided-2.5d'),length:z.number().positive(),width:z.number().positive()})),
  spacing:z.number().positive()
});
export type PlateStock = z.infer<typeof Stock>;
export function plateStock(plate: {length:number;width:number;true_depth:number;category:unknown}): PlateStock {
  const category = plate.category as {thickness:number;material:string};
  return Stock.parse({length:plate.length,width:plate.width,true_depth:plate.true_depth,thickness:category.thickness,material:category.material});
}
export const ToolSelection = z.object({machine_id:PositiveId,tool_ids:z.array(PositiveId).min(1).max(100),tool_items:z.array(z.object({tool_id:PositiveId,tool_guid:z.string().min(1).max(200)})).min(1).max(200)});
export async function validateToolSelection(tx:Transaction, team:number, body:z.infer<typeof ToolSelection>, material:string, tube=false) {
  const machine = await tx.query.Machines.findFirst({where:eq(Machines.id,body.machine_id)});
  if (!machine || machine.team_id!==team || !(tube?machine.can_run_box_tubes:machine.can_run_plates)) throw routeResponse(422,{message:'Machine does not support this team and job type'});
  const materials=await tx.select().from(Materials).where(and(eq(Materials.team_id,team),eq(Materials.name,material)));
  if (materials.length!==1) throw routeResponse(422,{message:'Choose a configured material for this team'});
  const materialId=materials[0].id;
  if (new Set(body.tool_ids).size!==body.tool_ids.length || body.tool_items.some(i=>!body.tool_ids.includes(i.tool_id))) throw routeResponse(422,{message:'Invalid tool selection'});
  const tools=await tx.select().from(Tools).where(and(inArray(Tools.id,body.tool_ids),eq(Tools.team_id,team)));
  if (tools.length!==body.tool_ids.length) throw routeResponse(422,{message:'Tool library does not belong to this team'});
  for(const id of body.tool_ids) {
    const machines=await tx.select().from(ToolMachines).where(and(eq(ToolMachines.tool_id,id),eq(ToolMachines.machine_id,body.machine_id)));
    const compatible=await tx.select().from(ToolMaterials).where(and(eq(ToolMaterials.tool_id,id),eq(ToolMaterials.material_id,materialId)));
    if (!machines.length || !compatible.length || !body.tool_items.some(i=>i.tool_id===id)) throw routeResponse(422,{message:'Every library must support the machine/material and contain a selected tool'});
  }
  return materialId;
}
