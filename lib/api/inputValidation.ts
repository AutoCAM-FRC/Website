import z from 'zod';
import { and, eq } from 'drizzle-orm';
import { Materials } from '../db/schema/core';
import type { Transaction } from '../db';
import { routeResponse } from './common';
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
const SNIFF_BYTES = 4096;
const STEP_NAME = /\.(step|stp)$/i;
const DXF_NAME = /\.dxf$/i;

export type PartFileKind = 'step' | 'dxf';

function checkSize(file: File, label: string): void {
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    throw routeResponse(422, { message: `Upload a nonempty ${label} file smaller than 100 MiB` });
  }
}

async function checkStepContents(file: File): Promise<void> {
  const prefix = await file.slice(0, SNIFF_BYTES).text();
  if (!prefix.includes('ISO-10303-21')) throw routeResponse(422, { message: 'File contents are not STEP data' });
}

/** ASCII DXF starts with group code 0 then SECTION; binary DXF is not supported. */
async function checkDxfContents(file: File): Promise<void> {
  const prefix = await file.slice(0, SNIFF_BYTES).text();
  if (prefix.startsWith('AutoCAD Binary DXF')) {
    throw routeResponse(422, { message: 'Binary DXF is not supported. Export the part as an ASCII DXF.' });
  }
  const lines = prefix.replace(/\r/g, '').split('\n').map(line => line.trim());
  if (lines[0] !== '0' || !lines.includes('SECTION')) {
    throw routeResponse(422, { message: 'File contents are not DXF data' });
  }
}

export async function validateStepFile(file: unknown): Promise<void> {
  if (!(file instanceof File) || !STEP_NAME.test(file.name)) {
    throw routeResponse(422, { message: 'Upload a nonempty STEP (.step/.stp) file smaller than 100 MiB' });
  }
  checkSize(file, 'STEP (.step/.stp)');
  await checkStepContents(file);
}

/** Plate parts may be a STEP solid or a 2D DXF outline that the runner extrudes. */
export async function validatePartFile(file: unknown): Promise<PartFileKind> {
  if (file instanceof File && DXF_NAME.test(file.name)) {
    checkSize(file, 'DXF');
    await checkDxfContents(file);
    return 'dxf';
  }
  if (!(file instanceof File) || !STEP_NAME.test(file.name)) {
    throw routeResponse(422, { message: 'Upload a STEP (.step/.stp) or DXF (.dxf) part file smaller than 100 MiB' });
  }
  checkSize(file, 'STEP (.step/.stp)');
  await checkStepContents(file);
  return 'step';
}

/** Box tubes need a 3D STEP model; parts also accept DXF. */
export async function validateDraftFile(type: 'part' | 'box_tube', file: unknown): Promise<void> {
  if (type === 'box_tube') await validateStepFile(file);
  else await validatePartFile(file);
}

export function isDxfFileName(name: string | null | undefined): boolean {
  return !!name && DXF_NAME.test(name);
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
