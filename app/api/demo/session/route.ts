import { NextRequest,NextResponse } from 'next/server';
import { randomBytes,randomUUID } from 'node:crypto';
import { eq,gt,sql } from 'drizzle-orm';
import db from '@/lib/db';
import { user } from '@/lib/db/schema/auth';
import { DemoGuests } from '@/lib/db/schema/guest';
import { auth } from '@/lib/auth/server';
import { GUEST_COOKIE,GUEST_LIFETIME_MS,tokenHash,trustedIpHash,guestSession,readGuest,DemoError } from '@/lib/demo/identity';
import { consume } from '@/lib/demo/limits';
import { verifyTurnstile } from '@/lib/demo/turnstile';
import { seedPractice } from '@/lib/tutorial/practice';
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(req:NextRequest){return reply(await guestSession(req.headers));}
export async function POST(req:NextRequest){
 if(req.headers.get('origin')!==new URL(process.env.BASE_URL!).origin)return reply({message:'Open the demo on AutoCAM.'},403);
 try{
  if(process.env.AUTOCAM_GUEST_DEMO_ENABLED!=='true')throw new DemoError(503,'Guest access is temporarily unavailable.');
  if((await auth.api.getSession({headers:req.headers}))?.user.emailVerified)return reply({message:'Use your existing signed-in workspace.'},409);
  const existing=await readGuest(req.headers);if(existing)return reply({practice:await seedPractice(existing.user_id,'demo')});
  let token:unknown;try{token=(await req.json()).token;}catch{return reply({message:'Complete the bot check.'},422);}
  await db.transaction(async tx=>{await consume(tx,'check:global',300,Date.now(),60000);await consume(tx,'check:ip:'+trustedIpHash(req.headers),20,Date.now(),60000);});
  await verifyTurnstile(token,'demo-start');const ip=trustedIpHash(req.headers);const opaque=randomBytes(32).toString('hex');const owner=randomUUID();const now=new Date();const expires=new Date(now.getTime()+GUEST_LIFETIME_MS);
  await db.transaction(async tx=>{
   await consume(tx,'create:global',100);await consume(tx,'create:ip:'+ip,3);
   const [{value}]=await tx.select({value:sql<number>`count(*)::int`}).from(DemoGuests).where(gt(DemoGuests.expires_at,now));
   if(value>=100)throw new DemoError(429,'The demo is busy. Please try again later.');
   await tx.insert(user).values({id:owner,name:'Demo visitor',email:`guest-${owner}@demo.invalid`,emailVerified:false});
   await tx.insert(DemoGuests).values({token_hash:tokenHash(opaque),user_id:owner,ip_hash:ip,created_at:now,expires_at:expires});
  });
  let practice;try{practice=await seedPractice(owner,'demo');}catch{await db.delete(user).where(eq(user.id,owner));throw new DemoError(503,'Could not prepare your demo. Please try again later.');}
  const response=reply({practice,expiresAt:expires});response.cookies.set(GUEST_COOKIE,opaque,{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:GUEST_LIFETIME_MS/1000});return response;
 }catch(error){if(error instanceof DemoError)return reply({message:error.message},error.status);console.error('Guest demo setup failed');return reply({message:'Could not open the demo. Please try again.'},503);}
}
export async function DELETE(req:NextRequest){if(req.headers.get('origin')!==new URL(process.env.BASE_URL!).origin)return reply({},403);const guest=await readGuest(req.headers);if(guest)await db.update(DemoGuests).set({expires_at:new Date(),live_verified_at:null}).where(eq(DemoGuests.token_hash,guest.token_hash));const response=reply({signedOut:true});response.cookies.set(GUEST_COOKIE,'',{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:0});return response;}
