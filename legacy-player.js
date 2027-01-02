import {legacyDimensions,SEGMENT_SECONDS} from './legacy-video-core.js';
import {PlaybackNetworkError} from './video-recovery.js';
const PLAY_AHEAD=16,PAUSE_AHEAD=48,REFILL_AHEAD=16;
const MIME_VIDEO='video/mp4; codecs="avc1.42c01f"',MIME_AV='video/mp4; codecs="avc1.42c01f, mp4a.40.2"';
const abortError=()=>new DOMException('Cancelado','AbortError');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function once(target,name,signal,action,timeout=15000){
 return new Promise((resolve,reject)=>{
  if(signal.aborted)return reject(abortError());
  let timer;const cleanup=()=>{clearTimeout(timer);target.removeEventListener(name,ok);target.removeEventListener('error',bad);signal.removeEventListener('abort',cancel);};
  const ok=()=>{cleanup();resolve();},bad=()=>{cleanup();reject(Error('El navegador no pudo preparar el vídeo compatible.'));},cancel=()=>{cleanup();reject(abortError());};
  target.addEventListener(name,ok,{once:true});target.addEventListener('error',bad,{once:true});signal.addEventListener('abort',cancel,{once:true});
  timer=setTimeout(bad,timeout);try{action?.();}catch(e){cleanup();reject(e);}
 });
}
function workerClient({item,getToken,onUnauthorized,onNetworkProgress,signal}){
 let worker=new Worker(new URL('./legacy-video-worker.js',import.meta.url),{type:'module'}),pending=null,closed=false;
 function finish(err,value){if(!pending)return;const p=pending;pending=null;clearTimeout(p.timer);err?p.reject(err):p.resolve(value);}
 function close(){if(closed)return;closed=true;worker.terminate();finish(abortError());signal.removeEventListener('abort',close);}
 signal.addEventListener('abort',close,{once:true});if(signal.aborted)close();
 worker.onmessage=({data:d})=>{if(closed)return;if(d.type==='progress'){onNetworkProgress();return;}if(d.type==='result'){finish(null,d);return;}if(d.type==='error'){if(d.unauthorized)onUnauthorized();finish(d.network?new PlaybackNetworkError(d.message):Error(d.message));}};
 worker.onerror=()=>finish(Error('No se pudo iniciar el decodificador de formatos antiguos.'));
 function request(type,extra={}){return new Promise((resolve,reject)=>{
  if(closed||signal.aborted)return reject(abortError());if(pending)return reject(Error('El motor está ocupado.'));
  const token=getToken();if(!token)return reject(Error('Reconecta Google Drive para reproducir.'));
  pending={resolve,reject,timer:setTimeout(()=>{finish(new PlaybackNetworkError('La preparación de este tramo tardó demasiado.'));close();},55000)};
  worker.postMessage({type,token,...extra});
 });}
 return {request,close,init:()=>request('init',{id:item.id,size:item.size})};
}
function rangeAhead(media,p){for(let i=0;i<media.buffered.length;i++)if(media.buffered.start(i)<=p+.08&&media.buffered.end(i)>=p-.03)return Math.max(0,media.buffered.end(i)-p);return 0;}
export async function createLegacyPlayer({item,canvas,nativeElement:media,getToken,signal,onUnauthorized,onUpdate,onStatus,onError,onEnded=()=>{},onTracks,onQuality=()=>{},onMode=()=>{},onNetworkProgress=()=>{},quality='720',startAt=0,resumeExact=false}){
 const MS=globalThis.MediaSource||globalThis.ManagedMediaSource;
 if(!media||!MS||typeof Worker==='undefined'||!MS.isTypeSupported(MIME_VIDEO)||!MS.isTypeSupported(MIME_AV))throw Error('Este navegador no admite la reproducción compatible de formatos antiguos. Convierte el archivo a MP4 (H.264/AAC).');
 let client=null,session=null,disposed=false,wanted=false,loading=false,position=0,volume=1,selected=-1,currentQuality=quality==='480'?'480':'720',info,mode='legacy';
 const child=new AbortController(),cancel=()=>dispose();signal.addEventListener('abort',cancel,{once:true});
 const live=s=>!disposed&&session===s&&!s.abort.signal.aborted;
 const clamp=p=>Math.max(0,Math.min(info?.duration||0,Number(p)||0));
 const now=()=>session?.started?clamp(media.currentTime):position;
 const report=()=>{if(!disposed&&info){const p=now();onUpdate({position:p,duration:info.duration,playing:wanted&&!loading,loading,buffer:{kind:'seconds',loaded:rangeAhead(media,p),target:Math.min(session?.prefill?PAUSE_AHEAD:PLAY_AHEAD,Math.max(0,info.duration-p)),paused:!!session?.prefill,active:!!session?.running&&!session.finished,anchored:!!session?.started},sync:{mode:'native',videoCodec:info.videoCodec+' → H.264',audioCodec:selected>=0?'AAC':'',position:p,frameTime:Number.isFinite(media.currentTime)?media.currentTime:null,lagMs:0,latencyMs:0,renderedAheadMs:Math.round(rangeAhead(media,p)*1000),droppedFrames:media.getVideoPlaybackQuality?.().droppedVideoFrames||0,recoveries:0,quality:currentQuality}});}};
 const showQuality=()=>{const d=legacyDimensions(info,currentQuality);onQuality({mode:currentQuality,original:{width:info.width,height:info.height},current:d});};
 function newClient(){return workerClient({item,getToken,onUnauthorized,onNetworkProgress,signal:child.signal});}
 function closeSession(){const s=session;session=null;if(s){s.abort.abort();media.pause();media.removeAttribute('src');media.load();URL.revokeObjectURL(s.url);}client?.close();client=null;}
 function dispose(){if(disposed)return;disposed=true;wanted=false;child.abort();closeSession();for(const [event,fn] of listeners)media.removeEventListener(event,fn);media.hidden=true;canvas.hidden=false;signal.removeEventListener('abort',cancel);}
 function fail(e){if(disposed||e?.name==='AbortError')return;position=now();wanted=loading=false;closeSession();report();onError(e?.message||'No se pudo reproducir el formato antiguo.',e);}
 async function requestPlay(s){if(!live(s)||!wanted)return;try{await media.play();}catch(e){if(!live(s)||!wanted)return;if(e.name==='NotAllowedError'){wanted=loading=false;onStatus('Pulsa reproducir para iniciar el motor compatible.');report();}else if(e.name!=='AbortError')fail(e);}}
 async function append(s,bytes,start,length){
  if(!live(s))throw abortError();
  const sb=s.sb,sg=s.abort.signal;
  // Repeated initialization segments have the same codec and track layout.
  // Offset each short conversion onto the original timeline. Discard encoder
  // padding beyond the next boundary; no independent clock is introduced.
  if(media.currentTime>32&&sb.buffered.length&&sb.buffered.start(0)<media.currentTime-32)await once(sb,'updateend',sg,()=>sb.remove(0,media.currentTime-24));
  let busySince=null;
  while(live(s)){
   try{await once(sb,'updateend',sg,()=>{sb.timestampOffset=start;sb.appendWindowStart=0;sb.appendWindowEnd=Math.min(info.duration,start+length+.045);sb.appendBuffer(bytes);},20000);return;}
   catch(err){
    if(err.name!=='QuotaExceededError'||!s.started)throw err;
    if(!wanted){busySince=null;onStatus('En pausa · reserva disponible');}else{busySince??=performance.now();if(performance.now()-busySince>12000)throw err;}
    await delay(400);if(!live(s))throw abortError();
    if(media.currentTime>4&&sb.buffered.length&&sb.buffered.start(0)<media.currentTime-3)await once(sb,'updateend',sg,()=>sb.remove(0,media.currentTime-3));
   }
  }
  throw abortError();
 }
 async function pump(s){
  if(!live(s)||s.running)return;
  s.running=true;
  try{
   while(live(s)&&(wanted||s.prefill)&&s.next<info.duration-.005){
    const desired=s.prefill?PAUSE_AHEAD:PLAY_AHEAD;
    if(s.refilling&&wanted&&rangeAhead(media,now())>=Math.min(REFILL_AHEAD,Math.max(0,info.duration-now()))-.05){s.refilling=false;void requestPlay(s);}
    if(s.started&&rangeAhead(media,now())>=Math.min(desired,info.duration-now())-.04){
     if(!wanted){onStatus('En pausa · reserva preparada');report();break;}
     await delay(250);continue;
    }
    const start=s.next,part=await client.request('segment',{start,selected,quality:currentQuality});
    if(!live(s))return;
    await append(s,part.bytes,start,part.length);if(!live(s))return;
    s.next=Math.min(info.duration,start+part.length);
    if(!s.started){s.started=true;media.currentTime=s.at;loading=false;onStatus(wanted?'Motor compatible · reproduciendo':'En pausa · acumulando datos…');report();if(wanted)void requestPlay(s);}
    else{
     if(s.refilling&&wanted&&rangeAhead(media,now())>=Math.min(REFILL_AHEAD,Math.max(0,info.duration-now()))-.05){s.refilling=false;void requestPlay(s);}
     report();
    }
   }
   if(live(s)&&s.next>=info.duration-.005&&s.ms.readyState==='open'){s.ms.endOfStream();s.finished=true;if(s.refilling&&wanted){s.refilling=false;void requestPlay(s);}if(s.prefill)onStatus('En pausa · reserva preparada');report();}
  }catch(e){if(live(s))fail(e);}finally{s.running=false;if(live(s))report();}
 }
 async function start(at,play,prefill=false){
  const reusable=!session&&client;
  if(!reusable)closeSession();if(disposed)return;
  position=clamp(at);if(position>=info.duration-.05)position=0;
  wanted=play;loading=play;const s={ms:new MS(),url:'',abort:new AbortController(),at:position,next:Math.floor(position/SEGMENT_SECONDS)*SEGMENT_SECONDS,started:false,running:false,prefill,refilling:false};s.url=URL.createObjectURL(s.ms);session=s;
  const sg=s.abort.signal;onStatus('Preparando formato compatible…');report();
  try{
   media.muted=false;media.volume=volume;
   const opened=once(s.ms,'sourceopen',sg,()=>{media.src=s.url;});
   if(play)void requestPlay(s);
   if(!client){client=newClient();await client.init();}
   await opened;if(!live(s))return;
   s.sb=s.ms.addSourceBuffer(selected>=0?MIME_AV:MIME_VIDEO);s.ms.duration=info.duration;
   if(wanted||s.prefill)void pump(s);
  }catch(e){if(live(s))fail(e);}
 }
 const listeners=[
 ['timeupdate',()=>{if(session?.started){position=now();report();}}],
 ['waiting',()=>{if(wanted&&session?.started){loading=true;if(!session.finished&&now()<info.duration-.15&&rangeAhead(media,now())<Math.min(REFILL_AHEAD,info.duration-now())-.05){session.refilling=true;media.pause();}onStatus('Acumulando los siguientes tramos…');report();}}],
 ['playing',()=>{if(wanted){loading=false;onStatus('Motor compatible · reproduciendo');report();}}],
 ['ended',()=>{if(!session?.started)return;wanted=loading=false;position=info.duration;closeSession();report();onStatus('Reproducción terminada');onEnded();}],
 ['error',()=>{if(session&&!disposed)fail(Error('El navegador rechazó el vídeo convertido. Prueba otro navegador o conviértelo a MP4.'));}]
 ];
 try{
  if(signal.aborted)throw abortError();
  onStatus('Cargando decodificador para formatos antiguos…');client=newClient();({info}=await client.init());
  if(disposed)throw abortError();
  const tracks=info.audio.map((t,i)=>({index:t.index,label:t.name||t.language||'Audio '+(i+1),supported:true}));
  selected=(info.audio.find(t=>/^(es|spa)(-|$)/i.test(t.language))||info.audio[0])?.index??-1;
  onTracks(tracks,selected);showQuality();position=clamp(startAt);if(!resumeExact&&position>=info.duration-1)position=0;
  media.hidden=false;canvas.hidden=true;onMode(mode);listeners.forEach(([event,fn])=>media.addEventListener(event,fn));report();
 }catch(e){dispose();throw e;}
 return {
  play(){if(disposed||wanted)return;wanted=true;if(!session){void start(position,true);return;}session.prefill=false;session.refilling=false;loading=!session.started;report();if(session.started)void requestPlay(session);if(session.sb)void pump(session);},
  pause({preload=true}={}){if(disposed)return;position=now();wanted=loading=false;if(session){session.prefill=preload;session.refilling=false;}media.pause();onStatus(preload?(session?.finished||rangeAhead(media,position)>=Math.min(PAUSE_AHEAD,info.duration-position)-.05?'En pausa · reserva preparada':'En pausa · acumulando datos…'):'En pausa');report();if(preload&&session?.sb)void pump(session);else if(!preload&&session&&!session.started)closeSession();},
  seek(value){const resume=wanted,prefill=!!session?.prefill;position=clamp(value);const s=session;if(s?.started&&rangeAhead(media,position)>.15){media.currentTime=position;report();if(s.prefill)void pump(s);return;}closeSession();report();if(resume||prefill)void start(position,resume,prefill);},
  selectQuality(value){value=value==='480'?'480':'720';if(currentQuality===value||disposed)return;position=now();const resume=wanted;currentQuality=value;showQuality();closeSession();report();if(resume)void start(position,true);},
  selectAudio(index){if(selected===Number(index)||!info.audio.some(t=>t.index===Number(index)))return;position=now();const resume=wanted;selected=Number(index);closeSession();report();if(resume)void start(position,true);},
  setAudioDelay(){},setVolume(v){volume=Math.max(0,Math.min(1,Number(v)||0));media.volume=volume;},dispose,
  get position(){return now();},get duration(){return info.duration;},get playing(){return wanted;}
 };
}
