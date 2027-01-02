import {legacyFormat,legacyFallbackError} from './legacy-video-core.js';
import {createLegacyPlayer} from './legacy-player.js';
import {nativeMime,createNativeController} from './native-player.js?v=20270102-pause1';
import {PlaybackNetworkError,recoverablePlaybackError,waitForIO,createRecoveringPlayer} from './video-recovery.js';
// Authenticated, bounded random access. Never put OAuth tokens in a URL or persistent storage.
export const CHUNK_SIZE=2*1024*1024;
function retryDelay(ms,signal){return new Promise((resolve,reject)=>{if(signal.aborted){reject(new DOMException('Cancelado','AbortError'));return;}const cancel=()=>{clearTimeout(timer);reject(new DOMException('Cancelado','AbortError'));};const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},ms);signal.addEventListener('abort',cancel,{once:true});});}
export function primeAudioContext(existing){try{const Ctx=globalThis.AudioContext||globalThis.webkitAudioContext;if(!Ctx)return null;const ctx=existing&&existing.state!=='closed'?existing:new Ctx();if(ctx.state!=='running')void ctx.resume().catch(()=>{});return ctx;}catch{return null;}}
async function retryable(r){if([429,500,502,503,504].includes(r.status))return true;if(r.status!==403)return false;try{const error=await r.clone().json();return error?.error?.errors?.some(x=>/^(rateLimitExceeded|userRateLimitExceeded)$/.test(x.reason))===true;}catch{return false;}}

