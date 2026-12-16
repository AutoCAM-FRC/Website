import { isDeepStrictEqual } from 'node:util';
import { and,eq } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import type { Transaction } from '@/lib/db';
import { client } from '@/lib/aws';
import { Jobs,PartCategoryAssignments,Parts,Plates,PlateJobs,Machines,Tools,PartCategories } from '@/lib/db/schema/cam';
import type { Practice } from './practice';
import { DEMO_MACHINE_NAMES } from '@/lib/demo/mode';
import cached from './multi-part.json';
export const TUTORIAL_PREPARATION_MS=2200;
export function tutorialResultReady(payload:unknown){const ready=(payload as {_tutorial_ready_at?:number}|null)?._tutorial_ready_at;return !ready||Date.now()>=ready;}
/** A saved result for the tour's sheet (`plateId`, a nest sheet of the practice material) instead of a Fusion run. */
export async function cachedDemoJob(tx:Transaction,practice:Practice,plateId:number,kind:'plate:arrange'|'plate:cam',payload:Record<string,unknown>){
 const [plate]=await tx.select().from(Plates).where(eq(Plates.id,plateId)).for("update");
 if(!plate||plate.category_id!==practice.category_id||plate.width!==24||plate.length!==48||plate.true_depth!==.125)throw new Error('Use a 24 × 48 in sheet of the walkthrough’s AL 6061 for this tour.');
 const category=await tx.query.PartCategories.findFirst({where:eq(PartCategories.id,practice.category_id)});
 if(category?.material!=='AL 6061'||category.thickness!==.125)throw new Error('Use the walkthrough’s AL 6061, 0.125 in stock category.');
 const assignments=await tx.query.PartCategoryAssignments.findMany({where:eq(PartCategoryAssignments.plate_id,plateId),orderBy:PartCategoryAssignments.part_id});
 if(assignments.length!==3||assignments.some(row=>row.quantity!==1))throw new Error('Nest your upload and both sample parts on this one sheet, then send it.');
 const sources=Object.entries(cached.sources);const hashes=await Promise.all(sources.map(async([id,file])=>[id,createHash('sha256').update(await readFile(path.join(process.cwd(),'public/demo-assets',file))).digest('hex')] as const));
 const matched=new Map<string,number>();
 for(const assignment of assignments){
  const part=await tx.query.Parts.findFirst({where:eq(Parts.id,assignment.part_id)});if(!part||part.category_id!==practice.category_id)throw new Error('Use the three walkthrough parts.');
  const object=await client.send(new GetObjectCommand({Bucket:process.env.AUTOCAM_BUCKET,Key:`teams/${practice.team_id}/pc/${practice.category_id}/parts/${part.id}`}));
  if(!object.Body)throw new Error('Could not verify the sample part file. Please retry.');
  const hash=createHash('sha256').update(await object.Body.transformToByteArray()).digest('hex');const source=hashes.find(([,value])=>hash===value)?.[0];
  if(!source||matched.has(source))throw new Error('This walkthrough uses its three sample parts. Finish the tour to process different parts.');matched.set(source,part.id);
 }
 if(kind==='plate:cam'){
  const library=JSON.parse(await readFile(path.join(process.cwd(),'public/demo-assets/aluminum-iq-tools.json'),'utf8'));
  const machine=await tx.query.Machines.findFirst({where:and(eq(Machines.id,Number(payload.machine_id)),eq(Machines.team_id,practice.team_id))});
  if(!DEMO_MACHINE_NAMES.includes(machine?.name??''))throw new Error('Use the preset Laguna IQ machine for this walkthrough.');
  const ids=Array.isArray(payload.tool_ids)?payload.tool_ids:[];if(ids.length!==1)throw new Error('Use the preset AluminumIQ library for this walkthrough.');
  const tool=await tx.query.Tools.findFirst({where:and(eq(Tools.id,Number(ids[0])),eq(Tools.team_id,practice.team_id))});if(!tool)throw new Error('Use the preset tool library.');
  const object=await client.send(new GetObjectCommand({Bucket:process.env.AUTOCAM_BUCKET,Key:`teams/${practice.team_id}/tools/${tool.id}`}));
  const expectedLibrary={...library,data:library.data.map((tool:Record<string,unknown>)=>({...tool,default_selected:true}))};
  if(!object.Body||createHash('sha256').update(await object.Body.transformToByteArray()).digest('hex')!==createHash('sha256').update(JSON.stringify(expectedLibrary)).digest('hex'))throw new Error('The preset tool settings changed. Restore the AluminumIQ library to use the walkthrough result.');
  const expected=library.data.map((tool:{guid:string})=>tool.guid).sort();const selected=Array.isArray(payload.tool_items)?payload.tool_items.map((tool:{tool_guid:string})=>tool.tool_guid).sort():[];
  if(JSON.stringify(expected)!==JSON.stringify(selected))throw new Error('Select all nine preset tools for this walkthrough.');
 }
 const ids=cached.arrangement.inputs.assignments.map(row=>String(row.part_id));
 const order=assignments.map(row=>ids.findIndex(id=>matched.get(id)===row.part_id));
 const files=Object.fromEntries(hashes.map(([id,hash])=>[String(matched.get(id)),hash]));
 const inputs={...cached.arrangement.inputs,assignments:assignments.map(({part_id,quantity})=>({part_id,quantity})),files};
 const arrangement={...structuredClone(cached.arrangement),inputs,geometry:order.map(index=>cached.arrangement.geometry[index]),placements:cached.arrangement.placements.map(placement=>({...placement,index:order.indexOf(placement.index)})),fingerprint:createHash('sha256').update(JSON.stringify(inputs)).digest('hex')};
 if(kind==='plate:cam'){
  const link=await tx.query.PlateJobs.findFirst({where:and(eq(PlateJobs.plate_id,plateId),eq(PlateJobs.job_id,Number(payload.arrange_job_id))),with:{job:true}});
  const source=link?.job;const sourceInputs=(source?.response as {arrangement?:{inputs?:unknown}}|null)?.arrangement?.inputs;
  if(!source||source.kind!=='plate:arrange'||(source.payload as Record<string,unknown>)._tutorial_fixture!=='multi-part'||JSON.stringify(sourceInputs)!==JSON.stringify(inputs))throw new Error('Send this sheet to CAM again: its layout check is missing or its parts changed.');
 }
 const links=await tx.query.PlateJobs.findMany({where:eq(PlateJobs.plate_id,plateId),with:{job:true}});
 const existing=links.find(({job})=>job.kind===kind&&(job.payload as Record<string,unknown>)._tutorial_fixture==='multi-part'&&(kind==='plate:arrange'?isDeepStrictEqual((job.response as {arrangement?:{inputs?:unknown}})?.arrangement?.inputs,JSON.parse(JSON.stringify(inputs))):isDeepStrictEqual(Object.fromEntries(Object.entries(job.payload as Record<string,unknown>).filter(([key])=>!key.startsWith('_'))),JSON.parse(JSON.stringify(payload)))));
 if(existing)return existing.job.id;
 const [job]=await tx.insert(Jobs).values({team_id:practice.team_id,kind,payload:{...payload,_recorded_tutorial:true,_tutorial_fixture:'multi-part',_tutorial_ready_at:Date.now()+TUTORIAL_PREPARATION_MS},response:kind==='plate:arrange'?{arrangement,recorded_tutorial:true}:{program_count:cached.program_count,review_required:true,recorded_tutorial:true}}).returning();
 await tx.insert(PlateJobs).values({job_id:job.id,plate_id:plateId});return job.id;
}
