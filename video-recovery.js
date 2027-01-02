// Independent playback recovery. No transcoding or change of source permissions.
export class PlaybackNetworkError extends Error{
 constructor(message='No llegaron datos de Drive a tiempo.',cause){super(message,{cause});this.name='PlaybackNetworkError';this.code='PLAYBACK_NETWORK';}
}
export function recoverablePlaybackError(err){
 for(let depth=0;err&&depth<5;depth++,err=err.cause)if(err.code==='PLAYBACK_NETWORK'||err.name==='PlaybackNetworkError')return true;
 return false;
}
const canceled=()=>new DOMException('Cancelado','AbortError');
const defaultDelay=(ms,signal)=>new Promise((resolve,reject)=>{
 if(signal.aborted){reject(signal.reason||canceled());return;}
 const cancel=()=>{clearTimeout(timer);reject(signal.reason||canceled());};
 const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},ms);
 signal.addEventListener('abort',cancel,{once:true});
});
// Races even a hung implementation that does not honor AbortSignal; a normal
// fetch/reader is additionally canceled at the transport layer.
export function waitForIO(operation,controller,ms,message){
 const signal=controller.signal;
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason||canceled());return;}
  let timer,settled=false;
  const finish=(ok,v)=>{if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',abort);ok?resolve(v):reject(v);};
  const abort=()=>finish(false,signal.reason||canceled());
  signal.addEventListener('abort',abort,{once:true});
  timer=setTimeout(()=>controller.abort(new PlaybackNetworkError(message)),ms);
  Promise.resolve().then(()=>{if(signal.aborted)throw signal.reason||canceled();return operation();}).then(v=>finish(true,v),e=>finish(false,e));
 });
}
const noOp=()=>{};
export async function createRecoveringPlayer(opts,create,{
 now=()=>Date.now(),delay=defaultDelay,watchMs=30000,hardWatchMs=120000,probeMs=2000,prepareMs=60000,maxRetries=3,maxRecoveryMs=120000,
 online=()=>globalThis.navigator?.onLine!==false
}={}){
 let core=null,controller=null,version=0,disposed=false,wanted=false,recovering=false,failed=false,watch=0,retries=0;
 let position=Number(opts.startAt)||0,duration=0,volume=1,quality=opts.quality||'720',audioDelay=opts.audioDelay,selectedAudio,tracks=[];
 let lastAdvance=now(),lastNetwork=lastAdvance,stableFrom=position,lastGoodAdvance=position,initializing=true,recoverySince=null;
 const onUpdate=opts.onUpdate||noOp,onStatus=opts.onStatus||noOp,onError=opts.onError||noOp;
 const live=v=>!disposed&&v===version&&!!controller&&!controller.signal.aborted&&!opts.signal?.aborted;
 const stopWatch=()=>{clearTimeout(watch);watch=0;};
 const resetWatch=()=>{lastAdvance=lastNetwork=now();lastGoodAdvance=position;};
 const report=(loading=false)=>onUpdate({position,duration,playing:false,loading});
 function cancelCore(){
  version++;controller?.abort(canceled());controller=null;
  const old=core;core=null;try{old?.dispose();}catch{}
 }
 function dispose(){
  if(disposed)return;disposed=true;wanted=false;stopWatch();cancelCore();opts.signal?.removeEventListener('abort',dispose);
 }
 opts.signal?.addEventListener('abort',dispose,{once:true});
 if(opts.signal?.aborted){dispose();throw canceled();}
 function scheduleWatch(){
  stopWatch();if(!wanted||recovering||disposed||!core)return;
  watch=setTimeout(()=>{
   watch=0;if(!wanted||recovering||disposed)return;
   const t=now();
   if(t-lastAdvance>=hardWatchMs||(t-lastAdvance>=watchMs&&t-lastNetwork>=Math.min(12000,watchMs)))void recover(new PlaybackNetworkError('La reproducción dejó de avanzar.'));
   else scheduleWatch();
  },probeMs);
  watch?.unref?.();
 }
 async function instantiate(deadline=now()+prepareMs){
  if(disposed)throw canceled();
  const v=++version,child=new AbortController();controller=child,resetWatch();
  const chosenQuality=quality,chosenDelay=audioDelay,restoreTrack=selectedAudio;
  let engine;
  const pending=Promise.resolve().then(()=>create({...opts,signal:child.signal,startAt:!initializing&&duration>0?Math.min(position,Math.max(0,duration-.2)):position,resumeExact:!initializing,quality:chosenQuality,audioDelay:chosenDelay,
   onNetworkProgress:()=>{if(live(v))lastNetwork=now();},
   onUpdate:data=>{
    if(!live(v))return;
    if(Number.isFinite(data.duration)&&data.duration>0)duration=data.duration;
    if(Number.isFinite(data.position)){
     if(data.position>lastGoodAdvance+.05&&data.playing){lastGoodAdvance=data.position;lastAdvance=now();if(data.position-stableFrom>=20){retries=0;recoverySince=null;stableFrom=data.position;}}
     position=data.position;
    }
    onUpdate(recovering?{...data,playing:false,loading:true}:data);
   },
   onStatus:message=>{if(live(v)){
    // A gesture restriction is not a network failure. Never override it.
    if(/pulsa reproducir|toca reproducir para activar|en pausa/i.test(message)&&!recovering&&!initializing){wanted=false;stopWatch();}
    onStatus(message);
   }},
   onError:(message,error)=>{if(live(v)){if(recovering&&recoverablePlaybackError(error))child.abort(error);else handleFailure(message,error);}},
   onEnded:()=>{if(live(v)){wanted=false;failed=false;stopWatch();opts.onEnded?.();}},
   onMode:mode=>{if(live(v))opts.onMode?.(mode);},
   onQuality:data=>{if(live(v))opts.onQuality?.(data);},
   onTracks:(items,selected)=>{if(live(v)){tracks=items;if(selectedAudio===undefined)selectedAudio=selected;opts.onTracks?.(items,selected);}}
  }));
  // A decoder/module which finishes after a timed-out or canceled attempt must be disposed.
  void pending.then(p=>{if(!live(v))p.dispose?.();},noOp);
  try{engine=await waitForIO(()=>pending,child,Math.max(1,Math.min(prepareMs,deadline-now())),'Drive o el decodificador tardaron demasiado en preparar el vídeo.');}
  catch(err){child.abort();if(v===version)controller=null;throw err;}
  if(!live(v)){engine.dispose();throw canceled();}
  core=engine;engine.setVolume(volume);
  if(restoreTrack!==undefined&&restoreTrack>=0&&tracks.some(t=>t.index===restoreTrack&&t.supported)){await waitForIO(()=>engine.selectAudio(restoreTrack),child,Math.max(1,deadline-now()),'No se pudo restaurar la pista de audio a tiempo.');if(live(v))opts.onTracks?.(tracks,restoreTrack);}
  if(quality!==chosenQuality)await waitForIO(()=>engine.selectQuality(quality),child,Math.max(1,deadline-now()),'No se pudo ajustar la imagen a tiempo.');
  if(audioDelay!==chosenDelay&&audioDelay!==undefined)await waitForIO(()=>engine.setAudioDelay?.(audioDelay),child,Math.max(1,deadline-now()),'No se pudo restaurar el audio a tiempo.');
  if(!live(v))throw child.signal.reason||canceled();
  return engine;
 }
 async function awaitOnline(signal,deadline=now()+90000){
  if(online())return;
  onStatus('Sin conexión. Esperando que vuelva internet…');
  // A bounded offline wait avoids continuous requests while the device is disconnected.
  const until=Math.min(deadline,now()+90000);
  while(!online()&&now()<until)await delay(1000,signal);
  if(!online())throw new PlaybackNetworkError('Sigue sin conexión. Pulsa reproducir cuando vuelva internet.');
 }
 function endFailure(message){
  recovering=false;wanted=false;failed=true;stopWatch();report(false);
  onError(message||'No se pudo recuperar la reproducción. Pulsa reproducir para reintentar.');
 }
 function handleFailure(message,error){
  if(disposed)return;
  if(wanted&&recoverablePlaybackError(error)){void recover(error);return;}
  // Non-transient errors (access, codec, gesture) remain explicit and never trigger a retry storm.
  endFailure(message);
 }
 async function recover(reason,{manual=false}={}){
  if(disposed||recovering||!wanted)return;
  recovering=true;failed=false;stopWatch();cancelCore();if(recoverySince===null)recoverySince=now();const deadline=recoverySince+maxRecoveryMs;
  const session=new AbortController();controller=session;const runVersion=version;
  report(true);
  try{
   while(wanted&&!disposed&&runVersion===version&&!session.signal.aborted&&retries<maxRetries&&now()<deadline){
    retries++;
    onStatus('Reconectando… intento '+retries+' de '+maxRetries);
    await awaitOnline(session.signal,deadline);
    await delay(manual&&retries===1?0:Math.min(4000,500*2**(retries-1)),session.signal);
    if(disposed||!wanted||runVersion!==version||session.signal.aborted)return;if(now()>=deadline){endFailure('No se recuperó la conexión. Pulsa reproducir para reintentar.');return;}
    // The preparation uses a fresh child/source and supersedes the waiting controller.
    controller=null;
    try{
     const engine=await instantiate(deadline);
     if(disposed||!wanted||core!==engine)return;
     recovering=false;resetWatch();stableFrom=position;
     onStatus('Conexión recuperada. Continuando…');scheduleWatch();
     await engine.play();return;
    }catch(err){
     if(disposed||!wanted||err?.name==='AbortError')return;
     if(!recoverablePlaybackError(err)){endFailure(err.message);return;}
     // Start another bounded recovery cycle after a failed preparation.
     recovering=false;
     if(retries>=maxRetries){endFailure('No se recuperó la conexión. Pulsa reproducir para reintentar.');return;}
     void recover(err);return;
    }
   }
   if(wanted&&!disposed&&runVersion===version)endFailure('No se recuperó la conexión. Pulsa reproducir para reintentar.');
  }catch(err){if(!disposed&&wanted&&runVersion===version&&!session.signal.aborted)endFailure(err.message);}
 }
 async function start(){
  const deadline=now()+maxRecoveryMs;
  for(let attempt=0;attempt<=maxRetries;attempt++){
   try{await instantiate(deadline);return;}
   catch(err){
    if(disposed||!recoverablePlaybackError(err)||attempt===maxRetries||now()>=deadline)throw err;
    const wait=new AbortController();controller=wait;onStatus('Reconectando para preparar el vídeo…');
    await awaitOnline(wait.signal,deadline);await delay(500*2**attempt,wait.signal);
   }
  }
 }
 try{await start();}catch(err){dispose();throw err;}initializing=false;
 return {
  async play(){
   if(disposed||wanted)return;
   wanted=true;if(failed||!core){retries=0;recoverySince=null;}resetWatch();stableFrom=position;
   if(failed||!core){failed=false;void recover(new PlaybackNetworkError(),{manual:true});return;}
   scheduleWatch();return core.play();
  },
  pause(options){
   if(disposed)return;wanted=false;stopWatch();
   if(recovering){recovering=false;cancelCore();report(false);onStatus('En pausa');}
   else core?.pause(options);
  },
  seek(value){
   if(disposed)return;position=Math.max(0,Math.min(duration||Infinity,Number(value)||0));stableFrom=position;retries=0;recoverySince=null;resetWatch();
   if(recovering){recovering=false;cancelCore();if(wanted)void recover(new PlaybackNetworkError(),{manual:true});else report(false);return;}
   if(!core){report(false);return;}
   return core.seek(position);
  },
  selectQuality(value){quality=value;resetWatch();return core?.selectQuality(value);},
  selectAudio(value){selectedAudio=Number(value);resetWatch();return core?.selectAudio(value);},
  setAudioDelay(value){audioDelay=value;resetWatch();return core?.setAudioDelay?.(value);},
  setVolume(value){volume=Math.max(0,Math.min(1,Number(value)||0));core?.setVolume(volume);},
  get position(){return core&&!recovering&&!failed?core.position:position;},
  get duration(){return core?.duration||duration;},
  get playing(){return wanted&&(recovering||!!core?.playing);},
  dispose
 };
}
