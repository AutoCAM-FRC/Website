import { createAuthClient } from "better-auth/client";
import { genericOAuthClient } from "better-auth/client/plugins";
export const accountAuthClient = createAuthClient({baseURL:process.env.BASE_URL,plugins:[genericOAuthClient()]});
/** How long a sign-in check may take before callers stop waiting and treat it as failed. */
export const SESSION_TIMEOUT_MS = 12_000;
const guestMethods = {
 async getSession(){
  // Throws on timeout or network failure, so callers can tell "signed out" (no data, no error) from "couldn't check".
  const signal=AbortSignal.timeout(SESSION_TIMEOUT_MS);
  const real=await accountAuthClient.getSession({fetchOptions:{signal}});
  if(signal.aborted)throw new Error('AutoCAM did not answer the sign-in check.');
  if(real.data?.user.emailVerified)return real;
  try{const response=await fetch('/api/demo/session',{cache:'no-store',signal});const data=response.ok?await response.json():null;if(data)return {...real,data:data as NonNullable<typeof real.data>,error:null};}catch{}
  return real;
 },
 async signOut(...args:Parameters<typeof accountAuthClient.signOut>){await fetch('/api/demo/session',{method:'DELETE'});return accountAuthClient.signOut(...args);}
};
// Better Auth resolves endpoint namespaces lazily; spreading it loses signIn/signUp.
export const authClient = new Proxy(accountAuthClient, {
 get(target, property, receiver) {
  if (Object.prototype.hasOwnProperty.call(guestMethods, property)) return Reflect.get(guestMethods, property);
  return Reflect.get(target, property, receiver);
 }
});
