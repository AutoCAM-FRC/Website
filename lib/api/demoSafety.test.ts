import { beforeEach, describe, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import db from '../db';
import { user } from '../db/schema/auth';
import { Teams, Materials } from '../db/schema/core';
import { TeamKeys, TeamMembers } from '../db/schema/entities';
import { Parts, Plates, PartCategories, PartCategoryAssignments, Jobs, Drafts } from '../db/schema/cam';
import { auth } from '../auth/server';
import { createKeyDigest } from '../auth/keyDigest';
import { checkUserTeam } from './common';
import { PUT as Assign } from './pc/assignments';
import { POST as Queue } from './plates/jobs';
import { Request, Complete, Heartbeat, SingleGET as GetJob } from './jobs';
import keyRouter from './teams/keys';
import { POST as CreateCategory, PATCH as PatchCategory } from './pc';
import { POST as CreatePlate, PATCH as PatchPlate } from './plates';
import { POST as CreateDraft, PATCH as PatchDraft, FINALIZE as FinalizeDraft, GET as ListDrafts } from './drafts';
import { scopeNames as scopes } from '../scopes';
vi.spyOn(auth.api,'getSession').mockResolvedValue(null);
let token:string,team:number,other:number,category:number,plate:number,part:number,second:number;
function req(path:string, body?:object, claim?:{id:number;claim_token:string}) {
 const headers:Record<string,string>={authorization:`Bearer ${token}`};
 if(body)headers['content-type']='application/json';
 if(claim){headers['x-autocam-job-id']=String(claim.id);headers['x-autocam-claim-token']=claim.claim_token;}
 return new NextRequest('http://127.0.0.1'+path,{method:'POST',headers,body:body?JSON.stringify(body):undefined});
}
const params=(id?:number)=>({params:Promise.resolve(id?{id}:undefined)});
beforeEach(async()=>{
 token=randomUUID();const uid=randomUUID();
 await db.insert(user).values({id:uid,email:uid+'@example.test',name:'Review'});
 [team,other]=(await db.insert(Teams).values([{name:uid,owner:uid},{name:uid+'other',owner:uid}]).returning()).map(t=>t.id);
 await db.insert(TeamKeys).values({team_id:team,name:uid,digest:createKeyDigest(token),scopes:[scopes.jobs.create,scopes.jobs.process,scopes.jobs.read,scopes.pc.assignments.write]});
 await db.insert(Materials).values({team_id:team,name:'AL 6061'});
 [category]=(await db.insert(PartCategories).values({team_id:team,material:'AL 6061',thickness:.125}).returning()).map(p=>p.id);
 [plate]=(await db.insert(Plates).values({category_id:category,name:'Test',width:24,length:48,true_depth:.125}).returning()).map(p=>p.id);
 [part,second]=(await db.insert(Parts).values([{category_id:category,name:'A',epic:'e',ticket:'t',quantity:3,original_quantity:3},{category_id:category,name:'B',epic:'e',ticket:'t',quantity:1,original_quantity:1}]).returning()).map(p=>p.id);
});
describe('Team and inventory boundaries',()=>{
 test('API keys cannot authorize another team',async()=>{
  await expect(db.transaction(tx=>checkUserTeam(tx as never,{keyDigest:createKeyDigest(token)},other))).rejects.toMatchObject({status:403});
  await expect(db.transaction(tx=>checkUserTeam(tx as never,{keyDigest:createKeyDigest(token)},team))).resolves.toBeUndefined();
 });
 test('batch assignment fails without partially reserving another part',async()=>{
  const res=await Assign(req('/assign',{plate_id:plate,assignments:[{part_id:part,quantity:2},{part_id:second,quantity:2}]}),params(category));
  expect(res.status).toBe(409);
  expect((await db.query.Parts.findFirst({where:eq(Parts.id,part)}))?.quantity).toBe(3);
  expect(await db.select().from(PartCategoryAssignments).where(eq(PartCategoryAssignments.plate_id,plate))).toHaveLength(0);
 });
 test('reservation retries are idempotent and releasing restores inventory',async()=>{
  const body={plate_id:plate,assignments:[{part_id:part,quantity:2}]};
  expect((await Assign(req('/assign',body),params(category))).status).toBe(204);
  expect((await Assign(req('/assign',body),params(category))).status).toBe(204);
  expect((await db.query.Parts.findFirst({where:eq(Parts.id,part)}))?.quantity).toBe(1);
  expect((await Assign(req('/assign',{plate_id:plate,assignments:[]}),params(category))).status).toBe(204);
  expect((await db.query.Parts.findFirst({where:eq(Parts.id,part)}))?.quantity).toBe(3);
 });
 test('empty plate and invalid quantities never enter the queue',async()=>{
  expect((await Queue(req('/queue',{type:'arrange'}),params(plate))).status).toBe(422);
  expect((await Assign(req('/assign',{plate_id:plate,part_id:part,quantity:1.5}),params(category))).status).toBe(422);
 });
 test('active jobs prevent reassignment and duplicate enqueue',async()=>{
  await Assign(req('/assign',{plate_id:plate,part_id:part,quantity:1}),params(category));
  expect((await Queue(req('/queue',{type:'arrange'}),params(plate))).status).toBe(201);
  expect((await Queue(req('/queue',{type:'arrange'}),params(plate))).status).toBe(409);
  expect((await Assign(req('/assign',{plate_id:plate,part_id:part,quantity:2}),params(category))).status).toBe(409);
 });
});
describe('API key editing',()=>{
 test('updates the requested key and cannot move it into another team',async()=>{
  const own=await db.query.Teams.findFirst({where:eq(Teams.id,team)});
  await db.insert(TeamMembers).values({team_id:team,user_id:own!.owner,admin:true});
  const [key]=await db.insert(TeamKeys).values({team_id:team,name:'Specific target',digest:createKeyDigest(randomUUID()),scopes:[]}).returning();
  const caller=keyRouter.createCaller({session:{user:{id:own!.owner,emailVerified:true}},apiKey:undefined} as never);
  await caller.update({id:key.id,team_id:team,name:'Updated target'});
  expect((await db.query.TeamKeys.findFirst({where:eq(TeamKeys.id,key.id)}))?.name).toBe('Updated target');
  await expect(caller.update({id:key.id,team_id:other,name:'Moved'})).rejects.toMatchObject({code:'FORBIDDEN'});
  expect((await db.query.TeamKeys.findFirst({where:eq(TeamKeys.id,key.id)}))?.team_id).toBe(team);
 });
});
describe('Job claims',()=>{
 test('failed CAM jobs never receive a signed download URL',async()=>{
  const [job]=await db.insert(Jobs).values({team_id:team,kind:'box_tube',payload:{box_tube_id:1},response:{error:'Tool too short'}}).returning();
  const response=await GetJob(new NextRequest('http://localhost/api/jobs/'+job.id,{headers:{authorization:'Bearer '+token}}),params(job.id));
  expect(response.status).toBe(200);
  const result=await response.json();
  expect(result.response.error).toBe('Tool too short');
  expect(result).not.toHaveProperty('file');
 });

 async function queued(){const [j]=await db.insert(Jobs).values({team_id:team,kind:'plate:arrange',payload:{}}).returning();return j;}
 test('one outstanding claim per key and job-specific completion',async()=>{
  await queued();await queued();
  const response=await Request(req('/request'),params());expect(response.status).toBe(200);
  const claim=await response.json();expect(claim.claim_token).toBeTruthy();
  expect((await Request(req('/request'),params())).status).toBe(204);
  expect((await Heartbeat(req('/heartbeat',undefined,{...claim,claim_token:'wrong'}),params())).status).toBe(403);
  expect((await Heartbeat(req('/heartbeat',undefined,claim),params())).status).toBe(204);
  const form=new FormData();form.set('data',JSON.stringify({error:'Controlled test failure',excess_parts:[]}));
  const completion=new NextRequest('http://127.0.0.1/complete',{method:'POST',headers:{authorization:`Bearer ${token}`,'x-autocam-job-id':String(claim.id),'x-autocam-claim-token':claim.claim_token},body:form});
  expect((await Complete(completion,params())).status).toBe(204);
  const next=await (await Request(req('/request'),params())).json();expect(next.id).not.toBe(claim.id);
  // A late duplicate completion for the old claim cannot finish the new claim.
  expect((await Complete(req('/complete',undefined,claim),params())).status).toBe(204);
  expect((await db.query.Jobs.findFirst({where:eq(Jobs.id,next.id)}))?.response).toBeNull();
 });
 test('expired work is failed visibly and never silently re-executed',async()=>{
  await queued();const claim=await (await Request(req('/request'),params())).json();
  await db.update(Jobs).set({payload:{_claim:{token:claim.claim_token,expires_at:Date.now()-1}}}).where(eq(Jobs.id,claim.id));
  expect((await Heartbeat(req('/heartbeat',undefined,claim),params())).status).toBe(409);
  expect((await Request(req('/request'),params())).status).toBe(204);
  expect((await db.query.Jobs.findFirst({where:eq(Jobs.id,claim.id)}))?.response).toMatchObject({error:expect.stringContaining('stopped responding')});
 });
});


describe('Category mistakes return actionable validation errors',()=>{
 async function categoryScopes(names:string[]) {
  await db.update(TeamKeys).set({scopes:names}).where(eq(TeamKeys.digest,createKeyDigest(token)));
 }
 test('a read-only category key cannot create a category',async()=>{
  await categoryScopes([scopes.pc.read]);
  expect((await CreateCategory(req('/api/pc',{material:'AL 6061',thickness:.25}),params())).status).toBe(403);
 });
 test('zero, negative and unreasonable thicknesses cannot be saved',async()=>{
  await categoryScopes([scopes.pc.read,scopes.pc.write]);
  for(const thickness of [0,-.125,101]) {
   expect((await CreateCategory(req('/api/pc',{material:'AL 6061',thickness}),params())).status).toBe(422);
  }
 });
 test('a mistyped material is rejected with a corrective message',async()=>{
  await categoryScopes([scopes.pc.read,scopes.pc.write]);
  const response=await CreateCategory(req('/api/pc',{material:'AL 606I',thickness:.25}),params());
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({message:expect.stringContaining('configured material')});
 });
 test('category edits cannot introduce invalid thickness or material',async()=>{
  await categoryScopes([scopes.pc.write]);
  expect((await PatchCategory(req('/api/pc/'+category,{thickness:0}),params(category))).status).toBe(422);
  expect((await PatchCategory(req('/api/pc/'+category,{material:'typo'}),params(category))).status).toBe(422);
  expect((await db.query.PartCategories.findFirst({where:eq(PartCategories.id,category)}))?.thickness).toBe(.125);
 });
});


describe('Stock and draft mistake recovery',()=>{
 async function authorize(names:string[]) {
  await db.update(TeamKeys).set({scopes:names}).where(eq(TeamKeys.digest,createKeyDigest(token)));
 }
 test('valid category input trims whitespace and remains editable',async()=>{
  await authorize([scopes.pc.write]);
  const response=await CreateCategory(req('/api/pc',{material:'  AL 6061  ',thickness:.25}),params());
  expect(response.status).toBe(201);
  const {id}=await response.json();
  expect((await db.query.PartCategories.findFirst({where:eq(PartCategories.id,id)}))?.material).toBe('AL 6061');
  expect((await PatchCategory(req('/api/pc/'+id,{thickness:.375}),params(id))).status).toBe(204);
 });
 test('stock thinner than the part is rejected on both creation and edit',async()=>{
  await authorize([scopes.plates.write]);
  const response=await CreatePlate(req('/api/pc/plates',{name:'Too thin',width:24,length:48,true_depth:.1}),params(category));
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({message:expect.stringContaining('thinner')});
  expect((await PatchPlate(req('/api/plates/'+plate,{true_depth:.1}),params(plate))).status).toBe(422);
  expect((await db.query.Plates.findFirst({where:eq(Plates.id,plate)}))?.true_depth).toBe(.125);
  expect((await PatchPlate(req('/api/plates/'+plate,{true_depth:.13}),params(plate))).status).toBe(204);
  expect((await CreatePlate(req('/api/pc/plates',{name:'Valid',width:24,length:48,true_depth:.13}),params(category))).status).toBe(201);
 });
 test('inline draft categories cannot bypass material and thickness checks',async()=>{
  await authorize([scopes.drafts.write]);
  for(const pending_category of [{material:'AL 6061',thickness:0},{material:'AL 606I',thickness:.125}]) {
   const form=new FormData();form.set('data',JSON.stringify({type:'part',pending_category}));
   const request=new NextRequest('http://127.0.0.1/api/drafts',{method:'POST',headers:{authorization:`Bearer ${token}`},body:form});
   expect((await CreateDraft(request,params())).status).toBe(422);
  }
  expect(await db.select().from(Drafts).where(eq(Drafts.team_id,team))).toHaveLength(0);
 });
 test('saved legacy draft errors remain correctable and cannot finalize invalid categories',async()=>{
  await authorize([scopes.drafts.read,scopes.drafts.write]);
  const owner=await db.query.Teams.findFirst({where:eq(Teams.id,team)});
  const [draft]=await db.insert(Drafts).values({team_id:team,user_id:owner!.owner,type:'part',name:'Legacy',epic:'Test',ticket:'Test',quantity:1,has_file:true,pending_category:{material:'AL 6061',thickness:0}}).returning();
  expect((await ListDrafts(req('/api/drafts'),params())).status).toBe(200);
  expect((await FinalizeDraft(req('/api/drafts/finalize'),params(draft.id))).status).toBe(422);
  expect((await PatchDraft(req('/api/drafts/'+draft.id,{pending_category:{material:'AL 606I',thickness:.125}}),params(draft.id))).status).toBe(422);
  expect((await PatchDraft(req('/api/drafts/'+draft.id,{pending_category:{material:'AL 6061',thickness:.125}}),params(draft.id))).status).toBe(204);
  expect((await db.query.Drafts.findFirst({where:eq(Drafts.id,draft.id)}))?.pending_category).toEqual({material:'AL 6061',thickness:.125});
 });
});