// Bounded forward cache of authenticated compressed bytes, never decoded frames.
const MIB=1024*1024,MAX_LOOKAHEAD=48*MIB,KEEP_READ_BEHIND=8*MIB;
function reserveBytes(size,duration,seconds,min,max){
 const rate=Number(size)/Number(duration);
 return Number.isFinite(rate)&&rate>0?Math.min(max,Math.max(min,Math.ceil(rate*seconds))):min;
}
export function videoReadAheadBytes(size,duration){return reserveBytes(size,duration,8,3*MIB,12*MIB);}
export function videoPauseAheadBytes(size,duration){return reserveBytes(size,duration,60,8*MIB,MAX_LOOKAHEAD);}
export function videoRecoveryAheadBytes(size,duration,repeated){return reserveBytes(size,duration,repeated?20:12,4*MIB,24*MIB);}
function forwardCache({size,fetchChunk,chunkSize}){
 let enabled=false,target=0,anchor=null,sequence=0,entries=[],pending=null,version=0,blocked=false,holding=false,preserve=false,failures=0,retryTimer=null;
 const clearRetry=()=>{clearTimeout(retryTimer);retryTimer=null;};
 const reset=()=>{version++;pending?.abort.abort();pending=null;entries=[];anchor=null;sequence=0;blocked=false;preserve=false;failures=0;clearRetry();};
 const contiguous=at=>{let end=at;for(const e of entries){if(e.start<=end&&e.end>end)end=e.end;else if(e.start>end)break;}return end;};
 const find=at=>entries.find(e=>e.start<=at&&at<e.end);
 const bytes=()=>enabled&&anchor!==null?contiguous(anchor)-anchor:0;
 const limit=()=>anchor===null?0:Math.min(target,size-anchor);
 function pump(){
  if(!enabled||blocked||pending||retryTimer||anchor===null||(!holding&&sequence<2))return;
  const start=contiguous(anchor),endLimit=anchor+limit();
  if(start>=endLimit)return;
  const end=Math.min(endLimit,start+chunkSize()),stamp=version,abort=new AbortController(),job={start,end,abort};
  pending=job;
  job.promise=Promise.resolve().then(()=>fetchChunk(start,end,abort.signal,true)).then(data=>{
   if(enabled&&stamp===version&&!abort.signal.aborted&&end>anchor){entries.push({start,end,bytes:data});entries.sort((a,b)=>a.start-b.start);failures=0;}
  },err=>{
   if(stamp!==version)return;
   blocked=true;
   // A manual pause has no consumer to wake the cache. Retry only temporary
   // failures, finitely, and never permission errors or canceled reads.
   if(holding&&recoverablePlaybackError(err)&&failures<3){
    const wait=2000*2**failures++;retryTimer=setTimeout(()=>{retryTimer=null;if(enabled&&holding&&version===stamp){blocked=false;pump();}},wait);retryTimer?.unref?.();
   }
  }).finally(()=>{
   if(pending===job){pending=null;if(stamp===version)pump();}
  });
 }
 async function read(start,end,signal){
  if(!enabled)return fetchChunk(start,end,signal);
  const inPending=()=>pending&&pending.start<=start&&start<pending.end;
  // Returning to the paused position may ask for a previous keyframe or
  // metadata. Preserve the downloaded window instead of throwing it away.
  if(!holding&&anchor!==null&&start!==anchor&&((start<anchor&&!preserve)||(start>contiguous(anchor)&&!inPending())))reset();
  const stamp=version;
  let entry=find(start);
  if(!entry&&inPending()){
   await pending.promise;if(signal.aborted)throw signal.reason||new DOMException('Cancelado','AbortError');entry=find(start);
  }
  const endOfRead=preserve&&anchor!==null&&start<anchor?Math.min(end,anchor):end;
  const data=entry?entry.bytes.subarray(start-entry.start,Math.min(end,entry.end)-entry.start):await fetchChunk(start,endOfRead,signal);
  if(signal.aborted)throw signal.reason||new DOMException('Cancelado','AbortError');
  if(enabled&&stamp===version){
   if(holding&&anchor!==null)return data; // late reads from the stopped decoder cannot relocate the paused reservation
   if(preserve&&anchor!==null&&start<anchor)return data;
   if(anchor!==null&&start!==anchor&&!preserve)reset();
   // Explicit seeks call stop; a real discontinuous forward demand starts
   // a new window. A demand inside the preserved reserve can reuse its bytes.
   if(anchor!==null&&start>contiguous(anchor)&&!entry)reset();
   sequence=start===anchor||preserve&&anchor!==null?sequence+1:1;
   anchor=start+data.length;entries=entries.filter(e=>e.end>anchor-(preserve?KEEP_READ_BEHIND:0));
   blocked=false;failures=0;clearRetry();pump();
  }
  return data;
 }
 function enable(value,hold=false){
  const next=Math.min(MAX_LOOKAHEAD,Math.max(0,Math.floor(Number(value)||0)));
  if(!next){enabled=false;holding=false;reset();target=0;return;}
  if(!enabled)reset();
  enabled=true;target=next;holding=hold;
  if(hold){preserve=true;failures=0;}
  blocked=false;clearRetry();pump();
 }
 return {read,enable,hold(value){enable(value,true);},stop(){enabled=false;holding=false;target=0;reset();},get bytes(){return bytes();},
  get state(){return {bytes:bytes(),target:limit(),active:!!pending||!!retryTimer,anchored:anchor!==null,holding};},
  async refill(minBytes,ms){
   const deadline=performance.now()+ms,stamp=version;
   while(enabled&&version===stamp&&pending&&bytes()<Math.min(minBytes,limit())&&performance.now()<deadline){
    const remaining=deadline-performance.now();
    let timer;await Promise.race([pending.promise,new Promise(resolve=>{timer=setTimeout(resolve,Math.max(1,remaining));})]);clearTimeout(timer);
   }
  }
 };
}
export function driveRangeSource({id,size,getToken,signal,fetcher=fetch,onUnauthorized=()=>{},onNetworkProgress=()=>{},onNetworkRetry=()=>{},maxBytes=Infinity,maxRequests=Infinity,prefetchProfile='network',retryWait=retryDelay,headerTimeoutMs=15000,idleTimeoutMs=12000,now=()=>performance.now()}){
 if(!/^[\w-]{12,160}$/.test(id)||!Number.isSafeInteger(size)||size<=0)throw Error('El archivo no tiene un tamaño válido en Drive.');
 const abort=new AbortController();const stop=()=>abort.abort();if(signal?.aborted)stop();else signal?.addEventListener('abort',stop,{once:true});
 const url='https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id)+'?alt=media&supportsAllDrives=true';
 let totalBytes=0,totalRequests=0,rangeBytes=CHUNK_SIZE;
 const minRange=256*1024;
 const cancelResponse=r=>{try{void r?.body?.cancel().catch(()=>{});}catch{}};
 async function chunk(start,end,readSignal,speculative=false){
  const expected=end-start;if(totalBytes+expected>maxBytes)throw Error('Límite de datos para la miniatura.');totalBytes+=expected;
  const attempts=maxBytes===Infinity&&!speculative?4:1;
  for(let attempt=0;attempt<attempts;attempt++){
   if(readSignal.aborted)throw readSignal.reason||new DOMException('Cancelado','AbortError');
   if(++totalRequests>maxRequests)throw Error('Límite de solicitudes para la miniatura.');
   const token=getToken();if(!token)throw Error('Reconecta Google Drive para reproducir.');
   const request=new AbortController(),cancel=()=>request.abort(readSignal.reason);readSignal.addEventListener('abort',cancel,{once:true});
   let r,reader;const began=now();
   try{
    try{r=await waitForIO(()=>fetcher(url,{headers:{Authorization:'Bearer '+token,Range:'bytes='+start+'-'+(end-1)},signal:request.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'}),request,headerTimeoutMs,'Drive no respondió a tiempo.');}
    catch(err){if(readSignal.aborted)throw err;throw recoverablePlaybackError(err)?err:new PlaybackNetworkError('No se pudo conectar con Drive.',err);}
    if(r.status===401){onUnauthorized();throw Error('El permiso de Drive venció.');}
    if(await waitForIO(()=>retryable(r),request,idleTimeoutMs,'Drive no respondió a tiempo.'))throw new PlaybackNetworkError('Drive está limitando el tráfico o no está disponible.');
    if(r.status!==206&&!(r.status===200&&start===0&&end===size))throw Error(r.status===403||r.status===404?'Drive no permite leer este archivo.':'Drive no entregó el fragmento solicitado ('+r.status+').');
    const range=r.headers.get('content-range');
    if(range&&range!=='bytes '+start+'-'+(end-1)+'/'+size)throw Error('Drive devolvió un rango inesperado.');
    const bytes=new Uint8Array(expected);reader=r.body?.getReader();
    if(!reader)throw new PlaybackNetworkError('Drive no devolvió datos.');
    let offset=0,lastData=now();
    while(true){
     let result;try{result=await waitForIO(()=>reader.read(),request,Math.max(1,idleTimeoutMs-(now()-lastData)),'Se interrumpió la descarga de vídeo.');}
     catch(err){if(readSignal.aborted)throw err;throw recoverablePlaybackError(err)?err:new PlaybackNetworkError('Se interrumpió la descarga de vídeo.',err);}
     if(result.done)break;
     const value=result.value;if(!value?.length)continue;
     if(offset+value.length>expected)throw Error('Fragmento de Drive demasiado grande.');
     bytes.set(value,offset);offset+=value.length;lastData=now();onNetworkProgress({bytes:value.length});
    }
    if(offset!==expected)throw new PlaybackNetworkError('Fragmento de Drive incompleto.');
    // Adjust transport fragment sizes to latency, not the encoded video bitrate.
    if(maxBytes===Infinity&&expected>=rangeBytes/2){
     const elapsed=now()-began;if(elapsed>4000)rangeBytes=Math.max(minRange,Math.floor(rangeBytes/2));
     else if(elapsed<1000)rangeBytes=Math.min(CHUNK_SIZE,rangeBytes*2);
    }
    if(attempt>0)onNetworkRetry({recovered:true,attempt});
    return bytes;
   }catch(err){
    if(readSignal.aborted||!recoverablePlaybackError(err)||attempt===attempts-1)throw err;
    rangeBytes=Math.max(minRange,Math.floor(rangeBytes/2));onNetworkRetry({recovered:false,attempt:attempt+1});
    // Discard partial data before retrying the exact same byte range.
    request.abort();await retryWait(400*2**attempt+Math.random()*200,readSignal);
   }finally{
    readSignal.removeEventListener('abort',cancel);request.abort();
    if(reader){try{void reader.cancel().catch(()=>{});}catch{}try{reader.releaseLock();}catch{}}
    else cancelResponse(r);
   }
  }
 }
 const ahead=forwardCache({size,fetchChunk:chunk,chunkSize:()=>rangeBytes});
 abort.signal.addEventListener('abort',()=>ahead.stop(),{once:true});
 return {getSize:()=>size,enableReadAhead(bytes){if(maxBytes===Infinity&&maxRequests===Infinity&&!abort.signal.aborted)ahead.enable(bytes);},holdReadAhead(bytes){if(maxBytes===Infinity&&maxRequests===Infinity&&!abort.signal.aborted)ahead.hold(bytes);},get readAheadState(){return ahead.state;},stopReadAhead(){ahead.stop();},refillReadAhead(bytes,ms){return ahead.refill(bytes,ms);},get readAheadBytes(){return ahead.bytes;},read(start,end){
  let at=start;const local=new AbortController(),cancel=()=>local.abort(abort.signal.reason);
  if(abort.signal.aborted)cancel();else abort.signal.addEventListener('abort',cancel,{once:true});
  const release=()=>abort.signal.removeEventListener('abort',cancel);
  return new ReadableStream({async pull(controller){
   if(at>=end){release();controller.close();return;}
   try{const stop=Math.min(end,at+rangeBytes);const bytes=await ahead.read(at,stop,local.signal);if(local.signal.aborted)return;controller.enqueue(bytes);at+=bytes.length;if(at===end){release();controller.close();}}
   catch(err){release();if(!local.signal.aborted||abort.signal.aborted)try{controller.error(err);}catch{}}
  },cancel(){release();local.abort();}});
 },dispose:()=>{signal?.removeEventListener('abort',stop);abort.abort();},maxCacheSize:24*1024*1024,prefetchProfile,handleUnhandledError:()=>{}};
}
let modules;
async function loadDecoders(){
 if(!modules)modules=(async()=>{const mb=await import('./vendor/mediabunny.min.mjs');
  for(const name of ['ac3','dts'])try{globalThis[Symbol.for('@mediabunny/'+name+':workerUrl')]=new URL('./vendor/mediabunny-'+name+'.worker.js',import.meta.url).href;
   const ext=name==='ac3'?await import('./vendor/mediabunny-ac3.min.mjs'):await import('./vendor/mediabunny-dts.min.mjs');(name==='ac3'?ext.registerAc3Decoder:ext.registerDtsDecoder)();
  }catch{/* Native decoder can still be used. */}return mb;})();return modules;
}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
export const clampTime=(p,d)=>Math.max(0,Math.min(Number.isFinite(d)?d:0,Number(p)||0));
// Quality limits the rendered image, never upscales or requests a different source file.
export const normalizeQuality=value=>['480','720','1080','original'].includes(value)?value:'720';
export const normalizeAspect=value=>['cover','contain','fill','scale-down'].includes(value)?value:'cover';
export function qualityDimensions(width,height,mode){
 const limit={480:[854,480],720:[1280,720],1080:[1920,1080]}[normalizeQuality(mode)];
 if(!limit)return {width,height};
 const [w,h]=width>=height?limit:[limit[1],limit[0]],scale=Math.min(1,w/width,h/height);
 return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
const languageAliases={spa:'es',eng:'en',jpn:'ja',por:'pt',fra:'fr',fre:'fr',deu:'de',ger:'de',ita:'it',rus:'ru',zho:'zh',chi:'zh',kor:'ko',ara:'ar',cat:'ca',hin:'hi',nld:'nl',dut:'nl',pol:'pl',tur:'tr',swe:'sv',dan:'da',nor:'no',fin:'fi',ukr:'uk',ces:'cs',cze:'cs',ell:'el',gre:'el',heb:'he',ron:'ro',rum:'ro'};
const namedLanguages=[['es',/\b(espa[ñn]ol|spanish|castellano|latino(?:am[eé]rica(?:no)?)?)\b/i],['en',/\b(english|ingl[eé]s)\b/i],['ja',/\b(japanese|japon[eé]s)\b/i],['pt',/\b(portugu[eéê]s|portuguese)\b/i],['fr',/\b(french|franc[eé]s)\b/i],['de',/\b(german|alem[aá]n)\b/i],['it',/\b(italian|italiano)\b/i],['ko',/\b(korean|coreano)\b/i],['zh',/\b(chinese|chino|mandar[ií]n)\b/i],['ru',/\b(russian|ruso)\b/i]];
export function audioLanguage(language,name=''){
 const raw=String(language||'').trim().toLowerCase().replace(/_/g,'-'),[primary,...region]=raw.split('-');
 let code=languageAliases[primary]||primary;
 if(!code||['und','mul','mis','zxx','unknown'].includes(code)){const matched=namedLanguages.filter(([,pattern])=>pattern.test(name));code=matched.length===1?matched[0][0]:'';region.length=0;}
 if(!code||!/^([a-z]{2,3})$/.test(code))return {code:'',label:''};
 try{const tag=[code,...region].join('-'),display=new Intl.DisplayNames(['es'],{type:'language',fallback:'none',languageDisplay:'standard'}).of(tag);if(display)return {code,label:display.charAt(0).toLocaleUpperCase('es')+display.slice(1)};}catch{}
 return {code:'',label:''};
}
export function labelAudioTracks(tracks){
 const resolved=tracks.map(t=>{const lang=audioLanguage(t.language,t.name);return {...t,languageCode:lang.code,label:lang.label||'Audio '+(t.index+1)};});
 const counts=new Map(),seen=new Map();for(const t of resolved)counts.set(t.label,(counts.get(t.label)||0)+1);
 return resolved.map(t=>{if(counts.get(t.label)<2)return t;const n=(seen.get(t.label)||0)+1;seen.set(t.label,n);return {...t,label:t.label+' ('+n+')'};});
}
// Web Audio schedules every buffer on AudioContext.currentTime. A device
// timestamp is just an estimate of output latency, NOT an independent clock.
// Capture a plausible latency once per play/seek so a drifting Android
// getOutputTimestamp() estimate can never accumulate A/V desynchronization.
export function measuredAudioLatency(ctx,perfNow){
 const render=ctx.currentTime;
 const reported=Math.min(1,[ctx.baseLatency,ctx.outputLatency].reduce((n,x)=>n+(Number.isFinite(x)&&x>0?x:0),0));
 try{
  const stamp=ctx.getOutputTimestamp?.(),age=(perfNow??performance.now())-stamp?.performanceTime;
  if(Number.isFinite(stamp?.contextTime)&&stamp.contextTime>=0&&stamp.performanceTime>0&&age>=0&&age<1000){
   const latency=render-(stamp.contextTime+age/1000);
   const plausible=Math.min(1,Math.max(.35,reported+.12));
   if(latency>=0&&latency<=plausible)return latency;
  }
 }catch{}
 return reported;
}
export function audioPresentationTime(ctx,perfNow){
 return Math.max(0,ctx.currentTime-(ctx.state==='running'?measuredAudioLatency(ctx,perfNow):0));
}
export function createAudioRenderClock(ctx,perfNow){
 const latency=measuredAudioLatency(ctx,perfNow);
 return {latency,now:()=>Math.max(0,ctx.currentTime-latency)};
}
// Presentation timestamps stay anchored to the same media time, never to the
// time at which an individual decoded buffer happens to arrive.
export function audioSchedule(buffer,mediaStart,clockStart,renderTime){
 const when=clockStart+buffer.timestamp-mediaStart,trim=Math.max(0,mediaStart-buffer.timestamp);
 const late=Math.max(0,renderTime+.012-(when+trim)),offset=trim+late;
 return {when:when+offset,offset,late,end:buffer.timestamp+buffer.buffer.duration,valid:offset<buffer.buffer.duration};
}
export function takeDueFrame(queue,time){
 let newest=null;
 while(queue.length&&queue[0].timestamp<=time+.008){newest?.close?.();newest=queue.shift();}
 return newest;
}
export const DEFAULT_AUDIO_DELAY=60;
export function normalizeAudioDelay(value){
 const n=value===null||value===undefined||String(value).trim()===''?NaN:Number(value);
 return Number.isFinite(n)?Math.max(-500,Math.min(500,Math.round(n/10)*10)):DEFAULT_AUDIO_DELAY;
}
// rAF runs before the next screen paint. Present slightly ahead of that paint
// rather than waiting until the audible clock has already passed the frame.
const DISPLAY_LEAD=.018,VIDEO_REBUFFER_LAG=.12,AUDIO_REBUFFER_LAG=.20;
// Limit queued sound even if the browser stops calling requestAnimationFrame.
// The render horizon must include the actual output latency and a small
// scheduling margin, but never seconds of audio ahead of the displayed image.
export function audioMaySchedule(timestamp,renderMedia,displayedThrough,latency,offset=0){
 const margin=Math.max(.30,latency+.15+Math.max(0,-offset));
 return timestamp<=renderMedia+.4&&timestamp+offset<=displayedThrough+margin;
}

export function createVideoPlayer(options){return createRecoveringPlayer(options,async opts=>{
 if(opts.decoderModule)return createVideoCore(opts);
 if(legacyFormat(opts.item))return createLegacyPlayer(opts);
 try{return await createVideoCore(opts);}catch(error){
  if(opts.signal?.aborted||!legacyFallbackError(error))throw error;
  opts.onStatus('Probando el motor de formatos antiguos…');return createLegacyPlayer(opts);
 }
});}
async function createVideoCore({item,canvas,getToken,signal,onUnauthorized,onUpdate,onStatus,onError,onEnded=()=>{},onTracks,onQuality=()=>{},quality='720',startAt=0,audioContext=null,audioDelay=DEFAULT_AUDIO_DELAY,decoderModule=null,nativeElement=null,preferNative=true,onMode=()=>{},onNetworkProgress=()=>{},resumeExact=false}){
 const mb=decoderModule||await loadDecoders(),source=driveRangeSource({id:item.id,size:item.size,getToken,signal,onUnauthorized,onNetworkProgress,onNetworkRetry:({recovered,attempt})=>onStatus(recovered?'Descarga recuperada.':'Reconectando a Drive · fragmento '+attempt+' de 3…')});
 const input=new mb.Input({source:new mb.CustomSource(source),formats:mb.ALL_FORMATS});
 let native=null,nativeAllowed=preferNative,disposed=false,generation=0,ctx=audioContext,gain,videoSink,audioSink,selected=-1,tracks=[],duration=0,first=0,position=0,base=0,clockStart=0,playing=false,loading=false,frameId=0,iterators=[],nodes=new Set(),volume=1,bufferRetries=0;
 const c=canvas.getContext('2d',{alpha:false});
 const renderNow=()=>audioSink&&ctx?ctx.currentTime:performance.now()/1000;
 let pausedPreload=false,pausedTimer=null;
 let lastClock=0,audioClock=null,syncDelay=normalizeAudioDelay(audioDelay)/1000,releasePlayback=()=>{},diagnostics=null,recoveries=0,droppedFrames=0,videoCodec='';
 const presentationNow=()=>{const t=audioClock?audioClock.now():renderNow();lastClock=Math.max(lastClock,t);return lastClock;};
 const current=()=>playing?clampTime(base+Math.max(0,presentationNow()-clockStart),duration):position;
 const active=g=>!disposed&&generation===g;
 function update(){if(!disposed){const reserve=source.readAheadState;if(diagnostics&&!playing)diagnostics={...diagnostics,readAheadBytes:reserve.bytes};onUpdate({position:current(),duration,playing,loading,sync:diagnostics,buffer:{kind:'bytes',loaded:reserve.bytes,target:reserve.target,paused:pausedPreload,active:reserve.active,anchored:reserve.anchored}});}}
 function clearPaused(){clearInterval(pausedTimer);pausedTimer=null;pausedPreload=false;}
 function stop(keepAhead=false){position=current();clearPaused();if(!keepAhead)source.stopReadAhead();if(diagnostics)diagnostics={...diagnostics,readAheadBytes:source.readAheadBytes};generation++;playing=loading=false;cancelAnimationFrame(frameId);releasePlayback();releasePlayback=()=>{};for(const n of nodes)try{n.stop();}catch{}nodes.clear();for(const it of iterators)void it.return().catch(()=>{});iterators=[];update();}
 function pauseWithReserve({preload=true}={}){
  if(!preload){stop();onStatus('En pausa');return;}
  // Freeze the common A/V clock and keep the authenticated compressed window.
  stop(true);pausedPreload=true;source.holdReadAhead(videoPauseAheadBytes(item.size,duration));
  const started=performance.now();
  const report=()=>{
   if(disposed||!pausedPreload)return;
   const r=source.readAheadState;
   update();
   if(r.anchored&&r.bytes>=r.target){onStatus('En pausa · reserva preparada');clearInterval(pausedTimer);pausedTimer=null;}
   else if(!r.active&&(r.anchored||performance.now()-started>5000)){onStatus(r.anchored?'En pausa · reserva disponible':'En pausa · sin reserva todavía');clearInterval(pausedTimer);pausedTimer=null;}
  };
  onStatus('En pausa · acumulando datos…');pausedTimer=setInterval(report,350);pausedTimer?.unref?.();report();
 }
 function draw(frame){if(!frame)return;try{
  if(canvas.width!==dimensions.width||canvas.height!==dimensions.height){canvas.width=dimensions.width;canvas.height=dimensions.height;}
  frame.drawWithFit(c,{fit:'contain'});
 }finally{frame.close();}
 }
 function error(err){stop();onError(err?.message||'No fue posible reproducir este archivo.',err);}
 function dispose(){if(disposed)return;native?.dispose();native=null;stop();disposed=true;if(nativeElement)nativeElement.hidden=true;canvas.hidden=false;input.dispose();source.dispose();if(gain)try{gain.disconnect();}catch{}if(ctx&&!audioContext)void ctx.close().catch(()=>{});}
 let video,originalWidth,originalHeight,dimensions,currentQuality=normalizeQuality(quality);
 function showCanvas(){
  if(nativeElement)nativeElement.hidden=true;canvas.hidden=false;onMode('compatible');
 }
 function deactivateNative(p){
  if(native){native.dispose();native=null;}position=clampTime(p,duration);showCanvas();update();
 }
 async function activateNative(){
  if(!nativeAllowed||!nativeElement||typeof MediaSource==='undefined'||currentQuality!=='original'||videoCodec!=='avc'||tracks[selected]?.codec!=='aac'||disposed)return false;
  try{
   const codec=await video.getCodecParameterString();
   for(const t of tracks){
    t.mime=t.codec==='aac'?nativeMime(codec,await t.track.getCodecParameterString()):'';
    t.nativeSupported=!!t.mime&&MediaSource.isTypeSupported(t.mime);
   }
   if(disposed||signal?.aborted||currentQuality!=='original'||!tracks[selected].nativeSupported)return false;
   native=createNativeController({mb,video,tracks,selected,media:nativeElement,first,duration,bytesPerSecond:item.size/duration,startAt:position,mime:tracks[selected].mime,signal,onUpdate,onStatus,onEnded,
    onTracks,onFailure:(err,p,resume)=>{if(disposed||!native)return;if(recoverablePlaybackError(err)){deactivateNative(p);onError(err.message,err);return;}nativeAllowed=false;deactivateNative(p);onStatus('Motor nativo no disponible. Recuperando con el reproductor compatible…');if(resume)void play();}});
   native.setVolume(volume);canvas.hidden=true;nativeElement.hidden=false;onMode('native');return true;
  }catch{return false;}
 }

 function applyQuality(mode){dimensions=qualityDimensions(originalWidth,originalHeight,mode);videoSink=new mb.VideoSampleSink(video);currentQuality=mode;onQuality({mode,original:{width:originalWidth,height:originalHeight},current:dimensions});}
 try{
  video=await input.getPrimaryVideoTrack();if(!video)throw Error('No se encontró una pista de vídeo.');
  const codec=videoCodec=await video.getCodec();if(!await video.canDecode())throw Error('Códec de vídeo no compatible con este dispositivo: '+(codec||'desconocido')+'.');
  const audio=await input.getAudioTracks();
  tracks=labelAudioTracks(await Promise.all(audio.map(async(track,index)=>({track,index,codec:await track.getCodec(),language:await track.getLanguageCode(),name:await track.getName(),supported:await track.canDecode().catch(()=>false)}))));
  const available=tracks.filter(t=>t.supported);if(tracks.length&&!available.length)throw Error('Ninguna pista de audio es compatible: '+tracks.map(t=>t.codec||'desconocido').join(', ')+'.');
  selected=(available.find(t=>t.languageCode==='es')||available[0])?.index??-1;
  const all=[video,...audio];first=await input.getFirstTimestamp(all);const end=await input.getDurationFromMetadata(all)??(item.durationMs?first+item.durationMs/1000:await input.computeDuration(all));duration=end-first;
  if(!Number.isFinite(duration)||duration<=0)throw Error('No se pudo determinar la duración.');
  [originalWidth,originalHeight]=await Promise.all([video.getDisplayWidth(),video.getDisplayHeight()]);applyQuality(currentQuality);
  if(selected>=0)audioSink=new mb.AudioBufferSink(tracks[selected].track);
  position=clampTime(startAt,duration);if(!resumeExact&&position>=duration-1)position=0;
  onTracks(tracks.map(({index,label,supported})=>({index,label,supported})),selected);
  if(await activateNative())onStatus('Listo · motor nativo');else{showCanvas();onStatus('Listo · '+(codec||item.format)+(selected>=0?' / '+tracks[selected].codec:''));}update();
 }catch(err){dispose();throw err;}
 async function play(){
  if(disposed||playing||loading)return;clearPaused();if(position>=duration-.1)position=0;
  // AudioContext must be resumed in a direct user gesture on mobile.
  const g=++generation;loading=true;onStatus('Preparando reproducción…');update();
  try{
   if(audioSink){if(!ctx)ctx=primeAudioContext();if(!ctx)throw Error('Audio no disponible en este navegador.');if(!gain){gain=ctx.createGain();gain.gain.value=volume;gain.connect(ctx.destination);}if(ctx.state!=='running'){await Promise.race([ctx.resume(),delay(1400)]);if(ctx.state!=='running')throw Error('Toca reproducir para activar el audio.');}}
   if(!active(g))return;
   source.enableReadAhead(bufferRetries>0?videoRecoveryAheadBytes(item.size,duration,bufferRetries>1):videoReadAheadBytes(item.size,duration));
   const timestamp=first+position,vi=videoSink.samples(timestamp),ai=audioSink?.buffers(timestamp);iterators=[vi,...(ai?[ai]:[])];
   // Warm both decoders before starting the clock. Buffers and decoded frames
   // stay bounded even when the network is fast or playback is paused.
   const queue=[],audioQueue=[],waiters=new Set();
   const frameLimit=originalWidth*originalHeight>1920*1080?4:6;
   const waitForTick=()=>new Promise(resolve=>waiters.add(resolve));
   const wake=()=>{for(const resolve of waiters)resolve();waiters.clear();};
   releasePlayback=()=>{for(const frame of queue)frame.close();queue.length=0;audioQueue.length=0;wake();};
   let videoDone=false,audioDone=!ai,videoEnd=timestamp,audioEnd=ai?timestamp:Infinity,shownTime=null,shownEnd=timestamp;
   const addFrame=f=>{queue.push(f);videoEnd=Math.max(videoEnd,f.timestamp+Math.max(0,f.duration||0));};
   const present=f=>{shownTime=f.timestamp;shownEnd=f.timestamp+Math.max(0,f.duration||0);draw(f);};
   // A held frame is valid until the next known presentation timestamp.
   const displayedThrough=()=>Math.max(shownEnd,queue[0]?.timestamp??shownEnd);
   const countDue=(time)=>{let n=0;for(const frame of queue){if(frame.timestamp>time+.008)break;n++;}return n;};
   await Promise.all([
    (async()=>{while(active(g)&&queue.length<Math.min(frameLimit,3)){const r=await vi.next();if(!active(g)){r.value?.close?.();return;}if(r.done){videoDone=true;break;}addFrame(r.value);}})(),
    (async()=>{if(!ai)return;while(active(g)&&audioQueue.length<24){const r=await ai.next();if(!active(g))return;if(r.done){audioDone=true;break;}audioQueue.push(r.value);if(r.value.timestamp+r.value.buffer.duration>=timestamp+.3)break;}})()
   ]);
   if(!active(g))return;
   // After starvation only, try to rebuild a small reserve of compressed data
   // before running the common clock again. No decoded-frame explosion.
   if(bufferRetries>0){onStatus('Acumulando datos antes de continuar…');const progress=setInterval(()=>{if(active(g))update();},350);progress?.unref?.();try{await source.refillReadAhead(videoRecoveryAheadBytes(item.size,duration,bufferRetries>1),15000);}finally{clearInterval(progress);}if(!active(g))return;}
   if(!queue.length)throw Error('No se encontraron más fotogramas.');
   const initial=takeDueFrame(queue,timestamp);if(initial)present(initial);
   const soundOffset=ai?syncDelay:0;
   base=position;lastClock=0;audioClock=ai?createAudioRenderClock(ctx):null;clockStart=renderNow()+.25+Math.max(0,-soundOffset);loading=false;playing=true;
   function bufferWarning(){
    if(!active(g))return;
    const p=clampTime(Math.max(base,Math.min(current(),audioEnd-first+soundOffset,displayedThrough()-first)-.04),duration);
    stop(true);position=p;
    if(bufferRetries>=2){source.stopReadAhead();update();onError('No hay suficientes datos para mantener audio e imagen sincronizados.',new PlaybackNetworkError('Búfer insuficiente para continuar.'));return;}
    bufferRetries++;recoveries++;source.holdReadAhead(videoRecoveryAheadBytes(item.size,duration,bufferRetries>1));const retry=generation;loading=true;onStatus('Sincronizando audio y vídeo…');update();
    void delay(650*bufferRetries).then(()=>{if(active(retry)){loading=false;void play();}});
   }
   async function audioLoop(){
    if(!ai)return;
    while(active(g)){
     let b=audioQueue.shift();
     if(!b){if(audioDone)return;const result=await ai.next();if(!active(g))return;if(result.done){audioDone=true;return;}b=result.value;}
     // Use the render clock here: the device-output clock is only for showing frames.
     while(active(g)&&!audioMaySchedule(b.timestamp,timestamp+Math.max(0,renderNow()-clockStart-soundOffset),
      videoDone&&!queue.length?Infinity:displayedThrough(),audioClock.latency,soundOffset))await waitForTick();
     if(!active(g))return;
     const schedule=audioSchedule(b,timestamp,clockStart+soundOffset,renderNow());
     if(schedule.late>.12&&schedule.end>timestamp){bufferWarning();return;}
     if(schedule.valid){
      const n=ctx.createBufferSource();n.buffer=b.buffer;n.connect(gain);nodes.add(n);n.onended=()=>{nodes.delete(n);try{n.disconnect();}catch{}};
      n.start(schedule.when,schedule.offset);audioEnd=Math.max(audioEnd,schedule.end);
     }
    }
   }
   async function videoLoop(){
    while(active(g)&&!videoDone){
     // Queue decoded samples, not intermediate canvases. Paint only the
     // one that will actually be displayed, and close discarded VideoFrames.
     if(queue.length>=frameLimit){await waitForTick();continue;}
     const result=await vi.next();if(!active(g)){result.value?.close?.();return;}
     if(result.done){videoDone=true;return;}addFrame(result.value);
    }
   }
   let lastUIUpdate=-Infinity;
   const tick=()=>{
    if(!active(g)||!playing)return;
    try{
    const positionNow=current(),time=first+positionNow;
    // Never draw a backlog one by one. Present at most the newest due frame.
    const dueCount=countDue(time+DISPLAY_LEAD);
    const due=takeDueFrame(queue,time+DISPLAY_LEAD);
    if(due){droppedFrames+=Math.max(0,dueCount-1);present(due);}
    const lag=Math.max(0,time-displayedThrough());
    diagnostics={videoCodec,audioCodec:tracks[selected]?.codec||'',position:positionNow,frameTime:shownTime===null?null:shownTime-first,
      lagMs:Math.round(lag*1000),latencyMs:Math.round((audioClock?.latency||0)*1000),droppedFrames,recoveries,renderedAheadMs:ai?Math.max(0,Math.round((audioEnd-time+soundOffset)*1000)):0,readAheadBytes:source.readAheadBytes,quality:currentQuality};
    if(positionNow>=duration-.04&&presentationNow()-clockStart>=duration-base+Math.max(0,soundOffset)-.01){stop();position=duration;onStatus('Reproducción terminada');update();onEnded();return;}
    if(positionNow-base>12)bufferRetries=0;
    if((!audioDone&&time-soundOffset>audioEnd+AUDIO_REBUFFER_LAG)||(!(videoDone&&!queue.length)&&(lag>VIDEO_REBUFFER_LAG||time>videoEnd+VIDEO_REBUFFER_LAG))){bufferWarning();return;}
    const uiNow=performance.now();if(uiNow-lastUIUpdate>=120){lastUIUpdate=uiNow;update();}wake();frameId=requestAnimationFrame(tick);
    }catch(err){if(active(g))error(err);}
   };
   onStatus('Reproduciendo');void audioLoop().catch(e=>{if(active(g))error(e)});void videoLoop().catch(e=>{if(active(g))error(e)});if(active(g))tick();
  }catch(err){if(active(g))error(err);}
 }
 async function seek(value){const resume=playing||loading;stop();position=clampTime(value,duration);update();if(resume)await play();else{const g=generation;onStatus('Buscando…');try{const f=await videoSink.getSample(first+Math.min(position,Math.max(0,duration-.05)));if(active(g)){draw(f);onStatus('En pausa');}else f?.close?.();}catch(err){if(active(g))error(err);}}}
 async function selectQuality(value){
  const mode=normalizeQuality(value);if(disposed||mode===currentQuality)return;
  const resume=native?native.playing:playing||loading;
  if(native)deactivateNative(native.position);else stop();const g=generation;
  try{applyQuality(mode);if(await activateNative()){if(resume)native.play();else update();return;}if(resume)await play();else{onStatus('Ajustando resolución…');const f=await videoSink.getSample(first+Math.min(position,Math.max(0,duration-.05)));if(active(g)){draw(f);onStatus('En pausa');}else f?.close?.();}}
  catch(err){if(active(g))error(err);}
 }
 async function setAudioDelay(value){
  const next=normalizeAudioDelay(value)/1000;if(disposed||next===syncDelay)return;
  const resume=playing||loading;if(resume)stop();syncDelay=next;
  if(resume)await play();
 }
 return {play(){return native?native.play():play();},selectQuality,setAudioDelay(value){if(!native)return setAudioDelay(value);},
  pause(options){if(native){native.pause(options);return;}pauseWithReserve(options);},seek(value){return native?native.seek(value):seek(value);},dispose,
  get position(){return native?native.position:current()},get duration(){return duration},get playing(){return native?native.playing:playing||loading},
  setVolume(v){volume=Math.max(0,Math.min(1,Number(v)||0));if(gain)gain.gain.value=volume;native?.setVolume(volume);},
  async selectAudio(index){const t=tracks.find(x=>x.index===Number(index)&&x.supported);if(!t)return;
    const resume=native?native.playing:playing||loading;
    if(native){if(await native.selectAudio(t.index)){selected=t.index;audioSink=new mb.AudioBufferSink(t.track);return;}deactivateNative(native.position);}else stop();
    selected=t.index;audioSink=new mb.AudioBufferSink(t.track);if(resume)await play();else onStatus('Audio: '+t.label);
  }};
}

// One still from a short, bounded read. No audio decoding and no persistent media file.
export async function createEpisodeThumbnail({item,getToken,signal,onUnauthorized,width=320}){
 const mb=await loadDecoders();if(signal?.aborted)throw new DOMException('Cancelado','AbortError');
 const source=driveRangeSource({id:item.id,size:item.size,getToken,signal,onUnauthorized,maxBytes:12*1024*1024,maxRequests:48,prefetchProfile:'none'});
 const input=new mb.Input({source:new mb.CustomSource(source),formats:mb.ALL_FORMATS});
 try{const track=await input.getPrimaryVideoTrack();if(!track||!await track.canDecode())return null;
  const t=await track.getFirstTimestamp(),end=await input.getDurationFromMetadata([track]),sink=new mb.CanvasSink(track,{width:Math.max(320,Math.min(960,Number(width)||320)),poolSize:1});
  const frame=await sink.getCanvas(end&&end>t+4?t+3:t);if(!frame||signal?.aborted)return null;const canvas=frame.canvas;
  if(typeof canvas.convertToBlob==='function')return await canvas.convertToBlob({type:'image/jpeg',quality:.77});
  return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.77));
 }finally{input.dispose();source.dispose();}
}
