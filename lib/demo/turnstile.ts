import { DemoError } from './identity';
export async function verifyTurnstile(token:unknown,action:'demo-start'|'demo-live'){
 const secret=process.env.TURNSTILE_SECRET_KEY;
 if(!secret||!process.env.TURNSTILE_SITE_KEY)throw new DemoError(503,'Guest access is being prepared. Please try again shortly.');
 if(typeof token!=='string'||!token||token.length>2048)throw new DemoError(403,'Complete the bot check to continue.');
 let result:{success?:boolean;hostname?:string;action?:string;metadata?:{result_with_testing_key?:boolean}};
 try{const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret,response:token}),signal:AbortSignal.timeout(10000),cache:'no-store'});if(!response.ok)throw new Error();result=await response.json();}catch{throw new DemoError(503,'The bot check is temporarily unavailable. Please retry.');}
 // Cloudflare's public test keys report example.com and no action; accept them only in local development.
 if(process.env.NODE_ENV!=='production'&&result.success&&result.metadata?.result_with_testing_key)return;
 if(!result.success||result.action!==action||result.hostname!==new URL(process.env.BASE_URL!).hostname)throw new DemoError(403,'The bot check expired or could not be verified. Please retry.');
}
