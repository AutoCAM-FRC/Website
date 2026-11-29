import { and, eq } from 'drizzle-orm';
import type { Transaction } from '@/lib/db';
import type { AuthType } from '@/lib/auth/server';
import { PracticeWorkspaces } from '@/lib/db/schema/tutorial';
import { TeamKeys } from '@/lib/db/schema/entities';
import { Jobs } from '@/lib/db/schema/cam';
import { expired, ownsClaim } from '@/lib/api/jobClaims';
export async function practiceClaimRead(tx:Transaction, auth:AuthType, team:number) {
 if(!auth.readClaim || !auth.keyDigest) return false;
 const key=await tx.query.TeamKeys.findFirst({where:eq(TeamKeys.digest,auth.keyDigest)});
 if(!key || key.id!==Number(process.env.AUTOCAM_DEMO_RUNNER_KEY_ID)) return false;
 const workspace=await tx.query.PracticeWorkspaces.findFirst({where:and(eq(PracticeWorkspaces.team_id,team),eq(PracticeWorkspaces.mode,'demo'))});
 if(!workspace) return false;
 const job=await tx.query.Jobs.findFirst({where:eq(Jobs.id,auth.readClaim.id)});
 return !!job && job.team_id===team && job.claimed_by===auth.keyDigest && job.response===null && !expired(job) && ownsClaim(job.payload,auth.readClaim.token);
}
