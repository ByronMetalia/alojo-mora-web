import {norm,validId} from './library.js?v=20261222-music2';
import {driveRangeSource} from './video-player.js?v=20261222-native1';

// The folder is the album identity; embedded tags complement, not replace, an explicit artist/album path.
const compare=(a,b)=>String(a).localeCompare(String(b),'es',{numeric:true,sensitivity:'base'});
const clean=s=>String(s||'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,200);
const positive=n=>Number.isInteger(Number(n))&&Number(n)>0&&Number(n)<10000?Number(n):null;
const imageMime=/^image\/(jpeg|png|webp|gif)$/i;
export const musicKey=item=>item.id+':'+(item.modifiedTime||'');
export function trackInfo(item,tags={}){
 const path=item.musicPath||String(item.folder||'').split(' / ').filter(Boolean);
 const raw=clean(item.fileName||item.title).replace(/\.[a-z0-9]{2,5}$/i,'').replace(/_/g,' ');
 const numbered=raw.match(/^(\d{1,3})[.\s_-]+(.+)$/),rest=numbered?numbered[2]:raw;
 const split=rest.match(/^(.+?)\s+[-–—]\s+(.+)$/);
 const explicit=path.length>=2,artistFolder=explicit?path[0]:'',albumFolder=explicit?path[1]:path[0]||'';
 const artist=clean(artistFolder||tags.albumArtist||tags.artist||split?.[1]||'Artista sin identificar');
 const album=clean(albumFolder||tags.album||'Sencillos');
 const discFolder=path.slice(2).map(s=>s.match(/^(?:cd|disco|disc)\s*0*(\d+)$/i)).find(Boolean);
 const title=clean(tags.title||(split&&norm(split[1])===norm(artist)?split[2]:rest)||item.title);
 const albumKey=item.musicAlbumFolder?'folder:'+item.musicAlbumFolder:albumFolder?'path:'+path.slice(0,explicit?2:1).join(' / '):'tags:'+norm(artist)+'/'+norm(album);
 return {item,id:item.id,title,artist,album,albumKey,artistKey:norm(artist)||'unknown',trackArtist:clean(tags.artist||artist),track:positive(tags.trackNumber)||positive(numbered?.[1]),disc:positive(tags.discNumber)||positive(discFolder?.[1])||1,genre:clean(tags.genre),year:positive(tags.year),duration:Math.max(0,Number(tags.duration)||Number(item.durationMs)/1000||0),modifiedTime:item.modifiedTime||''};
}
export function musicGroups(items,getTags=()=>null){
 const albums=new Map(),artists=new Map(),tracks=new Map();
 for(const item of items){if(item.kind!=='music')continue;const t=trackInfo(item,getTags(item)||{});tracks.set(t.id,t);
  // Include artist for the exceptional case of a folder containing multiple loose artists.
  const key=t.albumKey;let a=albums.get(key);
  if(!a){a={key,title:t.album,artist:t.artist,artistKey:t.artistKey,tracks:[],cover:item.musicCover||null,modifiedTime:t.modifiedTime};albums.set(key,a);}
  a.tracks.push(t);if(!a.cover&&item.musicCover)a.cover=item.musicCover;if(t.modifiedTime>a.modifiedTime)a.modifiedTime=t.modifiedTime;
 }
 for(const a of albums.values()){
  a.tracks.sort((x,y)=>x.disc-y.disc||(x.track??Infinity)-(y.track??Infinity)||compare(x.title,y.title)||compare(x.id,y.id));
  // Folder-based artist assignment is stable. If folder did not name the artist, prefer the first known one.
  if(a.artist==='Artista sin identificar'){const found=a.tracks.find(t=>t.artist!=='Artista sin identificar');if(found){a.artist=found.artist;a.artistKey=found.artistKey;}}
  let artist=artists.get(a.artistKey);if(!artist){artist={key:a.artistKey,name:a.artist,albums:[],count:0};artists.set(a.artistKey,artist);}artist.albums.push(a);artist.count+=a.tracks.length;
 }
 const albumList=[...albums.values()].sort((a,b)=>compare(a.title,b.title));const artistList=[...artists.values()].sort((a,b)=>compare(a.name,b.name));for(const artist of artistList)artist.albums.sort((a,b)=>compare(a.title,b.title));
 return {albums,artists,tracks,albumList,artistList};
}
let decoder;
async function getDecoder(){return decoder||(decoder=import('./vendor/mediabunny.min.mjs'))}
export function normalizeMusicTags(tags={},duration=0){
 const images=(tags.images||[]).filter(x=>imageMime.test(x.mimeType||'')&&x.data instanceof Uint8Array&&x.data.byteLength>0&&x.data.byteLength<=4*1024*1024);
 const art=images.find(x=>x.kind==='coverFront')||images.find(x=>x.kind==='unknown')||images[0];
 return {title:clean(tags.title),artist:clean(tags.artist),albumArtist:clean(tags.albumArtist),album:clean(tags.album),trackNumber:positive(tags.trackNumber),discNumber:positive(tags.discNumber),genre:clean(tags.genre),year:tags.date instanceof Date&&Number.isFinite(tags.date.getTime())?tags.date.getUTCFullYear():null,duration:Math.max(0,Number(duration)||0),picture:art?new Blob([art.data],{type:art.mimeType}):null};
}
export async function readMusicTags({item,blob,getToken,signal,onUnauthorized,decoderModule}){
 const mb=decoderModule||await getDecoder();
 const range=blob?null:driveRangeSource({id:item.id,size:item.size,getToken,signal,onUnauthorized,maxBytes:8*1024*1024,maxRequests:18,prefetchProfile:'none'});
 const input=new mb.Input({source:blob?new mb.BlobSource(blob):new mb.CustomSource(range),formats:mb.ALL_FORMATS});
 try{const tags=await input.getMetadataTags();let duration=0;try{duration=await input.getDurationFromMetadata()||0}catch{}return normalizeMusicTags(tags,duration);}
 finally{input.dispose();range?.dispose();}
}
const audioTypes={MP3:'audio/mpeg',M4A:'audio/mp4',M4B:'audio/mp4',AAC:'audio/aac',FLAC:'audio/flac',WAV:'audio/wav',WAVE:'audio/wav',WAP:'audio/wav',OGG:'audio/ogg',OGA:'audio/ogg',OPUS:'audio/ogg',AIFF:'audio/aiff',AIF:'audio/aiff',WMA:'audio/x-ms-wma',ALAC:'audio/mp4',AMR:'audio/amr'};
export const MAX_AUDIO_BYTES=96*1024*1024;
export async function fetchMusicBlob({item,getToken,signal,onUnauthorized=()=>{},cover=false,fetcher=fetch,onProgress=()=>{}}){
 const max=cover?8*1024*1024:MAX_AUDIO_BYTES,format=String(item.format||'').toUpperCase(),declaredType=String(item.mimeType||'').toLowerCase().split(';')[0].trim();
 let type=cover?item.mimeType:audioTypes[format]||(/^audio\//.test(declaredType)?declaredType:'application/octet-stream');
 if(!cover&&/^(audio|application)\/(x-wav|wav|wave|vnd\.wave)$/.test(type))type='audio/wav';
 if(!validId(item.id)||cover&&!imageMime.test(type||''))throw Error('Archivo no válido.');
 if(item.size>max)throw Error(cover?'Portada demasiado grande.':'Esta pista supera el límite de 96 MB del reproductor.');
 const token=getToken();if(!token)throw Error('Conecta Google Drive para reproducir.');
 const r=await fetcher('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(item.id)+'?alt=media&supportsAllDrives=true',{headers:{Authorization:'Bearer '+token},signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
 if(r.status===401){onUnauthorized();throw Error('Google necesita renovar el permiso.');}
 if(!r.ok){await r.body?.cancel().catch(()=>{});throw Error('No se pudo cargar desde Drive ('+r.status+').');}
 if(Number(r.headers.get('content-length'))>max){await r.body?.cancel().catch(()=>{});throw Error('Archivo demasiado grande.');}
 const reader=r.body?.getReader();if(!reader)throw Error('Drive no entregó el archivo.');
 let total=0,reported=-1;const chunks=[],expected=Number(r.headers.get('content-length'))||Number(item.size)||0;try{while(true){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>max)throw Error('Archivo demasiado grande.');chunks.push(value);if(expected>0){const pct=Math.min(100,Math.floor(100*total/expected));if(pct>=reported+10||pct===100&&reported!==100){reported=pct;onProgress(pct);}}}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 if(!total)throw Error('Archivo vacío.');
 const blob=new Blob(chunks,{type});
 if(cover)return blob;
 // Drive may label a real WAVE file as octet-stream, or the filename may have a typo.
 // Verify the container signature rather than blindly trusting an extension or MIME.
 const head=new Uint8Array(await blob.slice(0,12).arrayBuffer());
 const signature=String.fromCharCode(...head);
 const wave=/^(RIFF|RF64|RIFX|BW64)[\s\S]{4}WAVE$/.test(signature);
 if(wave)return type==='audio/wav'?blob:blob.slice(0,blob.size,'audio/wav');
 if(['WAP','WAVE','WAV'].includes(format)||type==='audio/wav')throw Error('El archivo no contiene una cabecera WAV válida.');
 return blob;
}
// A native audio URL is a random, tab-bound capability, not a Drive link or OAuth token.
const progressiveTypes={MP3:'audio/mpeg',WAV:'audio/wav',WAVE:'audio/wav'};
export function progressiveAudioMime(item){return Number.isSafeInteger(item.size)&&item.size>0?progressiveTypes[String(item.format||'').toUpperCase()]||'':'';}
export async function openMusicStream({item,token,expiry,signal,worker=globalThis.navigator?.serviceWorker?.controller,base=globalThis.document?.baseURI,channelFactory=()=>new MessageChannel(),newKey=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join(''),ackTimeout=900}={}){
 const mime=progressiveAudioMime(item);
 if(!mime||!worker||!base||!token||!Number.isFinite(expiry)||expiry<=Date.now()||signal?.aborted)return null;
 const key=newKey();if(!/^[a-f0-9]{32}$/.test(key))return null;
 let channel;try{channel=channelFactory();}catch{return null;}
 let closed=false;
 const close=()=>{if(closed)return;closed=true;signal?.removeEventListener('abort',close);try{worker.postMessage({type:'alojo-audio-close-v1',key});}catch{}};
 const ok=await new Promise(resolve=>{
  let done=false;const finish=ok=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);channel.port1.close();resolve(ok);};
  const abort=()=>finish(false),timer=setTimeout(()=>finish(false),ackTimeout);
  channel.port1.onmessage=e=>finish(e.data?.ok===true);signal?.addEventListener('abort',abort,{once:true});
  try{worker.postMessage({type:'alojo-audio-open-v1',key,id:item.id,size:item.size,mime,token,expiry},[channel.port2]);}catch{finish(false);}
 });
 if(!ok||signal?.aborted){close();return null;}
 signal?.addEventListener('abort',close,{once:true});
 return {url:new URL('__alojo_audio/'+key,base).href,close};
}
export function shuffled(items,random=Math.random){const out=[...items];for(let i=out.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}return out;}
export function musicPlaybackError(audio,item,error){
 const format=String(item?.format||'audio').toUpperCase();
 const code=audio.error?.code;
 if(code===2)return 'Error al leer el audio. Pulsa para reintentar.';
 if(code===3)return 'No se pudo decodificar el audio '+format+'. Comprueba el formato del archivo.';
 if(code===4||error?.name==='NotSupportedError')return 'El navegador no admite esta pista '+format+' o el archivo no es válido.';
 if(code===1)return 'Se interrumpió la reproducción. Pulsa para reintentar.';
 return 'No se pudo iniciar la pista '+format+'. Pulsa para reintentar.';
}
export function createMusicPlayer({audio,load,openStream=async()=>null,onChange=()=>{},onLoaded=()=>{},canPreload=()=>false,createUrl=blob=>URL.createObjectURL(blob),revokeUrl=url=>URL.revokeObjectURL(url),random=Math.random}){
 let original=[],queue=[],index=-1,current=null,shuffle=false,repeat='off',loading=false,message='',playing=false,error=false,controller=null,generation=0,url='',preload=null,stream=null;
 // Temporary, account-scoped LRU: only a few recently loaded tracks, never written to disk.
 const MEMORY_LIMIT=48*1024*1024,PREFETCH_LIMIT=24*1024*1024,recent=new Map();let recentBytes=0;
 function cached(item){const key=musicKey(item),blob=recent.get(key);if(blob){recent.delete(key);recent.set(key,blob);}return blob||null;}
 function remember(item,blob){if(!(blob instanceof Blob)||blob.size>MEMORY_LIMIT)return;const key=musicKey(item),old=recent.get(key);if(old){recentBytes-=old.size;recent.delete(key);}recent.set(key,blob);recentBytes+=blob.size;while(recentBytes>MEMORY_LIMIT){const k=recent.keys().next().value;recentBytes-=recent.get(k).size;recent.delete(k);}}
 function clearRecent(){recent.clear();recentBytes=0;}
 const snapshot=()=>({streaming:!!stream,current,queue:[...queue],index,shuffle,repeat,loading,message,playing,error,position:url?Number(audio.currentTime)||0:0,duration:url&&Number.isFinite(audio.duration)?audio.duration:0});
 const emit=()=>onChange(snapshot());
 function dropPreload(){if(preload){preload.ctrl.abort();preload=null;}}
 function release(){const old=url,lease=stream;stream=null;url='';audio.pause();if(old){audio.removeAttribute('src');audio.load?.();if(lease)lease.close();else revokeUrl(old);}playing=false;}
 function candidate(){if(repeat==='one')return current;return queue[index+1]||(repeat==='all'?queue[0]:null);}
 function prepareTrack(item){
  if(!item||item.id===current?.id||!item.size||item.size>PREFETCH_LIMIT||!canPreload(item)||recent.has(musicKey(item))){dropPreload();return;}
  const key=musicKey(item);if(preload?.key===key)return;
  dropPreload();const ctrl=new AbortController(),job={key,ctrl,promise:null,blob:null};preload=job;
  job.promise=Promise.resolve().then(()=>ctrl.signal.aborted?null:load(item,{signal:ctrl.signal,preload:true,report:()=>{}})).then(blob=>{job.blob=blob;return blob;}).catch(()=>null);
 }
 function warm(){
  if(!playing||loading)return;
  if(stream&&audio.buffered){let ahead=0;try{for(let i=0;i<audio.buffered.length;i++)if(audio.buffered.start(i)<=audio.currentTime&&audio.buffered.end(i)>=audio.currentTime)ahead=audio.buffered.end(i)-audio.currentTime;}catch{}
   if(ahead<8&&!(audio.duration>0&&ahead>=audio.duration-audio.currentTime-.2))return;
  }
  prepareTrack(candidate());
 }
 function prime(item){if(!current&&!loading)prepareTrack(item);}
 function cancelPrime(){if(!current)dropPreload();}
 async function attemptPlay(g=generation){
  if(!url||g!==generation)return;
  const source=url,wasStream=!!stream;let timer;
  try{
   const play=Promise.resolve(audio.play());
   if(wasStream)await Promise.race([play,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('La conexión de audio demoró demasiado.')),8500)})]);else await play;
   if(g!==generation||url!==source)return;playing=!audio.paused;loading=false;error=false;message='';emit();warm();
  }catch(e){
   if(g!==generation||url!==source)return;
   if(wasStream&&e?.name!=='NotAllowedError'){void select(index,{forceBlob:true,resumeAt:Number(audio.currentTime)||0});return;}
   playing=false;loading=false;error=e?.name!=='NotAllowedError';message=e?.name==='NotAllowedError'?'Pulsa reproducir para comenzar.':musicPlaybackError(audio,current,e);emit();
  }finally{clearTimeout(timer);}
 }
 async function select(i,{forceBlob=false,resumeAt=0}={}){
  const item=queue[i];if(!item)return;const g=++generation;controller?.abort();const ctrl=new AbortController();controller=ctrl;
  const authorized=canPreload(item),hit=authorized?cached(item):null;const ready=authorized&&!hit&&preload?.key===musicKey(item)?preload:null;if(ready){preload=null;ctrl.signal.addEventListener('abort',()=>ready.ctrl.abort(),{once:true});}else dropPreload();
  current=item;index=i;loading=true;error=false;message=forceBlob?'Modo compatible · cargando pista…':'Cargando pista…';release();emit();
  const report=s=>{if(g===generation){message=s;emit();}};
  const stale=()=>ctrl.signal.aborted||g!==generation;
  try{
   let blob=hit||ready?.blob;
   if(!blob&&!forceBlob){
    const lease=await openStream(item,{signal:ctrl.signal,report});
    if(stale()){lease?.close();return;}
    // A completed preload is faster than a new request. Never wait for an unfinished
    // full-file download when progressive playback is available.
    blob=ready?.blob;
    if(lease&&blob)lease.close();
    if(lease&&!blob){
     ready?.ctrl.abort();stream=lease;url=lease.url;audio.src=url;audio.load?.();report('Iniciando reproducción…');
     if(resumeAt>0)try{audio.currentTime=resumeAt;}catch{}
     await attemptPlay(g);return;
    }
   }
   if(!blob&&ready){blob=await ready.promise;if(stale())return;}
   if(!blob)blob=await load(item,{signal:ctrl.signal,preload:false,report});
   if(stale())return;
   remember(item,blob);url=createUrl(blob);audio.src=url;audio.load?.();report('Preparando audio…');
   if(resumeAt>0)try{audio.currentTime=resumeAt;}catch{}
   void Promise.resolve(onLoaded(item,blob)).catch(()=>{});await attemptPlay(g);
  }catch(e){if(stale())return;loading=false;playing=false;error=true;message=e?.message||'No se pudo cargar la pista.';emit();}
 }
 function start(items,id,randomize=false){
  if(!items.length)return;original=[...items];shuffle=!!randomize;
  const selected=original.find(x=>x.id===id)||original[0];queue=shuffle?[selected,...shuffled(original.filter(x=>x.id!==selected.id),random)]:[...original];if(shuffle&&!id)queue=shuffled(original,random);
  void select(shuffle?0:queue.findIndex(x=>x.id===selected.id));
 }
 function next(auto=false){
  if(!current)return;
  if(auto&&repeat==='one'&&url){audio.currentTime=0;void attemptPlay();return;}
  const n=index+1;if(n<queue.length){void select(n);return;}
  if(repeat==='all'&&queue.length){void select(0);return;}
  if(auto){playing=false;loading=false;message='Álbum terminado';emit();}
 }
 function previous(){if(!current)return;if(index>0)void select(index-1);else if(url){audio.currentTime=0;emit();}}
 function toggle(){if(!current)return;if(loading){suspend();return;}if(playing){audio.pause();playing=false;emit();return;}if(url&&!error){void attemptPlay();return;}void select(index);}
 function suspend(){if(loading){generation++;controller?.abort();dropPreload();release();loading=false;message='En pausa';}else audio.pause();playing=false;emit();}
 function stop(){generation++;controller?.abort();dropPreload();clearRecent();release();original=[];queue=[];index=-1;current=null;loading=playing=error=false;message='';emit();}
 function toggleShuffle(){shuffle=!shuffle;if(current){queue=shuffle?[...queue.slice(0,index+1),...shuffled(original.filter(x=>!queue.slice(0,index+1).some(y=>y.id===x.id)),random)]:[...original];index=queue.findIndex(x=>x.id===current.id);dropPreload();warm();}emit();}
 function cycleRepeat(){repeat=repeat==='off'?'all':repeat==='all'?'one':'off';dropPreload();warm();emit();}
 function seek(value){if(url&&Number.isFinite(audio.duration)){audio.currentTime=Math.max(0,Math.min(audio.duration,Number(value)||0));emit();}}
 audio.addEventListener('timeupdate',()=>{emit();if(stream)warm();});audio.addEventListener('durationchange',emit);
 audio.addEventListener('playing',()=>{if(!current||!url)return;playing=true;loading=false;message='';error=false;emit();warm();});
 audio.addEventListener('pause',()=>{if(!current||!url)return;playing=false;emit();});
 audio.addEventListener('ended',()=>{if(current&&url)next(true);});
 audio.addEventListener('error',()=>{if(!current||!url)return;if(stream){void select(index,{forceBlob:true,resumeAt:Number(audio.currentTime)||0});return;}playing=loading=false;error=true;message=musicPlaybackError(audio,current);emit();});
 return {snapshot,start,next,previous,prime,cancelPrime,toggle,suspend,stop,toggleShuffle,cycleRepeat,seek,choose:id=>{const i=queue.findIndex(x=>x.id===id);if(i>=0)void select(i)}};
}
