import { beforeEach, describe, expect, test, vi } from 'vitest';
import library from '../../public/demo-assets/aluminum-iq-tools.json';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import db from '@/lib/db';
import { user } from '@/lib/db/schema/auth';
import { Teams } from '@/lib/db/schema/core';
import { TeamKeys } from '@/lib/db/schema/entities';
import { PracticeWorkspaces, TutorialProgress } from '@/lib/db/schema/tutorial';
import { Jobs,PartCategoryAssignments,Plates } from '@/lib/db/schema/cam';
import { auth } from '@/lib/auth/server';
import { client } from '@/lib/aws';
import { createKeyDigest } from '@/lib/auth/keyDigest';
import { scopeNames as scopes } from '@/lib/scopes';
import { seedPractice, finishTutorial, recordedJob } from './practice';
import { practiceClaimRead } from './claims';
import { Request as Claim } from '@/lib/api/jobs';
vi.spyOn(auth.api,'getSession').mockResolvedValue(null);
vi.spyOn(client,'send').mockResolvedValue({} as never);
let owner:string,token:string,keyId:number,team:number;
beforeEach(async()=>{
 owner=randomUUID();token=randomUUID();await db.insert(user).values({id:owner,email:owner+'@example.test',name:'Tour test',emailVerified:true});
 [team]=(await db.insert(Teams).values({owner,name:'Working team'}).returning()).map(t=>t.id);
 const [key]=await db.insert(TeamKeys).values({team_id:team,name:'runner',digest:createKeyDigest(token),is_fusion_server:true,scopes:[scopes.jobs.process]}).returning();keyId=key.id;
 process.env.AUTOCAM_DEMO_RUNNER_KEY_ID=String(keyId);
});
const request=()=>new NextRequest('http://localhost:3000/api/jobs/request',{method:'POST',headers:{authorization:'Bearer '+token}});
const params={params:Promise.resolve(undefined)};
describe('Recorded onboarding and live demo are isolated',()=>{
 test('onboarding starts with an empty plate and no Fusion work or runner credentials',async()=>{
  const practice=await seedPractice(owner,'onboarding');
  const jobs=await db.query.Jobs.findMany({where:eq(Jobs.team_id,practice.team_id)});
  expect(jobs).toHaveLength(0);expect(await db.query.PartCategoryAssignments.findMany({where:eq(PartCategoryAssignments.plate_id,practice.plate_id)})).toHaveLength(0);
  expect(await db.query.TeamKeys.findMany({where:eq(TeamKeys.team_id,practice.team_id)})).toHaveLength(0);
  expect((await seedPractice(owner,'onboarding')).team_id).toBe(practice.team_id);
 });
 test('even a malicious pending onboarding job is never claimed',async()=>{
  const practice=await seedPractice(owner,'onboarding');
  await db.insert(Jobs).values({team_id:practice.team_id,kind:'plate:cam',payload:{}});
  expect((await Claim(request(),params)).status).toBe(204);
  const pending=await db.query.Jobs.findFirst({where:eq(Jobs.team_id,practice.team_id)});expect(pending?.claimed_by).toBeNull();
 });
 test('only configured runner can claim a live demo job',async()=>{
  const practice=await seedPractice(owner,'demo');
  const [job]=await db.insert(Jobs).values({team_id:practice.team_id,kind:'plate:arrange',payload:{plate_id:practice.plate_id}}).returning();
  delete process.env.AUTOCAM_DEMO_RUNNER_KEY_ID;expect((await Claim(request(),params)).status).toBe(204);
  process.env.AUTOCAM_DEMO_RUNNER_KEY_ID=String(keyId);
  const response=await Claim(request(),params);expect(response.status).toBe(200);expect((await response.json()).id).toBe(job.id);
 });
 test('delegated reads require exact live claim, target team, and unexpired lease',async()=>{
  const practice=await seedPractice(owner,'demo');
  await db.insert(Jobs).values({team_id:practice.team_id,kind:'plate:arrange',payload:{plate_id:practice.plate_id}});
  const response=await Claim(request(),params);const claim=await response.json();
  const credentials={keyDigest:createKeyDigest(token),readClaim:{id:claim.id,token:claim.claim_token}};
  await db.transaction(async tx=>{
   expect(await practiceClaimRead(tx,credentials,practice.team_id)).toBe(true);
   expect(await practiceClaimRead(tx,{...credentials,readClaim:{...credentials.readClaim,token:'wrong'}},practice.team_id)).toBe(false);
   expect(await practiceClaimRead(tx,credentials,team)).toBe(false);
   expect(await practiceClaimRead(tx,{keyDigest:credentials.keyDigest},practice.team_id)).toBe(false);
   await tx.update(Jobs).set({payload:{_claim:{token:claim.claim_token,expires_at:0}}}).where(eq(Jobs.id,claim.id));
   expect(await practiceClaimRead(tx,credentials,practice.team_id)).toBe(false);
  });
 });
 test('finish deletes only temporary team and keeps onboarding completion',async()=>{
  const practice=await seedPractice(owner,'onboarding');
  const [sheet]=await db.insert(Plates).values({category_id:practice.category_id,name:'Nest sheet a',width:24,length:48,true_depth:.125,nest:{key:'a',position:0,origin:'nest',auto:true,mill_id:null,edge:null,spacing:null,pins:{},locked:{at:new Date().toISOString(),margins:{edge:.5,spacing:.25},counts:{},placed:[]}}}).returning();
  await db.update(TutorialProgress).set({step:9}).where(eq(TutorialProgress.user_id,owner));
  await expect(finishTutorial(owner)).rejects.toThrow('delete the sent sheet');
  await db.delete(Plates).where(eq(Plates.id,sheet.id));
  expect((await finishTutorial(owner)).finished).toBe(true);
  expect(await db.query.Teams.findFirst({where:eq(Teams.id,practice.team_id)})).toBeUndefined();
  expect(await db.query.Teams.findFirst({where:eq(Teams.id,team)})).toBeDefined();
  expect((await db.query.TutorialProgress.findFirst({where:eq(TutorialProgress.user_id,owner)}))?.completed_at).toBeTruthy();
  expect(await db.query.PracticeWorkspaces.findFirst({where:eq(PracticeWorkspaces.team_id,practice.team_id)})).toBeUndefined();
 });
 test('saved CAM refuses a changed tool selection instead of implying a new result',async()=>{
  const practice=await seedPractice(owner,'onboarding');
  await db.insert(PartCategoryAssignments).values({category_id:practice.category_id,plate_id:practice.plate_id,part_id:practice.part_id,quantity:1});
  await expect(db.transaction(tx=>recordedJob(tx,practice,'plate:cam',{tool_items:[]}))).rejects.toThrow('Select all nine tools');
 });
 test('legacy saved tutorial output still reuses its existing history row',async()=>{
  const practice=await seedPractice(owner,'onboarding');
  await db.insert(PartCategoryAssignments).values({category_id:practice.category_id,plate_id:practice.plate_id,part_id:practice.part_id,quantity:1});
  await db.transaction(tx=>recordedJob(tx,practice,'plate:arrange',{}));
  await db.transaction(tx=>recordedJob(tx,practice,'plate:cam',{tool_items:library.data.map(t=>({tool_guid:t.guid}))}));
  const jobs=await db.query.Jobs.findMany({where:eq(Jobs.team_id,practice.team_id)});
  const cam=jobs.find(job=>job.kind==='plate:cam')!;
  const replay=await db.transaction(tx=>recordedJob(tx,practice,'plate:cam',cam.payload as Record<string,unknown>));
  expect(replay).toBe(cam.id);
  expect(await db.query.Jobs.findMany({where:eq(Jobs.team_id,practice.team_id)})).toHaveLength(2);
 });
 test('persistent demo survives tour completion where the demo uses Fusion',async()=>{
  process.env.AUTOCAM_GUEST_DEMO_FUSION='true';
  const practice=await seedPractice(owner,'demo');
  await db.update(TutorialProgress).set({step:9}).where(eq(TutorialProgress.user_id,owner));
  expect((await finishTutorial(owner)).mode).toBe('demo');
  expect(await db.query.Teams.findFirst({where:eq(Teams.id,practice.team_id)})).toBeDefined();
  delete process.env.AUTOCAM_GUEST_DEMO_FUSION;
 });
 test('a tour-only demo team is deleted at completion, but the signed-in account stays',async()=>{
  delete process.env.AUTOCAM_GUEST_DEMO_FUSION;
  const practice=await seedPractice(owner,'demo');
  await db.update(TutorialProgress).set({step:9}).where(eq(TutorialProgress.user_id,owner));
  expect(await finishTutorial(owner)).toMatchObject({mode:'demo',removed:true});
  expect(await db.query.Teams.findFirst({where:eq(Teams.id,practice.team_id)})).toBeUndefined();
  expect(await db.query.user.findFirst({where:eq(user.id,owner)})).toBeDefined();
 });
});
