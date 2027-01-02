// Browser-native playback of authenticated AVC/AAC data. Only the container is
// changed in memory: encoded audio and video are copied with their original PTS.
// No server, transcoding, URL token, complete-file download or persistent cache.
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const aborted=()=>new DOMException('Cancelado','AbortError');
const check=signal=>{if(signal.aborted)throw aborted();};
const MAX_PENDING_BYTES=64*1024*1024;
const KEEP_BEHIND=20,START_AHEAD=3,REFILL_AHEAD=6;
export function nativeBufferTarget(bytesPerSecond){
 // Bound the desired compressed reserve instead of filling Safari indefinitely.
 const rate=Number(bytesPerSecond);
 return Number.isFinite(rate)&&rate>0?Math.max(8,Math.min(40,48*1024*1024/rate)):32;
}

export function nativePauseBufferTarget(bytesPerSecond){
 const rate=Number(bytesPerSecond);
 return Number.isFinite(rate)&&rate>0?Math.max(nativeBufferTarget(rate),Math.min(60,64*1024*1024/rate)):60;
}
export const nativeRefillTarget=(previous,repeated,target)=>Math.min(target,repeated?Math.min(25,previous+5):Math.max(10,REFILL_AHEAD));

export function nativeMime(videoCodec,audioCodec){
 if(!/^avc[13]\.[0-9a-f]{6}$/i.test(videoCodec||'')||!/^mp4a\.40\.\d+$/i.test(audioCodec||''))return '';
 return 'video/mp4; codecs="'+videoCodec+', '+audioCodec+'"';
}
export function bufferedRange(ranges,time,tolerance=.04){
 for(let i=0;i<ranges.length;i++)if(ranges.start(i)<=time+tolerance&&ranges.end(i)>=time-tolerance)return {start:ranges.start(i),end:ranges.end(i)};
 return null;
}
function onceEvent(target,event,signal,action,timeout=20000){
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(aborted());return;}
  let timer;
  const clean=()=>{clearTimeout(timer);target.removeEventListener(event,done);target.removeEventListener('error',failed);target.removeEventListener('abort',failed);signal.removeEventListener('abort',cancel);};
  const done=()=>{clean();resolve();},failed=()=>{clean();reject(Error('El navegador rechazó el fragmento de vídeo.'));},cancel=()=>{clean();reject(aborted());};
  target.addEventListener(event,done,{once:true});target.addEventListener('error',failed,{once:true});target.addEventListener('abort',failed,{once:true});signal.addEventListener('abort',cancel,{once:true});
  timer=setTimeout(()=>{clean();reject(Error('El motor nativo tardó demasiado en responder.'));},timeout);
  try{action?.();}catch(e){clean();reject(e);}
 });
}

