import { NextRequest,NextResponse } from 'next/server';
import { and,eq } from 'drizzle-orm';
import db from '@/lib/db';
import { auth } from '@/lib/auth/server';
import { readGuest,GUEST_COOKIE,DemoError } from '@/lib/demo/identity';
import { DemoGuests } from '@/lib/db/schema/guest';
import { PracticeWorkspaces,TutorialProgress } from '@/lib/db/schema/tutorial';
import { Teams } from '@/lib/db/schema/core';
import { TeamMembers } from '@/lib/db/schema/entities';
import { user } from '@/lib/db/schema/auth';
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(req:NextRequest){
 if(req.headers.get('origin')!==new URL(process.env.BASE_URL!).origin)return reply({},403);
 const real=await auth.api.getSession({headers:req.headers});if(!real)return reply({message:'Sign in to keep this workspace.'},401);if(!real.user.emailVerified)return reply({message:'Verify your account email to keep this workspace.'},403);
 const keptResponse=async()=>{const kept=await db.query.PracticeWorkspaces.findFirst({where:and(eq(PracticeWorkspaces.owner,real.user.id),eq(PracticeWorkspaces.mode,'demo'))});if(!kept)return null;const response=reply({team_id:kept.team_id});response.cookies.set(GUEST_COOKIE,'',{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:0});return response;};
 const candidate=await readGuest(req.headers);if(!candidate)return await keptResponse()??reply({message:'This guest session expired. Its workspace can no longer be claimed.'},410);
 try{
 const result=await db.transaction(async tx=>{
  const [guest]=await tx.select().from(DemoGuests).where(eq(DemoGuests.token_hash,candidate.token_hash)).for('update');if(!guest||guest.expires_at<=new Date())throw new DemoError(410,'This guest workspace expired.');
  const workspace=await tx.query.PracticeWorkspaces.findFirst({where:and(eq(PracticeWorkspaces.owner,guest.user_id),eq(PracticeWorkspaces.mode,'demo'))});if(!workspace)throw new DemoError(410,'The guest workspace is unavailable.');
  // Keep the team's files and job history in place; only ownership moves.
  await tx.update(Teams).set({owner:real.user.id,name:'AutoCAM Demo Workspace'}).where(eq(Teams.id,workspace.team_id));
  await tx.insert(TeamMembers).values({team_id:workspace.team_id,user_id:real.user.id,admin:true}).onConflictDoNothing();
  const prior=await tx.query.PracticeWorkspaces.findFirst({where:and(eq(PracticeWorkspaces.owner,real.user.id),eq(PracticeWorkspaces.mode,'demo'))});
  if(prior)throw new DemoError(409,'Your account already has a demo workspace. Sign in with a different account to keep this guest workspace.');
  await tx.update(PracticeWorkspaces).set({owner:real.user.id}).where(eq(PracticeWorkspaces.team_id,workspace.team_id));
  const progress=await tx.query.TutorialProgress.findFirst({where:eq(TutorialProgress.user_id,guest.user_id)});
  await tx.insert(TutorialProgress).values({user_id:real.user.id,step:progress?.step??0,completed_at:progress?.completed_at??null,team_id:workspace.team_id}).onConflictDoUpdate({target:TutorialProgress.user_id,set:{step:progress?.step??0,completed_at:progress?.completed_at??null,team_id:workspace.team_id}});
  // Drafts refer to their author; transfer them before deleting the guest identity.
  const {Drafts}=await import('@/lib/db/schema/cam');await tx.update(Drafts).set({user_id:real.user.id}).where(eq(Drafts.user_id,guest.user_id));
  await tx.delete(user).where(eq(user.id,guest.user_id));return {team_id:workspace.team_id};
 });
 const response=reply(result);response.cookies.set(GUEST_COOKIE,'',{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:0});return response;
 }catch(error){if(error instanceof DemoError&&error.status===410){const kept=await keptResponse();if(kept)return kept;}return reply({message:error instanceof DemoError?error.message:'Could not keep this workspace. Please retry.'},error instanceof DemoError?error.status:503);}
}
