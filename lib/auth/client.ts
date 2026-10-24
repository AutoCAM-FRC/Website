import { createAuthClient } from "better-auth/client";
export const accountAuthClient = createAuthClient({baseURL:process.env.BASE_URL});
export const authClient = {
 ...accountAuthClient,
 async getSession(){
  const real=await accountAuthClient.getSession();if(real.data?.user.emailVerified)return real;
  try{const response=await fetch('/api/demo/session',{cache:'no-store'});const data=response.ok?await response.json():null;if(data)return {...real,data:data as NonNullable<typeof real.data>,error:null};}catch{}
  return real;
 },
 async signOut(...args:Parameters<typeof accountAuthClient.signOut>){await fetch('/api/demo/session',{method:'DELETE'});return accountAuthClient.signOut(...args);}
};
