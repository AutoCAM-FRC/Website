import z from 'zod';
import { and, eq } from 'drizzle-orm';
import { Materials } from '../db/schema/core';
import type { Transaction } from '../db';
import { routeResponse } from './common';
export async function validateStepFile(file:unknown) {
  if (!(file instanceof File) || !/\.(step|stp)$/i.test(file.name) || file.size===0 || file.size>100*1024*1024) throw routeResponse(422,{message:'Upload a nonempty STEP (.step/.stp) file smaller than 100 MiB'});
  const prefix=await file.slice(0,4096).text();
  if(!prefix.includes('ISO-10303-21')) throw routeResponse(422,{message:'File contents are not STEP data'});
}

export const CategoryFields = {
  material: z.string().trim().min(1).max(200),
  thickness: z.number().positive().max(100),
};
export async function validateCategoryMaterial(tx:Transaction,teamId:number,material:string) {
  const configured = await tx.query.Materials.findFirst({
    where: and(eq(Materials.team_id,teamId),eq(Materials.name,material)),
  });
  if (!configured) throw routeResponse(422,{
    message:'Choose a configured material for this team from Settings → Fusion Inputs. Check the material name for a typo.',
  });
}
