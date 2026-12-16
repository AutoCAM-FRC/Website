import { and,eq,isNull,sql } from 'drizzle-orm';
import type { Transaction } from '@/lib/db';
import { DemoGuests,DemoLimits } from '@/lib/db/schema/guest';
import { Jobs } from '@/lib/db/schema/cam';
import { PracticeWorkspaces } from '@/lib/db/schema/tutorial';
import { DemoError } from './identity';
import { demoUsesFusion } from './mode';
const DAY=86400000;
export async function consume(tx:Transaction,key:string,maximum:number,now=Date.now(),windowMs=DAY){
 const fullKey=key+':'+windowMs+':'+Math.floor(now/windowMs);
 const [row]=await tx.insert(DemoLimits).values({key:fullKey,count:1,expires_at:new Date((Math.floor(now/windowMs)+2)*windowMs)}).onConflictDoUpdate({target:DemoLimits.key,set:{count:sql`${DemoLimits.count}+1`},setWhere:sql`${DemoLimits.count}<${maximum}`}).returning();
 if(!row)throw new DemoError(429,windowMs<DAY?'Too many requests. Please wait a minute and try again.':'Today’s demo allowance has been reached. Please try again tomorrow.');
}
export async function reserveGuestJob(tx:Transaction,owner:string|undefined){
 if(!owner)return;
 const [guest]=await tx.select().from(DemoGuests).where(eq(DemoGuests.user_id,owner)).for('update');if(!guest)return;
 if(process.env.AUTOCAM_GUEST_DEMO_ENABLED!=='true')throw new DemoError(503,'Guest Fusion access is currently closed.');
 if(!demoUsesFusion())throw new DemoError(403,'The demo uses saved results only. Create an account to run your own parts through Fusion.');
 if(guest.expires_at.getTime()<=Date.now())throw new DemoError(401,'This guest workspace has expired. Open the demo again.');
 if(!guest.live_verified_at)throw new DemoError(403,'Complete the bot check before your first Fusion job.');
 // Serialize admission across guests, so concurrent requests cannot exceed the global queue cap.
 await tx.insert(DemoLimits).values({key:'queue-lock',count:0,expires_at:new Date('2100-01-01')}).onConflictDoNothing();
 await tx.select().from(DemoLimits).where(eq(DemoLimits.key,'queue-lock')).for('update');
 const workspace=await tx.query.PracticeWorkspaces.findFirst({where:and(eq(PracticeWorkspaces.owner,owner),eq(PracticeWorkspaces.mode,'demo'))});
 if(!workspace)throw new DemoError(403,'Open your demo workspace first.');
 const active=await tx.query.Jobs.findFirst({where:and(eq(Jobs.team_id,workspace.team_id),isNull(Jobs.response))});
 if(active)throw new DemoError(409,'Your demo already has a Fusion job running or waiting. Let it finish before starting another.');
 const [{value}]=await tx.select({value:sql<number>`count(*)::int`}).from(Jobs).where(isNull(Jobs.response));
 if(value>=10)throw new DemoError(429,'Fusion is busy. Please try again when the queue is shorter.');
 await consume(tx,'jobs:guest:'+owner,6);await consume(tx,'jobs:ip:'+guest.ip_hash,12);await consume(tx,'jobs:global',60);
}
export async function reserveGuestUpload(tx:Transaction,owner:string|undefined,bytes:number){
 if(!owner)return;const [guest]=await tx.select().from(DemoGuests).where(eq(DemoGuests.user_id,owner)).for('update');if(!guest)return;
 if(bytes>20*1024*1024)throw new DemoError(413,'Guest STEP files must be 20 MB or smaller.');
 await consume(tx,'uploads:guest:'+owner,20);await consume(tx,'uploads:ip:'+guest.ip_hash,40);await consume(tx,'uploads:global',200);
}
export function guestMutationAllowed(path:string){return /^\/api\/(?:drafts|parts|pc|plates|boxTubes|jobs)(?:\/|$)/.test(path)||/^\/api\/teams\/\d+\/(?:drafts|boxTubes|pc)(?:\/|$)/.test(path);}
