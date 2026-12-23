// No private files, OAuth requests or metadata are persisted by this worker.
// Short-lived native audio streams are bound to the requesting, controlled PWA tab.
const AUDIO_PATH='__alojo_audio/';
const grants=new Map();
const noStore={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
const deny=(status=403)=>new Response(null,{status,headers:noStore});
function revoke(key){const g=grants.get(key);if(g){grants.delete(key);g.abort.abort();}}
function prune(){for(const [key,g] of grants)if(g.expiry<=Date.now())revoke(key);}
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('message',e=>{
 const d=e.data||{},client=e.source;
 if(!client?.id||client.type!=='window'||!client.url?.startsWith(self.registration.scope))return;
 if(d.type==='alojo-audio-close-v1'){if(grants.get(d.key)?.client===client.id)revoke(d.key);return;}
 if(d.type!=='alojo-audio-open-v1')return;
 const reply=e.ports?.[0];if(!reply)return;prune();
 const expiry=Math.min(Number(d.expiry),Date.now()+3600000);
 if(!/^[a-f0-9]{32}$/.test(d.key||'')||!/^[A-Za-z0-9_-]{12,160}$/.test(d.id||'')||
  !['audio/mpeg','audio/wav'].includes(d.mime)||!Number.isSafeInteger(d.size)||d.size<=0||
  !Number.isFinite(expiry)||expiry<=Date.now()||typeof d.token!=='string'||!d.token||d.token.length>8192||/\s/.test(d.token)){
  reply.postMessage({ok:false});return;
 }
 // One stream per tab. Revocation also aborts outstanding Drive reads.
 for(const [key,g] of grants)if(g.client===client.id)revoke(key);
 if(grants.has(d.key)){reply.postMessage({ok:false});return;}
 grants.set(d.key,{client:client.id,id:d.id,size:d.size,mime:d.mime,token:d.token,expiry,abort:new AbortController()});
 reply.postMessage({ok:true});
});
function requestedRange(value,size){
 if(!value)return null;
 const m=/^bytes=(\d*)-(\d*)$/.exec(value.trim());if(!m||!m[1]&&!m[2])return false;
 let start,end;
 if(!m[1]){const suffix=Number(m[2]);if(!Number.isSafeInteger(suffix)||suffix<=0)return false;start=Math.max(0,size-suffix);end=size-1;}
 else{start=Number(m[1]);end=m[2]?Math.min(size-1,Number(m[2])):size-1;}
 return Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<size&&end>=start?{start,end}:false;
}
async function audioResponse(e,key){
 prune();const g=grants.get(key),req=e.request;
 if(!g||!e.clientId||g.client!==e.clientId||req.destination!=='audio'||!['GET','HEAD'].includes(req.method))return deny();
 const range=requestedRange(req.headers.get('range'),g.size);
 if(range===false)return new Response(null,{status:416,headers:{...noStore,'Content-Range':'bytes */'+g.size}});
 const headers={...noStore,'Content-Type':g.mime,'Accept-Ranges':'bytes','Content-Length':String(range?range.end-range.start+1:g.size)};
 if(range)headers['Content-Range']='bytes '+range.start+'-'+range.end+'/'+g.size;
 if(req.method==='HEAD')return new Response(null,{status:range?206:200,headers});
 try{
  const auth={Authorization:'Bearer '+g.token};if(range)auth.Range='bytes='+range.start+'-'+range.end;
  const signal=typeof AbortSignal.any==='function'&&req.signal?AbortSignal.any([req.signal,g.abort.signal]):g.abort.signal;
  const remote=await fetch('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(g.id)+'?alt=media&supportsAllDrives=true',{headers:auth,signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
  if(remote.status!== (range?206:200)||!remote.body){await remote.body?.cancel().catch(()=>{});return deny([401,403,404,429,500,502,503,504].includes(remote.status)?remote.status:502);}
  const actualLength=remote.headers.get('content-length'),actualRange=remote.headers.get('content-range');
  if((range&&actualRange!==headers['Content-Range']&&!(actualRange===null&&actualLength===headers['Content-Length']))||(actualLength!==null&&actualLength!==headers['Content-Length'])){
   await remote.body.cancel().catch(()=>{});return deny(502);
  }
  if(grants.get(key)!==g||g.expiry<=Date.now()){await remote.body.cancel().catch(()=>{});return deny();}
  // Pass the ReadableStream directly to the native audio element; no full-file Blob.
  return new Response(remote.body,{status:range?206:200,headers});
 }catch{return deny(502);}
}
self.addEventListener('fetch',e=>{
 const scope=self.registration.scope,raw=e.request.url;
 if(raw.startsWith(scope+AUDIO_PATH)){
  const key=raw.slice((scope+AUDIO_PATH).length);
  e.respondWith(/^[a-f0-9]{32}$/.test(key)?audioResponse(e,key):deny(404));return;
 }
 if(e.request.mode!=='navigate'||!raw.startsWith(scope))return;
 e.respondWith(fetch(e.request,{cache:'no-cache'}).catch(()=>new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ALOJO MORA</title><body style="background:#101411;color:#f5f4eb;padding:24px;font:18px system-ui"><h1>ALOJO MORA</h1><p>Conéctate a Internet para consultar tu biblioteca privada.</p></body>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
});
