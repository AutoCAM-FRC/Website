import { tutorialResultReady } from '@/lib/tutorial/cachedDemo';
import { getAppSession } from '@/lib/auth/session';
import { NextRequest, NextResponse } from 'next/server';
import { and, eq, desc } from 'drizzle-orm';
import db from '@/lib/db';
import { TutorialProgress, PracticeWorkspaces } from '@/lib/db/schema/tutorial';
import { Parts, Jobs, PartCategoryAssignments, PlateJobs } from '@/lib/db/schema/cam';
import { seedPractice, finishTutorial, discardPractice, discardedAtEnd, TOUR_LAST_STEP, DEMO_EXTRA_TICKET } from '@/lib/tutorial/practice';
import { demoUsesFusion } from '@/lib/demo/mode';
import { GUEST_COOKIE } from '@/lib/demo/identity';
const reply=(data:object,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(req:NextRequest) {
 const session=await getAppSession(req.headers);
 if(!session) return reply({signedIn:false},401);
 if(!session.user.emailVerified&&!session.guest) return reply({verify:true,email:session.user.email});
 const progress=await db.query.TutorialProgress.findFirst({where:eq(TutorialProgress.user_id,session.user.id)});
 const practice=progress?.team_id?await db.query.PracticeWorkspaces.findFirst({where:and(eq(PracticeWorkspaces.team_id,progress.team_id),eq(PracticeWorkspaces.owner,session.user.id))}):null;
 const jobs=practice?await db.query.Jobs.findMany({where:eq(Jobs.team_id,practice.team_id),orderBy:desc(Jobs.id),columns:{id:true,kind:true,payload:true,response:true}}):[];
 const parts=practice?await db.query.Parts.findMany({where:eq(Parts.category_id,practice.category_id),columns:{id:true,ticket:true}}):[];
 const interactive=!!practice&&parts.some(part=>part.ticket===DEMO_EXTRA_TICKET);
 const links=practice?await db.query.PlateJobs.findMany({where:eq(PlateJobs.plate_id,practice.plate_id),columns:{job_id:true}}):[];
 const currentJobs=jobs.filter(job=>links.some(link=>link.job_id===job.id));
 const assignments=practice?await db.query.PartCategoryAssignments.findMany({where:eq(PartCategoryAssignments.plate_id,practice.plate_id)}):[];
 const uploadedParts=parts.filter(part=>part.id!==practice?.part_id&&part.ticket!==DEMO_EXTRA_TICKET);
 const placed=uploadedParts.some(part=>assignments.some(row=>row.part_id===part.id&&row.quantity>0))&&parts.filter(part=>part.ticket===DEMO_EXTRA_TICKET).every(part=>assignments.some(row=>row.part_id===part.id&&row.quantity===1));
 const succeeded=(response:unknown)=>!!response&&!(response as {error?:unknown}).error;
 return reply({keepsDemo:demoUsesFusion(),interactive,placed,required:!!progress&&!progress.completed_at,step:progress?.step??0,practice:practice??null,uploaded:uploadedParts.length>0,arranged:currentJobs.some(j=>j.kind==='plate:arrange'&&succeeded(j.response)&&tutorialResultReady(j.payload)),jobsDeleted:currentJobs.length===0,camReady:currentJobs.some(j=>j.kind==='plate:cam'&&succeeded(j.response)&&tutorialResultReady(j.payload))});
}
export async function POST(req:NextRequest) {
 if(req.headers.get('origin')!==new URL(process.env.BASE_URL??req.url).origin) return reply({message:'Open the tutorial on AutoCAM.'},403);
 const session=await getAppSession(req.headers);
 if(!session) return reply({message:'Sign in first.'},401);
 if(!session.user.emailVerified&&!session.guest) return reply({message:'Verify your email first.'},403);
 let body:{action?:string;mode?:string;step?:number;download?:boolean};try{body=await req.json();}catch{return reply({message:'Invalid tutorial request.'},422);}
 const owner=session.user.id;
 if(body.action==='start') {
  const mode=body.mode==='demo'?'demo':'onboarding';
  if(session.guest&&mode!=='demo')return reply({message:'Guest access is available in the demo workspace.'},403);
  if(mode==='onboarding') {const prior=await db.query.TutorialProgress.findFirst({where:eq(TutorialProgress.user_id,owner)});if(prior?.completed_at)return reply({message:'Your onboarding is already complete.'},409);}
  return reply({practice:await seedPractice(owner,mode)});
 }
 try {
  if(body.action==='finish') return ended(await finishTutorial(owner,!!session.guest),!!session.guest);
  if(body.action==='skip') return ended(await skipTutorial(owner,!!session.guest),!!session.guest);
  if(body.action!=='step'||!Number.isInteger(body.step)||body.step!<0||body.step!>TOUR_LAST_STEP)return reply({message:'Invalid tutorial step.'},422);
  const progress=await db.query.TutorialProgress.findFirst({where:eq(TutorialProgress.user_id,owner)});
  if(!progress||progress.completed_at||!progress.team_id) return reply({message:'Start the tutorial first.'},409);
  if(Math.abs(body.step!-progress.step)>1)return reply({message:'Continue through each tutorial step.'},409);
  // Gate forward moves on the persisted workflow, not the browser's polling state.
  if(body.step!>progress.step){
   const snapshot=await GET(req);const status=await snapshot.json();
   const valid=(progress.step!==2||status.uploaded)&&(progress.step!==4||!status.interactive||status.placed)&&(progress.step!==6||status.arranged)&&(progress.step!==7||status.camReady)&&(progress.step!==8||(status.camReady&&body.download===true));
   if(!valid)return reply({message:'Complete the highlighted action to continue.'},409);
  }
  const changed=await db.update(TutorialProgress).set({step:body.step}).where(and(eq(TutorialProgress.user_id,owner),eq(TutorialProgress.step,progress.step))).returning();
  if(!changed.length)return reply({message:'The tutorial moved forward. Please try again.'},409);
  return reply({step:body.step});
 }catch(error){return reply({message:error instanceof Error?error.message:'Tutorial could not finish.'},409);}
}

/** A guest whose demo was deleted has no session left, so drop the cookie too. */
function ended(result:{removed?:boolean},guest:boolean) {
 const response=reply(result);
 if(guest&&result.removed) response.cookies.set(GUEST_COOKIE,'',{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:0});
 return response;
}

/**
 * Ends the tour early and discards the practice workspace, so a signed-in user
 * goes on to create their own team. Guests keep the demo only where it uses
 * Fusion; otherwise the demo team and the guest are deleted, as at the end.
 */
async function skipTutorial(owner:string,guest:boolean) {
 const progress=await db.query.TutorialProgress.findFirst({where:eq(TutorialProgress.user_id,owner)});
 if(!progress||progress.completed_at) return {mode:'onboarding',finished:true,kept:false,removed:false};
 const practice=progress.team_id?await db.query.PracticeWorkspaces.findFirst({where:and(eq(PracticeWorkspaces.team_id,progress.team_id),eq(PracticeWorkspaces.owner,owner))}):null;
 // A signed-in user's demo team goes too: they go on to their own team.
 const keep=guest&&practice?.mode==='demo'&&!discardedAtEnd(practice);
 if(practice&&!keep) await db.transaction(tx=>discardPractice(tx,practice,owner,guest&&practice.mode==='demo'));
 await db.update(TutorialProgress).set({completed_at:new Date(),team_id:keep?practice!.team_id:null}).where(eq(TutorialProgress.user_id,owner));
 return {mode:practice?.mode??'onboarding',finished:true,kept:keep,removed:!!practice&&!keep};
}
