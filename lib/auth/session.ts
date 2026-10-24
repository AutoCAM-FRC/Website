import { auth } from './server';
import { guestSession } from '@/lib/demo/identity';
const sessions=new WeakMap<Headers,Promise<Awaited<ReturnType<typeof resolveSession>>>>();
async function resolveSession(headers:Headers){const session=await auth.api.getSession({headers});if(session?.user.emailVerified)return {...session,guest:false};const guest=await guestSession(headers);return guest??(session?{...session,guest:false}:null);}
export function getAppSession(headers:Headers){let value=sessions.get(headers);if(!value){value=resolveSession(headers);sessions.set(headers,value);}return value;}
