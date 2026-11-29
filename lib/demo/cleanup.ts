import { and,eq,lt,isNull } from 'drizzle-orm';
import db from '@/lib/db';
import { DemoGuests,DemoLimits } from '@/lib/db/schema/guest';
import { user } from '@/lib/db/schema/auth';
import { PracticeWorkspaces } from '@/lib/db/schema/tutorial';
import { Teams } from '@/lib/db/schema/core';
import { Jobs } from '@/lib/db/schema/cam';
import { claimFrom } from '@/lib/api/jobClaims';
import { deletePracticeFiles } from '@/lib/tutorial/practice';
export async function cleanupExpiredGuests(now=new Date()){
 const candidates=await db.query.DemoGuests.findMany({where:lt(DemoGuests.expires_at,now),limit:20});let removed=0;
 for(const candidate of candidates)await db.transaction(async tx=>{
  const [guest]=await tx.select().from(DemoGuests).where(eq(DemoGuests.token_hash,candidate.token_hash)).for('update',{skipLocked:true});
  if(!guest||guest.expires_at>now)return;
  const workspace=await tx.query.PracticeWorkspaces.findFirst({where:eq(PracticeWorkspaces.owner,guest.user_id)});
  if(workspace){
   const active=await tx.query.Jobs.findMany({where:and(eq(Jobs.team_id,workspace.team_id),isNull(Jobs.response))});
   if(active.some(j=>j.claimed_by&&(claimFrom(j.payload)?.expires_at??0)>now.getTime()))return;
   await deletePracticeFiles(workspace.team_id);await tx.delete(Jobs).where(eq(Jobs.team_id,workspace.team_id));await tx.delete(Teams).where(eq(Teams.id,workspace.team_id));
  }
  await tx.delete(user).where(eq(user.id,guest.user_id));removed++;
 });
 await db.delete(DemoLimits).where(lt(DemoLimits.expires_at,now));return removed;
}
