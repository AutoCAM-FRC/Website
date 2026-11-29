let pendingCheck:Promise<boolean>|null=null;
function requestCheck(){
 if(pendingCheck)return pendingCheck;
 pendingCheck=new Promise<boolean>(resolve=>{
  const finish=(allowed:boolean)=>{clearTimeout(timer);window.removeEventListener('autocam:demo-ready',ready);pendingCheck=null;resolve(allowed);};
  const ready=(event:Event)=>finish((event as CustomEvent<boolean>).detail===true);
  const timer=setTimeout(()=>finish(false),180000);
  window.addEventListener('autocam:demo-ready',ready);
  window.dispatchEvent(new Event('autocam:demo-check'));
 });
 return pendingCheck;
}
export async function demoFetch(input:RequestInfo|URL,init?:RequestInit){
 const retryInput=input instanceof Request?input.clone():input;
 const response=await fetch(input,init);
 // This explicit server response guarantees no job was queued. Resume exactly once after approval.
 if(response.headers.get('x-autocam-demo-check')==='required'&&await requestCheck())return fetch(retryInput,init);
 return response;
}