// Independent of MediaSource, so the real remuxer can be tested with MKV/MP4
// fixtures. Both tracks keep exactly the same origin even on a seek.
export async function remuxAvcAac({mb,video,audio,first,startAt,signal,onBytes,waitDemand=async()=>{}}){
 const vs=new mb.EncodedPacketSink(video),as=new mb.EncodedPacketSink(audio);
 const absolute=first+startAt;
 const key=await vs.getKeyPacket(absolute,{verifyKeyPackets:true})||await vs.getFirstPacket({verifyKeyPackets:true});
 if(!key||key.type!=='key')throw Error('No se encontró un fotograma clave.');
 const audioStart=await as.getPacket(key.timestamp)||await as.getFirstPacket();
 if(!audioStart)throw Error('No se encontró la pista de audio.');
 const [vc,ac,rotation]=await Promise.all([video.getDecoderConfig(),audio.getDecoderConfig(),video.getRotation()]);
 check(signal);if(!vc||!ac)throw Error('Faltan datos del códec.');
 let append=Promise.resolve(),bytesSinceSegment=0,header=null,moof=null;
 const queue=bytes=>{append=append.then(()=>{check(signal);return onBytes(bytes);});void append.catch(()=>{});};
 const output=new mb.Output({target:new mb.NullTarget(),format:new mb.Mp4OutputFormat({fastStart:'fragmented',minimumFragmentDuration:1,
  onFtyp:data=>{header=data;},onMoov:data=>{if(header)queue(header);queue(data);header=null;},
  onMoof:data=>{moof=data;},onMdat:data=>{if(moof)queue(moof);queue(data);moof=null;bytesSinceSegment=0;}
 })});
 const videoOut=new mb.EncodedVideoPacketSource('avc'),audioOut=new mb.EncodedAudioPacketSource('aac');
 output.addVideoTrack(videoOut,{rotation});output.addAudioTrack(audioOut);
 const vi=vs.packets(key,undefined,{verifyKeyPackets:true}),ai=as.packets(audioStart);
 const cancel=()=>{void vi.return().catch(()=>{});void ai.return().catch(()=>{});void output.cancel().catch(()=>{});};
 signal.addEventListener('abort',cancel,{once:true});
 let finished=false;
 try{
  await output.start();check(signal);
  let [v,a]=await Promise.all([vi.next(),ai.next()]),vFirst=true,aFirst=true,vClosed=false,aClosed=false;
  while(!v.done||!a.done){
   check(signal);await waitDemand();check(signal);
   if(v.done&&!vClosed){videoOut.close();vClosed=true;}
   if(a.done&&!aClosed){audioOut.close();aClosed=true;}
   // Pick in chronological order, preserving each track's original decode order.
   const useVideo=!v.done&&(a.done||v.value.timestamp<=a.value.timestamp);
   const packet=useVideo?v.value:a.value;
   bytesSinceSegment+=packet.byteLength;
   if(bytesSinceSegment>MAX_PENDING_BYTES)throw Error('Fragmento demasiado grande para el reproductor nativo.');
   const rebased=packet.clone({timestamp:packet.timestamp-first});
   if(useVideo){await videoOut.add(rebased,vFirst?{decoderConfig:vc}:undefined);vFirst=false;}
   else{await audioOut.add(rebased,aFirst?{decoderConfig:ac}:undefined);aFirst=false;}
   await append;check(signal);
   if(useVideo)v=await vi.next();else a=await ai.next();
  }
  if(!vClosed)videoOut.close();if(!aClosed)audioOut.close();
  await output.finalize();await append;check(signal);finished=true;
 }finally{signal.removeEventListener('abort',cancel);if(!finished)cancel();}
}

