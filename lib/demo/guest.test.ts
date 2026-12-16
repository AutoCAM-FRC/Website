import { beforeEach,describe,expect,test,vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import db from '@/lib/db';
import { user } from '@/lib/db/schema/auth';
import { TeamKeys } from '@/lib/db/schema/entities';
import { Teams } from '@/lib/db/schema/core';
import { Jobs, Parts, PartCategoryAssignments, Plates, Machines, Tools } from '@/lib/db/schema/cam';
import { DemoGuests,DemoLimits } from '@/lib/db/schema/guest';
import { PracticeWorkspaces } from '@/lib/db/schema/tutorial';
import { auth } from '@/lib/auth/server';
import { client } from '@/lib/aws';
import transporter from '@/lib/mailer';
import { POST as Start,DELETE as SignOut } from '@/app/api/demo/session/route';
import { POST as Enable } from '@/app/api/demo/access/route';
import { POST as Claim } from '@/app/api/demo/claim/route';
import { POST as TutorialStep } from '@/app/api/tutorial/route';
import { POST as Arrange } from '@/lib/api/plates/jobs';
import { PUT as NestPut, PostCam as NestCam } from '@/lib/api/nest';
import { SingleGET as GetJob } from '@/lib/api/jobs';
import { readGuest,GUEST_COOKIE,tokenHash } from './identity';
import { reserveGuestJob,guestMutationAllowed } from './limits';
import { cleanupExpiredGuests } from './cleanup';
import { guardGuestRequest } from './request';
import { getAppSession } from '@/lib/auth/session';
import { TutorialProgress } from '@/lib/db/schema/tutorial';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { verifyTurnstile } from './turnstile';
const session=vi.spyOn(auth.api,'getSession').mockResolvedValue(null);
const storageMock=vi.spyOn(client,'send').mockResolvedValue({} as never);
const used=new Set<string>();
const provider=vi.spyOn(globalThis,'fetch').mockImplementation(async(_url,init)=>{const body=JSON.parse(String(init?.body));const valid=body.response!=='invalid'&&!used.has(body.response);used.add(body.response);return Response.json({success:valid,hostname:body.response==='bad-host'?'evil.test':'localhost',action:body.response.startsWith('live-')?'demo-live':'demo-start'});});
function request(path:string,body:object,cookie='',ip='test-'+randomUUID(),origin='http://localhost:3000',method='POST'){return new NextRequest('http://localhost:3000'+path,{method,headers:{origin,'x-real-ip':ip,'content-type':'application/json',cookie},body:JSON.stringify(body)});}
async function start(ip?:string){const r=await Start(request('/api/demo/session',{token:'start-'+randomUUID()},'',ip));expect(r.status).toBe(200);const cookie=r.headers.get('set-cookie')!.split(';')[0];return {cookie,guest:(await readGuest(new Headers({cookie})))!,practice:(await r.json()).practice,response:r};}
async function prepareLive(a:Awaited<ReturnType<typeof start>>){await db.update(TutorialProgress).set({completed_at:new Date()}).where(eq(TutorialProgress.user_id,a.guest.user_id));await db.insert(PartCategoryAssignments).values({category_id:a.practice.category_id,plate_id:a.practice.plate_id,part_id:a.practice.part_id,quantity:1});}
const params=(id:number)=>({params:Promise.resolve({id:String(id)})});
beforeEach(async()=>{storageMock.mockResolvedValue({} as never);session.mockResolvedValue(null);used.clear();process.env.AUTOCAM_GUEST_DEMO_ENABLED='true';process.env.AUTOCAM_GUEST_DEMO_FUSION='true';process.env.TURNSTILE_SITE_KEY='unit-site';process.env.TURNSTILE_SECRET_KEY='unit-secret';await db.delete(Jobs);await db.delete(Teams);await db.delete(user);await db.delete(DemoLimits);});
describe('Protected email-free guest demo',()=>{
 test('the tour sends its nest sheet to saved results: no live verification, no Fusion jobs',async()=>{
  const a=await start();const extras=await db.query.Parts.findMany({where:eq(Parts.category_id,a.practice.category_id)});
  const [uploaded]=await db.insert(Parts).values({category_id:a.practice.category_id,name:'My tutorial upload',epic:'Tutorial',ticket:'TUTORIAL',quantity:1,original_quantity:1}).returning();
  const onSheet=[uploaded,...extras.filter(part=>part.ticket==='TUTORIAL-EXTRA')];
  storageMock.mockImplementation(async command=>{if(command instanceof GetObjectCommand){if(command.input.Key!.includes('/tools/')){const library=JSON.parse(await readFile(path.join(process.cwd(),'public/demo-assets/aluminum-iq-tools.json'),'utf8'));library.data=library.data.map((tool:Record<string,unknown>)=>({...tool,default_selected:true}));return {Body:{transformToByteArray:async()=>Buffer.from(JSON.stringify(library))}} as never;}const id=Number(command.input.Key!.split('/').pop());const part=onSheet.find(part=>part.id===id)!;const file=part.name==='Robot gusset'?'robot-gusset.dxf':part.name==='Robot mounting rail'?'robot-mounting-rail.dxf':'battery-plate.dxf';return {Body:{transformToByteArray:()=>readFile(path.join(process.cwd(),'public/demo-assets',file))}} as never;}return {} as never;});
  const category=a.practice.category_id;
  // Save one 24 × 48 sheet, as the nest page does.
  const sheet={key:'s1',length:48,width:24,auto:true,mill_id:null,edge:null,spacing:null,pins:{}};
  expect((await NestPut(request(`/api/pc/${category}/nest`,{version:0,defaults:{mill_id:null,edge:.5,spacing:null},held:{},group_order:[],sheets:[sheet]},a.cookie,undefined,undefined,'PUT'),params(category))).status).toBe(200);
  const plate=(await db.query.Plates.findMany({where:eq(Plates.category_id,category)})).find(p=>p.nest)!;
  const machine=await db.query.Machines.findFirst({where:eq(Machines.team_id,a.practice.team_id)});const tool=await db.query.Tools.findFirst({where:eq(Tools.team_id,a.practice.team_id)});const library=JSON.parse(await readFile(path.join(process.cwd(),'public/demo-assets/aluminum-iq-tools.json'),'utf8'));
  const placed=onSheet.map((part,i)=>({key:`${part.id}`,partId:part.id,x:1+i*7,y:1,rotated:false,length:6,width:6,angle:0,tx:1+i*7,ty:1}));
  const tools=(items:{guid:string}[])=>({machine_id:machine!.id,tool_ids:[tool!.id],tool_items:items.map(item=>({tool_id:tool!.id,tool_guid:item.guid}))});
  const send=(body:object)=>NestCam(request(`/api/pc/${category}/nest/cam`,{plate_id:plate.id,margins:{edge:.5,spacing:.25},placed,...body},a.cookie),params(category));
  // Not the preset tools: refused, and the sheet stays unlocked with nothing queued.
  expect((await send(tools(library.data.slice(1)))).status).toBe(422);
  expect(await db.query.Jobs.findMany({where:eq(Jobs.team_id,a.practice.team_id)})).toHaveLength(0);
  expect(((await db.query.Plates.findFirst({where:eq(Plates.id,plate.id)}))?.nest as {locked?:unknown}).locked).toBeFalsy();
  // The preset: a saved layout check and its saved CAM, at once, and nothing for the Runner.
  expect((await send(tools(library.data))).status).toBe(201);
  const jobs=await db.query.Jobs.findMany({where:eq(Jobs.team_id,a.practice.team_id),orderBy:Jobs.id});
  expect(jobs.map(job=>job.kind)).toEqual(['plate:arrange','plate:cam']);
  expect(jobs.every(job=>job.response!==null&&job.claimed_by===null&&(job.payload as Record<string,unknown>)._recorded_tutorial===true)).toBe(true);
  expect((jobs[1].payload as Record<string,number>)._tutorial_ready_at).toBeGreaterThan(Date.now());
  expect((jobs[0].response as {arrangement:{placements:unknown[]}}).arrangement.placements).toHaveLength(3);
  expect((await readGuest(new Headers({cookie:a.cookie})))?.live_verified_at).toBeNull();
  // Other sheet sizes don't get the saved result.
  await db.update(Plates).set({width:12}).where(eq(Plates.id,plate.id));
  expect((await Arrange(request(`/api/plates/${plate.id}/jobs`,{type:'arrange'},a.cookie),params(plate.id))).status).toBe(422);
 });
 test('tutorial cannot skip CAM or download, or finish while the sent sheet remains',async()=>{
  const a=await start();const progress=()=>eq(TutorialProgress.user_id,a.guest.user_id);
  await db.update(TutorialProgress).set({step:7}).where(progress());
  expect((await TutorialStep(request('/api/tutorial',{action:'step',step:8},a.cookie))).status).toBe(409);
  const [sheet]=await db.insert(Plates).values({category_id:a.practice.category_id,name:'Nest sheet a',width:24,length:48,true_depth:.125,nest:{key:'a',position:0,origin:'nest',auto:true,mill_id:null,edge:null,spacing:null,pins:{},locked:{at:new Date().toISOString(),margins:{edge:.5,spacing:.25},counts:{},placed:[]}}}).returning();
  const [job]=await db.insert(Jobs).values({team_id:a.practice.team_id,kind:'plate:cam',payload:{_recorded_tutorial:true},response:{program_count:3}}).returning();
  const {PlateJobs}=await import('@/lib/db/schema/cam');await db.insert(PlateJobs).values({plate_id:sheet.id,job_id:job.id});
  expect((await TutorialStep(request('/api/tutorial',{action:'step',step:8},a.cookie))).status).toBe(200);
  expect((await TutorialStep(request('/api/tutorial',{action:'step',step:9},a.cookie))).status).toBe(409);
  expect((await TutorialStep(request('/api/tutorial',{action:'step',step:9,download:true},a.cookie))).status).toBe(200);
  expect((await TutorialStep(request('/api/tutorial',{action:'finish'},a.cookie))).status).toBe(409);
  await db.delete(PlateJobs).where(eq(PlateJobs.plate_id,sheet.id));await db.delete(Plates).where(eq(Plates.id,sheet.id));
  expect((await TutorialStep(request('/api/tutorial',{action:'finish'},a.cookie))).status).toBe(200);
 });
 test('invalid bot tokens create no users or workspaces',async()=>{expect((await Start(request('/api/demo/session',{token:'invalid'}))).status).toBe(403);expect(await db.query.DemoGuests.findMany()).toHaveLength(0);expect(await db.query.user.findMany()).toHaveLength(0);});
 test('requires the correct hostname and action and rejects token replay',async()=>{await expect(verifyTurnstile('bad-host','demo-start')).rejects.toThrow('could not be verified');await expect(verifyTurnstile('start-wrong-action','demo-live')).rejects.toThrow('could not be verified');await verifyTurnstile('start-once','demo-start');await expect(verifyTurnstile('start-once','demo-start')).rejects.toThrow('could not be verified');});
 test('creates a hashed private cookie, without verifying an email',async()=>{const a=await start();expect(a.response.headers.get('set-cookie')).toContain('HttpOnly');expect(a.response.headers.get('set-cookie')).toContain('Secure');expect(a.response.headers.get('set-cookie')).toContain('SameSite=lax');expect(a.cookie.startsWith(GUEST_COOKIE+'=')).toBe(true);expect(a.guest.token_hash).toBe(tokenHash(a.cookie.split('=')[1]));const person=await db.query.user.findFirst({where:eq(user.id,a.guest.user_id)});expect(person?.emailVerified).toBe(false);expect((await getAppSession(new Headers({cookie:a.cookie})))?.guest).toBe(true);});
 test('requires a separate check before first live Fusion work',async()=>{const a=await start();await prepareLive(a);const r=await Arrange(request(`/api/plates/${a.practice.plate_id}/jobs`,{type:'arrange'},a.cookie),params(a.practice.plate_id));expect(r.status).toBe(403);expect(r.headers.get('x-autocam-demo-check')).toBe('required');expect((await db.query.Jobs.findMany()).every(j=>j.response!==null)).toBe(true);});
 test('allows live work after verification and enforces one active job across a guest workspace',async()=>{const a=await start();await prepareLive(a);expect((await Enable(request('/api/demo/access',{token:'live-'+randomUUID()},a.cookie))).status).toBe(200);expect((await Arrange(request(`/api/plates/${a.practice.plate_id}/jobs`,{type:'arrange'},a.cookie),params(a.practice.plate_id))).status).toBe(201);await expect(db.transaction(tx=>reserveGuestJob(tx,a.guest.user_id))).rejects.toThrow('already has a Fusion job');});
 test('six daily steps survive job deletion and cannot be bypassed by deleting results',async()=>{const a=await start();await db.update(DemoGuests).set({live_verified_at:new Date()}).where(eq(DemoGuests.user_id,a.guest.user_id));for(let n=0;n<6;n++)await db.transaction(tx=>reserveGuestJob(tx,a.guest.user_id));await db.delete(Jobs).where(eq(Jobs.team_id,a.practice.team_id));await expect(db.transaction(tx=>reserveGuestJob(tx,a.guest.user_id))).rejects.toThrow('allowance');});
 test('new cookies do not bypass shared IP creation limits',async()=>{const ip='same-network';await start(ip);await start(ip);await start(ip);expect((await Start(request('/api/demo/session',{token:'start-fourth'},'',ip))).status).toBe(429);});
 test('queue admission rejects guests when ten jobs are already waiting',async()=>{const a=await start();await db.update(DemoGuests).set({live_verified_at:new Date()}).where(eq(DemoGuests.user_id,a.guest.user_id));const [other]=await db.insert(Teams).values({owner:a.guest.user_id,name:'queue fixture'}).returning();for(let n=0;n<10;n++)await db.insert(Jobs).values({team_id:other.id,kind:'plate:arrange',payload:{}});await expect(db.transaction(tx=>reserveGuestJob(tx,a.guest.user_id))).rejects.toThrow('Fusion is busy');});
 test('guest cookies cannot read another workspace result',async()=>{const a=await start();const b=await start();const [job]=await db.insert(Jobs).values({team_id:b.practice.team_id,kind:'plate:arrange',payload:{},response:{}}).returning();const r=await GetJob(new NextRequest(`http://localhost:3000/api/jobs/${job!.id}`,{headers:{cookie:a.cookie}}),params(job!.id));expect(r.status).toBe(403);});
 test('rejects cross-site guest setup and refuses large bodies before parsing multipart data',async()=>{expect((await Start(request('/api/demo/session',{token:'start-cross'},'','ip','https://evil.test'))).status).toBe(403);const a=await start();const req=new NextRequest('http://localhost:3000/api/drafts/1/file',{method:'PATCH',headers:{'content-length':String(22*1024*1024)},body:'x'});await expect(guardGuestRequest(req,a.guest.user_id)).rejects.toThrow('20 MB');});
 test('expiry revokes access and cleanup removes only the temporary guest workspace',async()=>{const a=await start();await db.update(DemoGuests).set({expires_at:new Date(Date.now()-1000)}).where(eq(DemoGuests.user_id,a.guest.user_id));expect(await readGuest(new Headers({cookie:a.cookie}))).toBeNull();expect(await cleanupExpiredGuests()).toBe(1);expect(await db.query.Teams.findFirst({where:eq(Teams.id,a.practice.team_id)})).toBeUndefined();expect(await db.query.user.findFirst({where:eq(user.id,a.guest.user_id)})).toBeUndefined();});
 test('cleanup waits for an active runner lease instead of removing its inputs',async()=>{const a=await start();await db.insert(TeamKeys).values({team_id:a.practice.team_id,name:'test runner',digest:'test-runner-digest',scopes:[],is_fusion_server:true});const [job]=await db.insert(Jobs).values({team_id:a.practice.team_id,kind:'plate:arrange',claimed_by:'test-runner-digest',payload:{_claim:{token:'active',expires_at:Date.now()+60000}}}).returning();await db.update(DemoGuests).set({expires_at:new Date(Date.now()-1000)}).where(eq(DemoGuests.user_id,a.guest.user_id));expect(await cleanupExpiredGuests()).toBe(0);expect(await db.query.Teams.findFirst({where:eq(Teams.id,a.practice.team_id)})).toBeDefined();await db.update(Jobs).set({payload:{_claim:{token:'active',expires_at:Date.now()-1}}}).where(eq(Jobs.id,job.id));expect(await cleanupExpiredGuests()).toBe(1);});
 test('a verified account can keep its guest team, while the old guest cookie is revoked',async()=>{const a=await start();const id=randomUUID();const [person]=await db.insert(user).values({id,name:'Real account',email:id+'@example.test',emailVerified:true}).returning();session.mockResolvedValue({user:person,session:{}} as never);const r=await Claim(request('/api/demo/claim',{},a.cookie));expect(r.status).toBe(200);expect((await r.json()).team_id).toBe(a.practice.team_id);expect((await db.query.Teams.findFirst({where:eq(Teams.id,a.practice.team_id)}))?.owner).toBe(id);expect(await readGuest(new Headers({cookie:a.cookie}))).toBeNull();expect((await db.query.PracticeWorkspaces.findFirst({where:eq(PracticeWorkspaces.team_id,a.practice.team_id)}))?.owner).toBe(id);});
 test('repeated successful claims return the retained team after the cookie is cleared',async()=>{const a=await start();const id=randomUUID();await db.insert(user).values({id,name:'Keep twice',email:id+'@example.test',emailVerified:true});session.mockResolvedValue({user:{id,emailVerified:true}} as never);const first=await Claim(request('/api/demo/claim',{},a.cookie));expect(first.status).toBe(200);const second=await Claim(request('/api/demo/claim',{}));expect(second.status).toBe(200);expect((await second.json()).team_id).toBe(a.practice.team_id);expect(await db.query.DemoGuests.findMany()).toHaveLength(0);});
 test('an unverified normal account cannot claim a guest workspace',async()=>{const a=await start();session.mockResolvedValue({user:{id:'unverified',emailVerified:false},session:{}} as never);expect((await Claim(request('/api/demo/claim',{},a.cookie))).status).toBe(403);});
 test('only upload, part and job mutations are available to guests',()=>{expect(guestMutationAllowed('/api/teams/1/boxTubes')).toBe(true);expect(guestMutationAllowed('/api/teams/1/pc')).toBe(true);for(const path of ['/api/teams/1/invites','/api/teams/1/members','/api/teams/1','/api/machines/1','/api/tools/1'])expect(guestMutationAllowed(path)).toBe(false);});
 test('parallel admission cannot start two guest jobs',async()=>{const a=await start();await db.update(DemoGuests).set({live_verified_at:new Date()}).where(eq(DemoGuests.user_id,a.guest.user_id));const submit=()=>db.transaction(async tx=>{await reserveGuestJob(tx,a.guest.user_id);await tx.insert(Jobs).values({team_id:a.practice.team_id,kind:'plate:arrange',payload:{}});});const attempts=await Promise.allSettled([submit(),submit()]);expect(attempts.filter(x=>x.status==='fulfilled')).toHaveLength(1);});
 test('expired guest jobs are excluded from runner claims',async()=>{const a=await start();const key='expired-guest-runner';const {createKeyDigest}=await import('@/lib/auth/keyDigest');const {scopeNames}=await import('@/lib/scopes');const [team]=await db.insert(Teams).values({owner:a.guest.user_id,name:'runner source'}).returning();const [runner]=await db.insert(TeamKeys).values({team_id:team.id,name:'runner',digest:createKeyDigest(key),scopes:[scopeNames.jobs.process],is_fusion_server:true}).returning();process.env.AUTOCAM_DEMO_RUNNER_KEY_ID=String(runner.id);await db.insert(Jobs).values({team_id:a.practice.team_id,kind:'plate:arrange',payload:{}});await db.update(DemoGuests).set({expires_at:new Date(Date.now()-1000)}).where(eq(DemoGuests.user_id,a.guest.user_id));const {Request:claim}=await import('@/lib/api/jobs');const r=await claim(new NextRequest('http://localhost:3000/api/jobs/request',{method:'POST',headers:{authorization:'Bearer '+key}}),{params:Promise.resolve(undefined)});expect(r.status).toBe(204);});
 test('signing out revokes the guest token on the server',async()=>{const a=await start();expect((await SignOut(request('/api/demo/session',{},a.cookie))).status).toBe(200);expect(await readGuest(new Headers({cookie:a.cookie}))).toBeNull();});
 test('guest placeholder identities never send verification or reset mail',async()=>{const a=await start();const person=await db.query.user.findFirst({where:eq(user.id,a.guest.user_id)});const mail=vi.spyOn(transporter,'sendMail').mockResolvedValue({} as never);await auth.api.sendVerificationEmail({body:{email:person!.email,callbackURL:'/verify-email'}});await auth.api.requestPasswordReset({body:{email:person!.email,redirectTo:'/reset-password'}});expect(mail).not.toHaveBeenCalled();mail.mockRestore();});
 test('verification service failure does not open guest access',async()=>{provider.mockRejectedValueOnce(new Error('network'));expect((await Start(request('/api/demo/session',{token:'start-outage'}))).status).toBe(503);expect(await db.query.DemoGuests.findMany()).toHaveLength(0);});
});
describe('Tour-only demo, where guests get no Fusion server',()=>{
 beforeEach(()=>{delete process.env.AUTOCAM_GUEST_DEMO_FUSION;});
 async function atLastStep(){const a=await start();await db.update(TutorialProgress).set({step:9}).where(eq(TutorialProgress.user_id,a.guest.user_id));return a;}
 async function gone(a:Awaited<ReturnType<typeof start>>){
  expect(await db.query.Teams.findFirst({where:eq(Teams.id,a.practice.team_id)})).toBeUndefined();
  expect(await db.query.user.findFirst({where:eq(user.id,a.guest.user_id)})).toBeUndefined();
  expect(await readGuest(new Headers({cookie:a.cookie}))).toBeNull();
 }
 test('finishing the tour deletes the demo team, the guest and the cookie',async()=>{
  const a=await atLastStep();const r=await TutorialStep(request('/api/tutorial',{action:'finish'},a.cookie));
  expect(r.status).toBe(200);expect(await r.json()).toMatchObject({mode:'demo',removed:true});
  expect(r.headers.get('set-cookie')).toMatch(new RegExp(GUEST_COOKIE+'=;.*Max-Age=0'));
  await gone(a);
 });
 test('skipping the tour deletes the demo the same way',async()=>{
  const a=await start();const r=await TutorialStep(request('/api/tutorial',{action:'skip'},a.cookie));
  expect(await r.json()).toMatchObject({mode:'demo',removed:true,kept:false});await gone(a);
 });
 test('guests cannot start Fusion jobs, even after the bot check',async()=>{
  const a=await start();await prepareLive(a);await db.update(DemoGuests).set({live_verified_at:new Date()}).where(eq(DemoGuests.user_id,a.guest.user_id));
  await expect(db.transaction(tx=>reserveGuestJob(tx,a.guest.user_id))).rejects.toMatchObject({status:403});
  const r=await Arrange(request(`/api/plates/${a.practice.plate_id}/jobs`,{type:'arrange'},a.cookie),params(a.practice.plate_id));
  expect(r.status).toBe(403);expect(await db.query.Jobs.findMany({where:eq(Jobs.team_id,a.practice.team_id)})).toHaveLength(0);
 });
});
