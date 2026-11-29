import { createHash,createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import db from '@/lib/db';
import { DemoGuests } from '@/lib/db/schema/guest';
import { user } from '@/lib/db/schema/auth';
export const GUEST_COOKIE='__Host-autocam-demo';
export const GUEST_LIFETIME_MS=24*60*60*1000;
export class DemoError extends Error { constructor(public status:number,message:string){super(message);} }
export function tokenHash(value:string){return createHash('sha256').update(value).digest('hex');}
export function cookieToken(headers:Headers){const match=headers.get('cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(GUEST_COOKIE+'='));return match?.slice(GUEST_COOKIE.length+1);}
export function trustedIpHash(headers:Headers){
 // NPM overwrites X-Real-IP. Never trust a visitor's X-Forwarded-For chain.
 const ip=headers.get('x-real-ip')??'unknown';
 const secret=process.env.API_KEY_DIGEST_SECRET;if(!secret)throw new DemoError(503,'Demo access is temporarily unavailable.');
 return createHmac('sha256',secret).update('guest-ip:'+ip).digest('hex');
}
export async function readGuest(headers:Headers){const token=cookieToken(headers);if(!token||!/^[a-f0-9]{64}$/.test(token))return null;const guest=await db.query.DemoGuests.findFirst({where:eq(DemoGuests.token_hash,tokenHash(token))});return guest&&guest.expires_at.getTime()>Date.now()?guest:null;}
export async function guestSession(headers:Headers){
 const guest=await readGuest(headers);if(!guest)return null;const person=await db.query.user.findFirst({where:eq(user.id,guest.user_id)});if(!person)return null;
 return {guest:true,user:person,session:{id:'demo:'+guest.user_id,token:'',userId:guest.user_id,expiresAt:guest.expires_at,createdAt:guest.created_at,updatedAt:guest.created_at,ipAddress:null,userAgent:null}};
}
