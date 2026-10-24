import { NextRequest,NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import db from '@/lib/db';
import { auth } from '@/lib/auth/server';
import { readGuest,DemoError } from '@/lib/demo/identity';
import { DemoGuests } from '@/lib/db/schema/guest';
import { TutorialProgress } from '@/lib/db/schema/tutorial';
import { consume } from '@/lib/demo/limits';
import { trustedIpHash } from '@/lib/demo/identity';
import { verifyTurnstile } from '@/lib/demo/turnstile';
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(req:NextRequest){
 const real=await auth.api.getSession({headers:req.headers});const guest=real?.user.emailVerified?null:await readGuest(req.headers);
 const progress=guest?await db.query.TutorialProgress.findFirst({where:eq(TutorialProgress.user_id,guest.user_id)}):null;
 return reply({signedIn:!!real?.user.emailVerified,guest:!!guest,liveVerified:!!guest?.live_verified_at,expiresAt:guest?.expires_at,tutorialRequired:!!progress&&!progress.completed_at,siteKey:process.env.AUTOCAM_GUEST_DEMO_ENABLED==='true'?process.env.TURNSTILE_SITE_KEY??null:null});
}
export async function POST(req:NextRequest){
 if(req.headers.get('origin')!==new URL(process.env.BASE_URL!).origin)return reply({message:'Open the demo on AutoCAM.'},403);
 const guest=await readGuest(req.headers);if(!guest)return reply({message:'Your guest session expired. Open the demo again.'},401);
 try{let token:unknown;try{token=(await req.json()).token;}catch{return reply({message:'Complete the bot check.'},422);}await db.transaction(async tx=>{await consume(tx,'check:global',300,Date.now(),60000);await consume(tx,'check:ip:'+trustedIpHash(req.headers),20,Date.now(),60000);});await verifyTurnstile(token,'demo-live');await db.update(DemoGuests).set({live_verified_at:new Date()}).where(eq(DemoGuests.token_hash,guest.token_hash));return reply({liveVerified:true});}
 catch(error){return reply({message:error instanceof DemoError?error.message:'Could not verify access.'},error instanceof DemoError?error.status:503);}
}