// Manage one streaming session at a time. Unbuffered seeks restart from the
// nearest earlier keyframe (and matching AAC packet), not from the whole file.
export function createNativeController({mb,video,tracks,selected,media,first,duration,bytesPerSecond,startAt=0,mime,onUpdate,onStatus,onEnded,onFailure,onTracks,signal}){
 let position=Math.min(Math.max(0,startAt),duration),wanted=false,loading=false,disposed=false,session=null,volume=1,trackIndex=selected,frameTime=null,frameCallback=0,failed=false,refillTarget=REFILL_AHEAD,lastStall=null,lastBufferReport=0;
 const targetAhead=nativeBufferTarget(bytesPerSecond),pauseAhead=nativePauseBufferTarget(bytesPerSecond);
 let manualPreload=false,suspendPreload=false;
 const clamp=p=>Math.max(0,Math.min(duration,Number(p)||0));
 const valid=s=>!disposed&&session===s&&!s.abort.signal.aborted;
 const current=()=>session?.started?clamp(media.currentTime):position;
 const report=()=>{
  if(disposed||failed)return;
  const p=current(),range=bufferedRange(media.buffered,p),quality=media.getVideoPlaybackQuality?.();
  onUpdate({position:p,duration,playing:wanted&&!loading,loading,buffer:{kind:'seconds',loaded:range?Math.max(0,range.end-p):0,target:Math.min(manualPreload?pauseAhead:targetAhead,Math.max(0,duration-p)),paused:manualPreload,active:!!session&&!session.finished&&!suspendPreload,anchored:!!range},sync:{mode:'native',videoCodec:'avc',audioCodec:'aac',position:p,frameTime,lagMs:frameTime===null?0:Math.max(0,Math.round((p-frameTime)*1000)),latencyMs:0,renderedAheadMs:range?Math.max(0,Math.round((range.end-p)*1000)):0,droppedFrames:quality?.droppedVideoFrames||0,recoveries:0,quality:'original'}});
 };
 function closeSession(){
  const old=session;session=null;
  if(old){old.abort.abort();try{media.pause();media.removeAttribute('src');media.load();}catch{}URL.revokeObjectURL(old.url);}
  if(frameCallback&&media.cancelVideoFrameCallback)media.cancelVideoFrameCallback(frameCallback);frameCallback=0;frameTime=null;
 }
 function fail(err){
  if(disposed||failed)return;position=current();const resume=wanted;failed=true;wanted=loading=false;closeSession();onFailure(err,position,resume);
 }
 function playFrames(s){
  if(typeof media.requestVideoFrameCallback!=='function')return;
  const frame=(_now,meta)=>{if(!valid(s))return;frameTime=Number.isFinite(meta.mediaTime)?meta.mediaTime:null;frameCallback=media.requestVideoFrameCallback(frame);};
  frameCallback=media.requestVideoFrameCallback(frame);
 }
 async function requestPlay(s){
  if(!valid(s)||!wanted)return;
  try{await media.play();}catch(err){if(!valid(s)||!wanted)return;if(err?.name==='NotAllowedError'){wanted=false;loading=false;onStatus('Pulsa reproducir para iniciar el motor nativo.');report();}else if(err?.name!=='AbortError')fail(err);}
 }
 async function startSession(at,play){
  closeSession();if(disposed)return;position=clamp(at);wanted=play;loading=play;failed=false;onStatus('Preparando motor nativo…');report();
  let ms,url;try{ms=new MediaSource();url=URL.createObjectURL(ms);}catch(err){fail(err);return;}
  const abort=new AbortController(),s={ms,abort,url,started:false,at:position,sb:null};session=s;
  const sg=abort.signal;
  s.refilling=false;s.finished=false;
  try{
   const open=onceEvent(ms,'sourceopen',sg,()=>{media.src=url;},15000);if(wanted)void requestPlay(s);
   await open;check(sg);if(!valid(s))return;
   const sb=ms.addSourceBuffer(mime);s.sb=sb;ms.duration=duration;
   const appendOp=async(fn)=>{check(sg);await onceEvent(sb,'updateend',sg,fn);};
   async function evict(){
    const cut=media.currentTime-KEEP_BEHIND;
    if(cut>0&&sb.buffered.length&&sb.buffered.start(0)<cut-8)await appendOp(()=>sb.remove(0,cut));
   }
   const resumeRefill=()=>{
    if(!s.refilling||!wanted||!valid(s))return;
    const p=clamp(media.currentTime),range=bufferedRange(sb.buffered,p),need=Math.min(refillTarget,Math.max(0,duration-p));
    if(range&&(range.end-p>=need-.05||s.finished&&range.end>p)){s.refilling=false;void requestPlay(s);}
   };
   const onBytes=async data=>{
    if(!valid(s))throw aborted();
    await evict();
    try{await appendOp(()=>sb.appendBuffer(data));}
    catch(e){
     if(e.name!=='QuotaExceededError'||!s.started)throw e;
     const cut=media.currentTime-3;if(cut>0)await appendOp(()=>sb.remove(0,cut));
     // Browser quotas vary. Wait for playback to free space rather than
     // destroying a valid paused buffer. Abort/seek releases this wait.
     let busySince=null;
     while(valid(s)){
      try{await appendOp(()=>sb.appendBuffer(data));break;}
      catch(err){if(err.name!=='QuotaExceededError')throw err;if(!wanted){busySince=null;onStatus('En pausa · reserva disponible');}else{busySince??=performance.now();if(performance.now()-busySince>12000)throw err;}await pause(400);await evict();}
     }
     check(sg);
    }
    const ready=bufferedRange(sb.buffered,s.at,0);
    const firstRange=sb.buffered.length&&sb.buffered.start(0)>s.at?sb.buffered.start(0):null;
    const begin=ready?s.at:firstRange,range=ready||(firstRange!==null?bufferedRange(sb.buffered,firstRange):null);
    const startup=Math.min(START_AHEAD,Math.max(0,duration-(begin??s.at)));
    if(!s.started&&range&&range.end-begin>=startup-.05){
     s.started=true;media.currentTime=ready?s.at:firstRange;playFrames(s);loading=wanted;report();if(wanted)void requestPlay(s);
    }
    resumeRefill();
    // Timeupdate stops while stalled; report real MSE progress on new fragments.
    if(!s.started||loading||performance.now()-lastBufferReport>=250){lastBufferReport=performance.now();report();}
    if(manualPreload&&s.started&&(bufferedRange(sb.buffered,current())?.end??0)-current()>=Math.min(pauseAhead,duration-current())-.05){report();onStatus('En pausa · reserva preparada');}
   };
   const waitDemand=async()=>{
    while(valid(s)&&(s.started||suspendPreload)){
     const range=bufferedRange(sb.buffered,media.currentTime);
     if(!suspendPreload&&(!range||range.end-media.currentTime<(manualPreload?pauseAhead:targetAhead)))return;
     await pause(150);
    }
    check(sg);
   };
   void (async()=>{
    await remuxAvcAac({mb,video,audio:tracks[trackIndex].track,first,startAt:s.at,signal:sg,onBytes,waitDemand});
    if(!valid(s))return;s.finished=true;
    if(manualPreload)onStatus('En pausa · reserva preparada');
    if(!s.started){const range=sb.buffered;if(!range.length)throw Error('No se recibió vídeo reproducible.');s.started=true;media.currentTime=Math.max(range.start(0),Math.min(s.at,range.end(range.length-1)-.01));playFrames(s);if(wanted)void requestPlay(s);}
    resumeRefill();if(ms.readyState==='open'&&!sb.updating)ms.endOfStream();report();
   })().catch(e=>{if(valid(s))fail(e);});
   // Some browsers require play() during the tap itself; after the initial
   // buffer it is requested again. Never bypass autoplay restrictions.
  }catch(err){if(valid(s))fail(err);}
 }
 function refill(){
  const s=session;if(!wanted||!s?.started||s.finished||s.refilling||current()>=duration-.2)return;
  const p=current();
  refillTarget=nativeRefillTarget(refillTarget,lastStall!==null&&p-lastStall<30,targetAhead);
  lastStall=p;s.refilling=true;loading=true;media.pause();
  onStatus('Red lenta · acumulando búfer de vídeo y audio…');
 }
 function eventUpdate(){
  if(!session||disposed)return;if(session.started)position=current();
  if(lastStall!==null&&!loading&&position-lastStall>=60){refillTarget=REFILL_AHEAD;lastStall=null;}
  report();
 }
 const listeners={
  timeupdate:eventUpdate,playing(){if(!session||!wanted)return;if(!session.started){media.pause();loading=true;eventUpdate();return;}loading=false;onStatus('Reproduciendo · motor nativo');eventUpdate();},
  waiting(){if(wanted){loading=true;if(session?.started&&!session.finished&&current()<duration-.2){refill();if(session.refilling)onStatus('Red lenta · acumulando búfer de vídeo y audio…');}else onStatus('Cargando vídeo…');eventUpdate();}},
  seeking(){if(wanted){loading=true;eventUpdate();}},
  seeked(){if(session){loading=session.refilling||(!session.started&&wanted);eventUpdate();}},
  pause(){if(session&&!wanted){loading=false;eventUpdate();}},
  ended(){if(!session)return;wanted=loading=false;position=duration;session.started=false;report();onStatus('Reproducción terminada');onEnded();},
  error(){if(session&&media.error)fail(Error(media.error.message||'Error del decodificador nativo.'));}
 };
 for(const [name,fn] of Object.entries(listeners))media.addEventListener(name,fn);
 const dispose=()=>{if(disposed)return;disposed=true;wanted=false;for(const [name,fn] of Object.entries(listeners))media.removeEventListener(name,fn);signal?.removeEventListener('abort',dispose);closeSession();};
 signal?.addEventListener('abort',dispose,{once:true});
 return {
  get duration(){return duration},get position(){return current()},get playing(){return wanted||loading},
  play(){if(disposed||wanted)return;manualPreload=suspendPreload=false;if(current()>=duration-.08){void startSession(0,true);return;}wanted=true;if(session){loading=!session.started;report();if(session.started)void requestPlay(session);}else void startSession(position,true);},
  pause({preload=true}={}){position=current();wanted=loading=false;manualPreload=preload;suspendPreload=!preload;if(session)session.refilling=false;media.pause();const range=bufferedRange(media.buffered,position),ready=session?.finished||!!range&&range.end-position>=Math.min(pauseAhead,duration-position)-.05;onStatus(preload?(ready?'En pausa · reserva preparada':'En pausa · acumulando datos…'):'En pausa');report();},
  seek(value){const next=clamp(value),resume=wanted;position=next;if(session?.started&&bufferedRange(media.buffered,next)){session.refilling=false;media.currentTime=next;report();if(resume)void requestPlay(session);}else void startSession(next,resume);},
  setVolume(v){volume=Math.max(0,Math.min(1,Number(v)||0));media.volume=volume;},
  async selectAudio(index){const t=tracks[index];if(!t||t.codec!=='aac'||!t.nativeSupported)return false;if(index===trackIndex)return true;const p=current(),resume=wanted;trackIndex=index;mime=t.mime;onTracks?.(tracks.map(({index,label,supported})=>({index,label,supported})),index);await startSession(p,resume);return true;},
  dispose
 };
}
