// Transient delivery outcomes let the resend endpoint report provider failures
// even when the authentication library logs and swallows email callback errors.
const attempts = new Map<string, {at:number;ok:boolean}>();
export function recordDelivery(email:string,ok:boolean){if(attempts.size>500)attempts.clear();attempts.set(email.toLowerCase(),{at:Date.now(),ok});}
export function deliverySince(email:string,since:number){const result=attempts.get(email.toLowerCase());return result&&result.at>=since?result:null;}
