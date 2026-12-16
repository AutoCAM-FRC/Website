import { and, eq, isNotNull } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { PutObjectCommand, DeleteObjectsCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import db, { type Transaction } from '@/lib/db';
import { user } from '@/lib/db/schema/auth';
import { Teams, Materials } from '@/lib/db/schema/core';
import { TeamMembers } from '@/lib/db/schema/entities';
import { PartCategories, Parts, Plates, PartCategoryAssignments, Machines, Tools, ToolMachines, ToolMaterials, Jobs, PlateJobs } from '@/lib/db/schema/cam';
import { PracticeWorkspaces, TutorialProgress } from '@/lib/db/schema/tutorial';
import { client } from '@/lib/aws';
import { demoUsesFusion, demoMachineName } from '@/lib/demo/mode';
import recorded from './arrangement.json';
export const TOUR_LAST_STEP = 9;
export type Practice = typeof PracticeWorkspaces.$inferSelect;
const asset = (file: string) => readFile(path.join(process.cwd(), 'public/demo-assets', file));
export async function seedPractice(owner: string, mode: 'onboarding' | 'demo') {
 const written:string[]=[];
 try { return await db.transaction(async tx => {
  await tx.select({id:user.id}).from(user).where(eq(user.id,owner)).for('update');
  if(mode==='demo') {
   const temporary=await tx.query.PracticeWorkspaces.findFirst({where:and(eq(PracticeWorkspaces.owner,owner),eq(PracticeWorkspaces.mode,'onboarding'))});
   if(temporary){await deletePracticeFiles(temporary.team_id);await tx.delete(Jobs).where(eq(Jobs.team_id,temporary.team_id));await tx.delete(Teams).where(eq(Teams.id,temporary.team_id));}
  }
  const existing = await tx.query.PracticeWorkspaces.findFirst({where:and(eq(PracticeWorkspaces.owner,owner),eq(PracticeWorkspaces.mode,mode))});
  if(existing){const prepared=await ensureDemoSamples(tx,existing,written);await tx.insert(TutorialProgress).values({user_id:owner,team_id:existing.team_id}).onConflictDoUpdate({target:TutorialProgress.user_id,set:{team_id:existing.team_id,step:0,completed_at:null}});return prepared;}
  const [team] = await tx.insert(Teams).values({name:mode==='demo'?'AutoCAM Demo Workspace':'AutoCAM Tutorial · Temporary',owner}).returning();
  await tx.insert(TeamMembers).values({team_id:team.id,user_id:owner,admin:true});
  const [material] = await tx.insert(Materials).values({team_id:team.id,name:'AL 6061'}).returning();
  await tx.update(Teams).set({box_tube_material_id:material.id}).where(eq(Teams.id,team.id));
  const [category] = await tx.insert(PartCategories).values({team_id:team.id,material:'AL 6061',thickness:0.125}).returning();
  const [part] = await tx.insert(Parts).values({category_id:category.id,name:'Tutorial battery plate',epic:'Robot demo',ticket:'',quantity:0,original_quantity:1}).returning();
  const [plate] = await tx.insert(Plates).values({category_id:category.id,name:'Tutorial plate',width:24,length:48,true_depth:.125}).returning();

  const [machine] = await tx.insert(Machines).values({team_id:team.id,name:demoMachineName(),can_run_plates:true,can_run_box_tubes:true,box_tube_default_orientation:'vertical'}).returning();
  const [tool] = await tx.insert(Tools).values({team_id:team.id,name:'AluminumIQ',default_selected:true}).returning();
  await tx.insert(ToolMaterials).values({tool_id:tool.id,material_id:material.id});
  await tx.insert(ToolMachines).values({tool_id:tool.id,machine_id:machine.id});
  const outline = await asset('battery-plate.dxf');
  const sourceLibrary=JSON.parse((await asset('aluminum-iq-tools.json')).toString());
  sourceLibrary.data=sourceLibrary.data.map((tool:Record<string,unknown>)=>({...tool,default_selected:true}));
  const library=Buffer.from(JSON.stringify(sourceLibrary));
  for(const entry of [{key:`teams/${team.id}/pc/${category.id}/parts/${part.id}`,body:outline,type:'application/dxf'},{key:`teams/${team.id}/tools/${tool.id}`,body:library,type:'application/json'}]) {
   written.push(entry.key);
   await client.send(new PutObjectCommand({Bucket:process.env.AUTOCAM_BUCKET,Key:entry.key,ACL:'private',Body:entry.body,ContentType:entry.type}));
  }
  const [practice] = await tx.insert(PracticeWorkspaces).values({team_id:team.id,owner,mode,category_id:category.id,part_id:part.id,plate_id:plate.id}).returning();
  await ensureDemoSamples(tx,practice,written);
  await tx.insert(TutorialProgress).values({user_id:owner,team_id:team.id}).onConflictDoUpdate({target:TutorialProgress.user_id,set:{team_id:team.id,step:0,completed_at:null}});
  return practice;
 }); } catch(error) {
  if(written.length) await client.send(new DeleteObjectsCommand({Bucket:process.env.AUTOCAM_BUCKET,Delete:{Objects:written.map(Key=>({Key}))}})).catch(()=>{});
  throw error;
 }
}
export const DEMO_EXTRA_TICKET='TUTORIAL-EXTRA';

async function ensureDemoSamples(tx:Transaction,practice:Practice,written:string[]) {
 const samples=await tx.query.Parts.findMany({where:and(eq(Parts.category_id,practice.category_id),eq(Parts.ticket,DEMO_EXTRA_TICKET))});
 if(samples.length)return practice;
 const occupied=await tx.query.PartCategoryAssignments.findFirst({where:eq(PartCategoryAssignments.plate_id,practice.plate_id)});
 let prepared=practice;
 if(occupied){const [plate]=await tx.insert(Plates).values({category_id:practice.category_id,name:'Walkthrough plate',width:24,length:48,true_depth:.125}).returning();
  const [updated]=await tx.update(PracticeWorkspaces).set({plate_id:plate.id}).where(eq(PracticeWorkspaces.team_id,practice.team_id)).returning();prepared=updated;}
 for(const sample of [{name:'Robot gusset',file:'robot-gusset.dxf'},{name:'Robot mounting rail',file:'robot-mounting-rail.dxf'}]){
  const [part]=await tx.insert(Parts).values({category_id:practice.category_id,name:sample.name,epic:'Robot demo',ticket:DEMO_EXTRA_TICKET,quantity:1,original_quantity:1}).returning();
  const key=`teams/${practice.team_id}/pc/${practice.category_id}/parts/${part.id}`;written.push(key);
  await client.send(new PutObjectCommand({Bucket:process.env.AUTOCAM_BUCKET,Key:key,ACL:'private',Body:await asset(sample.file),ContentType:'application/dxf'}));
 }
 return prepared;
}
export async function recordedJob(tx: Transaction, practice: Practice, kind: 'plate:arrange'|'plate:cam', payload: Record<string,unknown>) {
 const assignment = await tx.query.PartCategoryAssignments.findMany({where:eq(PartCategoryAssignments.plate_id,practice.plate_id),columns:{part_id:true,quantity:true}});
 const plate = await tx.query.Plates.findFirst({where:eq(Plates.id,practice.plate_id)});
 if(!plate || assignment.length!==1 || assignment[0].part_id!==practice.part_id || assignment[0].quantity!==1 || plate.width!==24 || plate.length!==48 || plate.true_depth!==.125) throw new Error('Restore the tutorial plate preset to view its saved result.');
 if(kind==='plate:cam') {
  const library=JSON.parse((await asset('aluminum-iq-tools.json')).toString());
  const expected=library.data.map((t:{guid:string})=>t.guid).sort();
  const selected=Array.isArray(payload.tool_items)?payload.tool_items.map((t:{tool_guid:string})=>t.tool_guid).sort():[];
  if(JSON.stringify(selected)!==JSON.stringify(expected))throw new Error('This saved tutorial result uses the full preset library. Select all nine tools to view it.');
 }
 const saved=(await tx.query.Jobs.findMany({where:and(eq(Jobs.team_id,practice.team_id),eq(Jobs.kind,kind))})).find(job=>(job.payload as Record<string,unknown>)._recorded_tutorial===true&&job.response!==null);
 if(saved)return saved.id;
 const step = await asset('battery-plate.step');
 const arrangement = {...structuredClone(recorded.arrangement), inputs:{...recorded.arrangement.inputs,
  assignments:[{part_id:practice.part_id,quantity:1}], files:{[String(practice.part_id)]:createHash('sha256').update(step).digest('hex')}}};
 const [job] = await tx.insert(Jobs).values({team_id:practice.team_id,kind,payload:{...payload,_recorded_tutorial:true},response:kind==='plate:arrange'?{arrangement,recorded_tutorial:true}:{program_count:2,review_required:true,recorded_tutorial:true}}).returning();
 await tx.insert(PlateJobs).values({job_id:job.id,plate_id:practice.plate_id});
 return job.id;
}
export async function deletePracticeFiles(teamId:number) {
 const Prefix=`teams/${teamId}/`;
 // Only this discarded tutorial team's objects are removed; no shared preset is touched.
 let token: string|undefined;
 do {
  const page=await client.send(new ListObjectsV2Command({Bucket:process.env.AUTOCAM_BUCKET,Prefix,ContinuationToken:token}));
  const objects=(page.Contents??[]).flatMap(o=>o.Key?[{Key:o.Key}]:[]);
  if(objects.length) await client.send(new DeleteObjectsCommand({Bucket:process.env.AUTOCAM_BUCKET,Delete:{Objects:objects}}));
  token=page.NextContinuationToken;
 }while(token);
}
/** Whether this practice team goes away when its tour ends. Demo teams stay only where the demo uses Fusion. */
export function discardedAtEnd(practice:Practice|null|undefined) {
 return !!practice&&(practice.mode==='onboarding'||!demoUsesFusion());
}
/**
 * Deletes a finished practice team and its files. A guest's identity goes with it,
 * which also ends the guest session.
 */
export async function discardPractice(tx:Transaction,practice:Practice,owner:string,guest:boolean) {
 await deletePracticeFiles(practice.team_id);
 await tx.delete(Jobs).where(eq(Jobs.team_id,practice.team_id));
 await tx.delete(Teams).where(eq(Teams.id,practice.team_id));
 if(guest) await tx.delete(user).where(eq(user.id,owner));
}
export async function finishTutorial(owner:string,guest=false) {
 return db.transaction(async tx=>{
  const [progress]=await tx.select().from(TutorialProgress).where(eq(TutorialProgress.user_id,owner)).for('update');
  if(!progress) return {mode:'onboarding',finished:true};
  if(progress.completed_at) {const existing=progress.team_id?await tx.query.PracticeWorkspaces.findFirst({where:and(eq(PracticeWorkspaces.team_id,progress.team_id),eq(PracticeWorkspaces.owner,owner))}):null;return {mode:existing?.mode??'onboarding',finished:true};}
  const practice=progress.team_id?await tx.query.PracticeWorkspaces.findFirst({where:and(eq(PracticeWorkspaces.team_id,progress.team_id),eq(PracticeWorkspaces.owner,owner))}):null;
  if(progress.step<TOUR_LAST_STEP) throw new Error('Finish the tutorial steps first.');
  if(practice){
   // The sheet sent to CAM is deleted as cut before the tour ends.
   const sent=(await tx.select({nest:Plates.nest}).from(Plates).where(and(eq(Plates.category_id,practice.category_id),isNotNull(Plates.nest)))).some(sheet=>!!(sheet.nest as {locked?:unknown}|null)?.locked);
   if(sent)throw new Error('Download the CAM and delete the sent sheet before finishing.');
  }
  const removed=discardedAtEnd(practice);
  if(practice&&removed) await discardPractice(tx,practice,owner,guest&&practice.mode==='demo');
  await tx.update(TutorialProgress).set({completed_at:new Date(),team_id:removed?null:practice?.team_id??null}).where(eq(TutorialProgress.user_id,owner));
  return {mode:practice?.mode??'onboarding',finished:true,removed};
 });
}
