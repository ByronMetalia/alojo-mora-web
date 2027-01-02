import {GOOGLE_CLIENT_ID} from './config.js';
import {createMusicUI} from './music-ui.js?v=20261224-master1';
import {scope,norm,esc,validId,folderId,scanCollection,scanFolder,SECTIONS,previewCount,matchScore,safeCover,similarity,episodeInfo,groupEpisodes,compareEpisodes,movieFolderNavigation,movieInFolder} from './library.js?v=20261224-master-access1';
import {createVideoPlayer,primeAudioContext,createEpisodeThumbnail,normalizeQuality,normalizeAspect,normalizeAudioDelay} from './video-player.js?v=20270102-pause1';
import {movieIdentity,fetchMovieMetadata,safeMovieImage,safeMovieLink,localMovieMetadata,searchMovieCandidates,selectMovieCandidate,tmdbMovieId,needsMovieSpanish,localizeMovieMetadata} from './movie-metadata.js?v=20261224-tmdb1';
import {createTmdbClient,validTmdbToken,isTmdbMovie,tmdbTvId} from './tmdb.js?v=20261224-cinema2';
import {createBookClient,validBooksKey,isbnOf,bookReviewDue,mergeAutomaticBook} from './book-metadata.js?v=20261224-local3';
import {seriesIdentity,fetchSeriesMetadata,safeSeriesImage,safeSeriesLink} from './series-metadata.js?v=20261224-tmdb1';
import {normalizeBrightness,brightnessAfterMovement,BRIGHTNESS_MIN,BRIGHTNESS_MAX,createScreenKeeper} from './player-comfort.js?v=20261222-sync2';
import {exportMaster,MASTER_NAME,verifyArt,serializeMaster,fingerprint} from './master-catalog.js';
import {createMasterCacheReader} from './master-cache.js';
import {folderRole,canPublishMaster,readMasterFolder,collectMasterViews} from './master-drive.js?v=20261224-auto1';
import {PUBLISH_SCOPE,publisherToken,publishMaster} from './master-publish.js?v=20261224-auto1';
const $=id=>document.getElementById(id);
const colors=[['#314f45','#f7e8b4'],['#9a4942','#fff0cc'],['#d9c991','#2c382d'],['#4c5575','#f5efde'],['#694467','#f5e6cf'],['#2b6c70','#e7ecd4'],['#a2673f','#fff0cf'],['#34434c','#d8dec5']];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const textOnly=(s,max=600)=>String(s||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const readLocal=(k)=>{try{return localStorage.getItem(k)||''}catch{return ''}};
const writeLocal=(k,v)=>{try{localStorage.setItem(k,v)}catch{}};
const BOOKS_KEY='alojo-mora:google-books-key:v1';
let booksKey=validBooksKey(readLocal(BOOKS_KEY)),booksClient=createBookClient(booksKey),booksConnectAbort=null,bookLookup=null;
const TMDB_TOKEN_KEY='alojo-mora:tmdb-personal-token:v1';
let tmdbCredential=validTmdbToken(readLocal(TMDB_TOKEN_KEY)),tmdbClient=tmdbCredential?createTmdbClient(tmdbCredential):null,tmdbConnectAbort=null;
const tmdbTried=new Set(),tmdbSeriesTried=new Set();
const cineData=new Map(),cineTasks=new Map(),cineFailed=new Map();
function resetCinema(){for(const c of cineTasks.values())c.abort();cineTasks.clear();cineData.clear();cineFailed.clear();}
function cineKey(kind,id,season=null){return namespace+'cinema:v1:'+kind+':'+id+(season===null?'':':season:'+season);}
function cineFor(kind,m){return m?.tmdbId?cineData.get(cineKey(kind,m.tmdbId))||masterViews.cinema.get(kind+':'+m.tmdbId)||null:null;}
function safeTmdbArt(url){return /^https:\/\/image\.tmdb\.org\/t\/p\/(?:w\d+|original)\/[A-Za-z0-9_-]+\.(?:png|jpg|jpeg|webp|svg)$/i.test(url||'')?url:'';}
async function loadCinema(kind,id,season=null,onReady=()=>{}){
 if(!namespace||!['movie','tv'].includes(kind)||!/^\d{1,9}$/.test(String(id||'')))return;
 if(season===null&&masterViews.cinema.has(kind+':'+id))return;
 if(!(kind==='movie'?mediaSections.movies:mediaSections.series).some(item=>!masterReader(item)))return;
 const key=cineKey(kind,id,season),stamp=epoch,ns=namespace;
 if(cineData.has(key)||cineTasks.has(key)||Date.now()<(cineFailed.get(key)||0)||videoItem)return;
 const ctrl=new AbortController();cineTasks.set(key,ctrl);
 const live=()=>!ctrl.signal.aborted&&epoch===stamp&&namespace===ns&&cineTasks.get(key)===ctrl;
 try{
  const cached=remembered?await cacheRead(key):null;if(!live())return;
  let d=cached;
  if(!d&&tmdbClient)d=season===null?await tmdbClient.extras(kind,id,ctrl.signal):await tmdbClient.season(id,season,ctrl.signal);
  if(!live())return;
  if(!d||String(d.id)!==String(id)||(season!==null&&d.season!==season)){cineFailed.set(key,Date.now()+60000);if(!videoItem&&!pendingVideoConnection)queueMicrotask(onReady);return;}
  cineData.set(key,d);if(!cached&&remembered)void cacheWrite(key,d);cineTasks.delete(key);
  if(!videoItem&&!pendingVideoConnection)onReady();
 }catch{if(live()){cineFailed.set(key,Date.now()+60000);if(!videoItem&&!pendingVideoConnection)queueMicrotask(onReady);}}
 finally{if(cineTasks.get(key)===ctrl)cineTasks.delete(key);}
}
function featureTitle(title,extra){
 const logo=safeTmdbArt(extra?.logo);
 return '<h2 class="cine-title"><span>'+esc(title)+'</span>'+(logo?'<img class="cine-logo" src="'+esc(logo)+'" alt="" decoding="async" referrerpolicy="no-referrer">':'')+'</h2>';
}
function wireCinemaArt(parent){
 const logo=parent.querySelector?.('.cine-logo');if(!logo)parent.querySelector?.('.cine-title')?.classList.remove('has-logo');if(logo){const ready=()=>logo.parentElement?.classList.add('has-logo'),fallback=()=>{logo.parentElement?.classList.remove('has-logo');logo.remove();};logo.onload=ready;logo.onerror=fallback;if(logo.complete){if(logo.naturalWidth<2)fallback();else ready();}}
 for(const img of parent.querySelectorAll('.cine-content img'))img.onerror=()=>img.remove();
}
function trailerLink(extra){
 const t=extra?.trailer;return t&&/^[A-Za-z0-9_-]{11}$/.test(t.key)?'<button type="button" class="feature-trailer" data-trailer="'+esc(t.key)+'">'+playGlyph()+'Ver tráiler'+(t.language==='es'?'':' <small>('+esc(t.language==='en'?'inglés':'otro idioma')+')</small>')+'</button>':'';
}
function closeTrailer(){
 const dialog=$('trailerDialog');if(dialog.open)dialog.close();$('trailerFrame').replaceChildren();
}
function openTrailer(key,record=true){
 if(!/^[A-Za-z0-9_-]{11}$/.test(key||'')||videoOpen()||!canBrowse())return;
 if($('trailerDialog').open)closeTrailer();
 if(record)rememberNavigation();
 // No connection to YouTube until the user clicks. Only the public video ID is sent.
 const url='https://www.youtube-nocookie.com/embed/'+key+'?autoplay=1&playsinline=1&rel=0';
 $('trailerFrame').innerHTML='<iframe title="Tráiler de YouTube" src="'+esc(url)+'" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>';
 $('trailerDialog').showModal();if(record)addNavigation('trailer',key);
}
$('trailerClose').onclick=navBack;
$('trailerDialog').addEventListener('cancel',e=>{e.preventDefault();navBack()});
$('trailerDialog').addEventListener('close',()=>{if(!$('trailerDialog').open)$('trailerFrame').replaceChildren()});
function cinemaSupplement(extra,kind,identity,poster,collectionId=''){
 if(!extra)return '';
 const posters=[...new Set([poster,...(extra.posters||[])].map(safeTmdbArt).filter(Boolean))].slice(0,8);
 const gallery=posters.length>1?'<section class="cine-section"><h3>Elegir portada</h3><div class="cine-rail cine-posters">'+posters.map((url,i)=>'<button type="button" class="cine-poster'+(url===poster?' chosen':'')+'" data-cine-poster="'+esc(url)+'" aria-label="Portada '+(i+1)+'" aria-pressed="'+(url===poster)+'"><img src="'+esc(url)+'" alt="" loading="lazy" referrerpolicy="no-referrer">'+(url===poster?'<span>✓</span>':'')+'</button>').join('')+'</div></section>':'';
 const cast=(extra.cast||[]).length?'<section class="cine-section"><h3>Reparto</h3><div class="cine-rail cine-cast">'+extra.cast.map(c=>'<div class="cine-person"><div class="cine-face">'+(safeTmdbArt(c.photo)?'<img src="'+esc(c.photo)+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'')+'</div><strong>'+esc(c.name)+'</strong><small>'+esc(c.role)+'</small></div>').join('')+'</div></section>':'';
 const localMovies=mediaSections.movies.filter(x=>String(movieMetaFor(x)?.tmdbId||'')!==String(identity)&&((collectionId&&movieMetaFor(x)?.collectionId===collectionId)||(extra.related||[]).some(r=>r.id===String(movieMetaFor(x)?.tmdbId||''))));
 const localShows=kind==='tv'?groupEpisodes(mediaSections.series).filter(g=>String(seriesMetaFor(g.group)?.tmdbId||'')!==String(identity)&&(extra.related||[]).some(r=>r.id===String(seriesMetaFor(g.group)?.tmdbId||''))):[];
 const local=kind==='movie'?localMovies.map(x=>({id:x.id,title:movieTitle(x),poster:movieMetaFor(x)?.poster,attribute:'data-open'})):localShows.map(g=>({id:g.group,title:seriesTitle(g),poster:seriesMetaFor(g.group)?.poster,attribute:'data-series'}));
 const owned=local.length?'<section class="cine-section"><h3>Relacionadas en tu biblioteca</h3><div class="cine-rail">'+local.slice(0,12).map(r=>'<button type="button" class="cine-related" '+r.attribute+'="'+esc(r.id)+'">'+(safeMovieImage(r.poster)?'<img src="'+esc(r.poster)+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'')+'<strong>'+esc(r.title)+'</strong></button>').join('')+'</div></section>':'';
 return '<div class="cine-content">'+gallery+cast+owned+'</div>';
}
function pickCinePoster(kind,owner,url){
 if(kind==='movie'?masterReader(owner):readerSeries(owner.group))return toast('La ficha la gestiona el propietario.');
 url=safeTmdbArt(url);const m=kind==='movie'?movieMetaFor(owner):seriesMetaFor(owner.group),extra=cineFor(kind,m);if(!url||!m||!extra||![m.poster,...(extra.posters||[])].includes(url))return;
 const updated={...m,poster:url,posterAlternates:[...new Set([m.poster,...(m.posterAlternates||[]),...(extra.posters||[])])].filter(u=>u!==url).slice(0,8),posterChosen:true};
 if(kind==='movie'){const key=movieMetaKey(owner);updated.manual=true;movieMetas.set(key,updated);movieMetaQueue.delete(key);movieSpanishQueue.delete(key);if(remembered)void cacheWrite(key,updated);paintMovieMetadata(owner);showMediaDetail(owner,false);}
 else{const key=seriesMetaKey(owner.group);updated.posterLarge=url;seriesMetas.set(key,updated);if(remembered)void cacheWrite(key,updated);renderSeries();}
}
function officialEpisode(item){
 if(item.kind!=='series')return null;const e=episodeInfo(item),m=seriesMetaFor(e.group);if(!m?.tmdbId||e.episode===null)return null;
 const data=masterReader(item)?null:cineData.get(cineKey('tv',m.tmdbId,e.season));
 const published=masterEntry(item)?.episode;return data?.episodes?.find(x=>x.number===e.episode)||(published?.id===String(m.tmdbId)?published:null);
}

function tmdbStatus(message){$('tmdbStatus').textContent=message;}
function paintTmdbSettings(){
 $('tmdbToken').value='';$('tmdbRemember').checked=!!readLocal(TMDB_TOKEN_KEY);
 $('tmdbDisconnect').hidden=!tmdbClient;$('tmdbConnect').textContent=tmdbClient?'Cambiar conexión':'Conectar TMDB';
 tmdbStatus(tmdbClient?'TMDB configurado en este dispositivo.':'TMDB sin configurar. Las otras fuentes siguen disponibles.');
}
function resetTmdbJobs(){
 resetCinema();movieMetaGeneration++;seriesMetaVersion++;tmdbTried.clear();tmdbSeriesTried.clear();
 movieMetaAbort?.abort();movieSpanishAbort?.abort();seriesMetaAbort?.abort();movieLookupSession?.ctrl?.abort();movieMetaActive='';movieSpanishActive='';
 for(const [key,value] of movieMetas)if(!value)movieMetas.delete(key);
 for(const [key,value] of seriesMetas)if(!value)seriesMetas.delete(key);
}
function refreshTmdbFiches(){
 if(!canBrowse())return;
 for(const item of mediaSections.movies){const key=movieMetaKey(item);if(movieMetas.has(key)&&movieMetas.get(key))queueMovieSpanish(item,key);}
 // Previously saved series with other providers are refreshed lazily when they are visited.
 render();
}
function disconnectTmdb(){
 tmdbConnectAbort?.abort();tmdbConnectAbort=null;$('tmdbConnect').disabled=false;tmdbCredential='';tmdbClient=null;try{localStorage.removeItem(TMDB_TOKEN_KEY);}catch{}
 resetTmdbJobs();paintTmdbSettings();
}
let token='',expiry=0,epoch=0,root='',namespace='',catalog=[],byId=new Map(),meta=new Map(),state={},view='all',query='',genre='',author='',format='',sort='recommended',limit=48,lastSync=0,syncing=false,pending=new Set(),processing=false,observer,previewTask,previewVersion=0,detailId,installPrompt,retryAt=0,dbPromise;
let pendingVideoConnection=null,musicUI=null,musicArtistKey='',musicAlbumKey='';
let pdfModulePromise,videoEngine,videoItem,videoFollowing,videoVersion=0,videoSaveAt=0,videoAbort,videoScrubbing=false,videoAudio=null,videoChromeTimer,videoPlaying=false,videoLoading=false,videoReturnFocus,videoOrientationLocked=false,lastAudibleVolume=1;
const VIDEO_QUALITY_KEY='alojo-video-quality-v1',VIDEO_ASPECT_KEY='alojo-video-aspect-v1',VIDEO_NEXT_KEY='alojo-video-next-v1';
let autoNext=readLocal(VIDEO_NEXT_KEY)!=='off';
const VIDEO_ENGINE_KEY='alojo-video-engine-v1';let videoEnginePreference=readLocal(VIDEO_ENGINE_KEY)==='compatible'?'compatible':'auto';
const VIDEO_BRIGHTNESS_KEY='alojo-video-brightness-v1',VIDEO_AUDIO_DELAY_KEY='alojo-video-audio-delay-v1';
let videoAudioDelay=normalizeAudioDelay(readLocal(VIDEO_AUDIO_DELAY_KEY));
let videoBrightness=normalizeBrightness(readLocal(VIDEO_BRIGHTNESS_KEY)),brightnessGesture=null,brightnessTimer=null,suppressStageClickUntil=0;
const screenKeeper=createScreenKeeper({request:typeof navigator.wakeLock?.request==='function'?()=>navigator.wakeLock.request('screen'):null,visible:()=>!document.hidden});
let videoQuality=normalizeQuality(readLocal(VIDEO_QUALITY_KEY)),videoAspect=normalizeAspect(readLocal(VIDEO_ASPECT_KEY));
let selectedSeries='',selectedSeason=null,playerSeason=null,seriesMetaVersion=0,seriesMetaRunning=false,seriesMetaAbort,seriesMetaQueue=new Map(),seriesMetas=new Map();
let movieSpanishQueue=new Map(),movieSpanishRunning=false,movieSpanishAbort=null,movieSpanishActive='';
let movieMetas=new Map(),movieMetaQueue=new Map(),movieMetaGeneration=0,movieMetaRunning=false,movieMetaActive='',movieMetaAbort;
let movieLookupSession=null;
let episodePreviewObserver,episodePreviewAbort,episodePreviewRunning=false,episodePreviewQueue=new Set(),episodePreviewMap=new Map(),episodePreviewFailed=new Set();
const SYNC_INTERVAL=5*60*1000, SNAPSHOT_KEY='alojo-remembered-catalog-v2';
let remembered=false,catalogLoaded=false,loginHint='',accountEmail='',authBusy=false,snapshotBusy=false,authVerified=false;
const removeLocal=k=>{try{localStorage.removeItem(k)}catch{}};
let homeScreen=true,globalLimit=24;
let section='books',mediaSections={books:[],movies:[],series:[],music:[]},sectionFolders={},mediaById=new Map(),mediaGroup='',mediaSort='title',mediaOnlyFavorites=false,mediaOnlyWatching=false,mediaLimit=48,permissionId='';
let masterViews=collectMasterViews([]),masterScans=[],masterGeneration=0,masterPaintTimer=0,masterExportBusy=false,masterScanFailed=false;
const masterData=new Map();
const autoConfig=new Map(),autoLast=new Map(),autoMessages=new Map();
let publishToken='',publishExpiry=0,publishAccount='',publishBusy=false,publishAuthBusy=false,publishGeneration=0,pickerLoading=null,pickerSession=null;
const publishValid=()=>connected()&&publishAccount===permissionId&&!!publishToken&&Date.now()<publishExpiry;
const autoFolder=()=>masterScans.filter(x=>canPublishMaster(x.info))[Number($('masterFolder').value)];
const autoKey=(ns,id)=>ns+'master-auto:'+id;
const publishReady=()=>!document.hidden&&!videoItem&&!pendingVideoConnection&&!musicUI?.player.snapshot().loading&&!musicUI?.player.snapshot().playing;
function resetAuto(){publishGeneration++;pickerSession?.close();publishToken='';publishExpiry=0;publishAccount='';publishBusy=false;publishAuthBusy=false;autoConfig.clear();autoLast.clear();autoMessages.clear();}
async function restoreAuto(folders,stamp,ns){
 if(!remembered)return;
 for(const ctx of folders){
  if(!canPublishMaster(ctx.info)||autoConfig.has(ctx.folderId))continue;
  const prior=await cacheRead(autoKey(ns,ctx.folderId));if(stamp!==epoch||ns!==namespace)return;
  if(prior?.enabled===true&&Array.isArray(prior.approved)&&prior.approved.length<=10000&&prior.approved.every(row=>Array.isArray(row)&&row.length===2&&validId(row[0])&&typeof row[1]==='string'&&row[1].length<=400))autoConfig.set(ctx.folderId,prior);
 }
}
async function saveAuto(ctx,config,stamp,ns){
 if(stamp!==epoch||ns!==namespace)throw Error('Sesión cambiada.');
 autoConfig.set(ctx.folderId,config);
 if(remembered)await cacheWrite(autoKey(ns,ctx.folderId),config);
}
function paintAuto(){
 const ctx=autoFolder(),enabled=!!ctx&&autoConfig.get(ctx.folderId)?.enabled===true,valid=publishValid();
 $('masterAuto').textContent=enabled?(valid?'Publicar ahora':'Renovar autorización'):'Activar publicación automática';
 $('masterAuto').disabled=!ctx||!connected()||syncing||masterExportBusy||publishBusy||publishAuthBusy||!!pickerSession;
 $('masterAutoStop').hidden=!enabled;
 $('masterAutoStop').disabled=publishAuthBusy||!!pickerSession;
 $('masterPicker').disabled=!ctx||!valid||publishBusy||publishAuthBusy||!!pickerSession;
 $('masterPickerManual').disabled=$('masterPicker').disabled;
 $('masterPicker').textContent=pickerSession?'Abriendo selector de Google…':'Autorizar carpeta en Google';
 $('masterAutoStatus').textContent=ctx?(autoMessages.get(ctx.folderId)||(enabled?(valid?'Publicación automática activa mientras la app esté conectada.':'Publicación configurada. Renueva el permiso de escritura para continuar.'):'Publicación automática desactivada. Solo se subirán fichas y portadas generadas.')):'Selecciona una sección.';
}
async function scopedWrite(method,path,params={},body,session){
 if(!publishValid()||session.stamp!==epoch||session.generation!==publishGeneration)throw Error('Renueva la autorización de publicación.');
 const url=new URL('https://www.googleapis.com/'+(path.startsWith('upload/')?'upload/drive/v3/'+path.slice(7):'drive/v3/'+path));
 for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 const headers={Authorization:'Bearer '+publishToken};if(body)headers['Content-Type']=body.type;
 const r=await fetch(url,{method,headers,...(body?{body}:{}),cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)});
 if(session.stamp!==epoch||session.generation!==publishGeneration)throw Error('Sesión cambiada.');
 if(r.status===401){publishToken='';publishExpiry=0;throw Error('Permiso de publicación vencido; renuévalo.');}
 if(r.status===403||r.status===404)throw Error('Drive aún no autorizó este recurso para escritura limitada. Usa Autorizar carpeta en Google.');
 if(!r.ok)throw Error('Google no completó la publicación ('+r.status+'). Se conserva el catálogo anterior.');
 return r.json();
}
async function authorizePublisher(){
 if(publishValid())return;
 if(!connected()||!window.google?.accounts?.oauth2)throw Error('Conecta primero con Google.');
 const stamp=epoch,account=permissionId,ns=namespace,client=configuredClient(),generation=publishGeneration;
 publishAuthBusy=true;paintAuto();
 try{
  const answer=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Google no respondió. Intenta nuevamente.')),90000);
   const finish=(fn,v)=>{clearTimeout(timer);fn(v);};
   try{google.accounts.oauth2.initTokenClient({client_id:client,scope:PUBLISH_SCOPE,include_granted_scopes:false,callback:r=>finish(resolve,r),error_callback:()=>finish(reject,Error('Se cerró la autorización de Google.'))}).requestAccessToken(loginHint?{prompt:'',login_hint:loginHint}:{prompt:'select_account'});}catch(e){finish(reject,e);}
  });
  if(stamp!==epoch||ns!==namespace||generation!==publishGeneration)throw Error('Sesión cambiada.');
  if(!publisherToken(answer)||!google.accounts.oauth2.hasGrantedAllScopes(answer,PUBLISH_SCOPE))throw Error('Google no autorizó la escritura limitada.');
  const expires=Date.now()+Math.max(0,(Number(answer.expires_in)||3600)-30)*1000;
  const r=await fetch('https://www.googleapis.com/drive/v3/about?fields=user(permissionId)',{headers:{Authorization:'Bearer '+answer.access_token},cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
  if(!r.ok||(await r.json()).user?.permissionId!==account||stamp!==epoch||ns!==namespace||generation!==publishGeneration)throw Error('La cuenta de publicación no coincide con la biblioteca conectada.');
  publishToken=answer.access_token;publishExpiry=expires;publishAccount=account;
 }finally{if(stamp===epoch&&generation===publishGeneration){publishAuthBusy=false;paintAuto();}}
}

const masterReader=item=>!!item&&masterViews.readers.has(item.id);
const masterEntry=item=>{
 const entry=item&&masterViews.records.get(item.id)?.entry,fp=fingerprint(item);
 if(!entry||!fp||entry.fileId!==fp.fileId||entry.modifiedTime!==fp.modifiedTime||entry.size!==fp.size)return null;
 if(entry.member){const e=episodeInfo(item);if(e.group!==entry.member.group||e.season!==entry.member.season||e.episode!==entry.member.number)return null;}
 return entry;
};
const masterMeta=item=>masterEntry(item)?masterData.get(item.id):undefined;
const readerSeries=group=>masterViews.readerGroups.has(group);
const readerOnly=()=>masterScans.length>0&&masterScans.every(x=>folderRole(x.info)==='reader');
function clearMaster(){
 masterGeneration++;clearTimeout(masterPaintTimer);masterPaintTimer=0;for(const d of masterData.values())if(d.objectUrl)URL.revokeObjectURL(d.objectUrl);
 masterData.clear();masterViews=collectMasterViews([]);masterScans=[];masterScanFailed=false;masterExportBusy=false;resetAuto();
}
async function loadMasterViews(collection,stamp){
 const request=(path,params,raw)=>{if(stamp!==epoch||!connected())throw Error('Sesión cambiada');return driveFetch(path,params,raw,AbortSignal.timeout(12000));};
 const folders=[];
 for(const ctx of collection.folderScans||[]){
  if(stamp!==epoch)return;
  let result=null;try{result=await readMasterFolder(ctx,request);}catch{/* Optional invalid/missing master does not break the library. */}
  folders.push({ctx,result});
 }
 if(stamp!==epoch||!connected())return;
 clearTimeout(masterPaintTimer);masterPaintTimer=0;
 const oldMusic=serializeMaster([...masterViews.records.values()].filter(r=>r.section==='music').map(r=>r.entry));
 const next=collectMasterViews(folders),generation=++masterGeneration;
 for(const [id,d] of masterData){
  const prev=masterViews.records.get(id),newRow=next.records.get(id);
  if(!newRow||prev?.folderId!==newRow.folderId||serializeMaster(prev.entry)!==serializeMaster(newRow.entry)){if(d.objectUrl)URL.revokeObjectURL(d.objectUrl);masterData.delete(id);}
 }
 masterViews=next;masterScans=folders.map(f=>f.ctx);await restoreAuto(masterScans,stamp,namespace);if(stamp!==epoch)return;
 const newMusic=serializeMaster([...next.records.values()].filter(r=>r.section==='music').map(r=>r.entry));
 if(oldMusic!==newMusic)musicUI?.reset({stop:false});
 for(const [id,r] of next.records)if(!masterData.has(id))masterData.set(id,{...r.entry.metadata,...(r.entry.reviewStatus==='unmatched'?{reviewVersion:2}:{})});
 const jobs=[...next.records].filter(([id,r])=>r.entry.art&&!masterData.get(id)?.masterArt);
 const artPromises=new Map(),ns=namespace,live=()=>stamp===epoch&&generation===masterGeneration&&connected()&&namespace===ns;
 const load=async()=>{while(jobs.length&&live()){
  const [id,r]=jobs.shift(),ref=r.entry.art,key=ns+'master-art:'+r.folderId+':'+ref.sha256;
  try{
   if(!artPromises.has(key))artPromises.set(key,(async()=>{
    let blob=remembered?await cacheRead(key):null;
    if(!live())return null;
    if(!await verifyArt(ref,blob))blob=await r.readArt(ref);
    if(!live()||!blob)return null;
    if(remembered)void cacheWrite(key,blob);
    return blob;
   })());
   const blob=await artPromises.get(key);
   if(!live())return;
   if(!blob)continue;
   const d=masterData.get(id);if(!d||!live())return;
   d.masterArt=blob;
   if(byId.has(id)){d.coverBlob=blob;d.objectUrl=URL.createObjectURL(blob);}
   if(mediaById.get(id)?.kind==='music'){d.picture=blob;musicUI?.installShared(mediaById.get(id),d);}
   if(byId.has(id)&&!masterPaintTimer)masterPaintTimer=setTimeout(()=>{
    masterPaintTimer=0;if(!live()||videoItem||pendingVideoConnection||!canBrowse())return;
    if(homeScreen||section==='books'||query.trim())render();
    if(detailId&&$('detail').open&&byId.has(detailId))showDetail(detailId,false);
   },180);
  }catch{/* A missing/bad image leaves its text or external cover intact. */}
 }};
 // Metadata is available before downloading any local cover assets.
 void Promise.all(Array.from({length:Math.min(3,jobs.length)},load));
}
function paintMasterSettings(){
 const owned=masterScans.filter(x=>canPublishMaster(x.info)),eligible=connected()&&owned.length>0;
 $('tmdbSettings').hidden=readerOnly();$('booksSettings').hidden=readerOnly();
 $('masterSettings').hidden=!eligible;
 $('masterAccess').hidden=eligible;
 $('masterVerify').disabled=authBusy||syncing||masterExportBusy;
 const status=$('masterAccessStatus');
 if(!connected())status.textContent='Catálogo guardado. Verifica tu acceso con Google para habilitar la exportación.';
 else if(syncing)status.textContent='Verificando las carpetas de Drive. Espera a que termine la actualización.';
 else if(masterScanFailed)status.textContent='No se pudo completar la verificación de carpetas. Intenta verificar el acceso nuevamente.';
 else if(!masterScans.length)status.textContent='Drive aún no ha confirmado los permisos de las carpetas. Verifica tu acceso.';
 else if(readerOnly())status.textContent='Google ha confirmado que tienes acceso como lector. La exportación no está disponible para lectores.';
 else {
  const detail=masterScans.map(x=>{
   const c=x.info?.capabilities,role=folderRole(x.info);
   const label=role==='reader'?'lector':c?.canEdit===true?'edición sin propiedad verificada':x.info?.driveId?'unidad compartida sin permisos de publicación':'propiedad no confirmada';
   return SECTIONS[x.section]+': '+label;
  }).join(' · ');
  status.textContent='Drive no confirmó permisos para publicar el catálogo. '+detail+'. Solo el dueño o quien pueda añadir archivos en una unidad compartida puede exportar.';
 }
 if(masterExportBusy||publishBusy){paintAuto();return;}
 const current=$('masterFolder').value;
 $('masterFolder').innerHTML=owned.map((x,i)=>'<option value="'+i+'">'+esc(SECTIONS[x.section])+(owned.filter(y=>y.section===x.section).length>1?' · carpeta '+(owned.filter(y=>y.section===x.section).indexOf(x)+1):'')+'</option>').join('');
 if(current!==''&&owned[Number(current)])$('masterFolder').value=current;
 $('masterExport').disabled=!eligible||syncing||publishBusy;paintAuto();
}
$('masterVerify').onclick=()=>{if(authBusy||syncing)return;navBack();requestRefresh();};
async function prepareMaster(ctx,stamp,ns,{fresh=false,confirmLegacy=()=>false}={}){
  let {info,children,items}=ctx;
  if(fresh)items=await scanFolder(ctx.folderId,(p,q)=>{if(stamp!==epoch||!connected())throw Error('Sesión cambiada');return driveFetch(p,q);},()=>{},ctx.section,(base,rows)=>{info=base;children=rows;});
  else info=await driveFetch('files/'+ctx.folderId,{fields:'id,mimeType,ownedByMe,driveId,capabilities(canEdit,canAddChildren)',supportsAllDrives:'true'},false,AbortSignal.timeout(12000));
  if(!canPublishMaster(info)||stamp!==epoch||ns!==namespace)throw Error('Drive no confirmó el permiso de publicación de esta carpeta.');
  const previous=await readMasterFolder({...ctx,info,children,items},(p,q,raw)=>{
   if(stamp!==epoch||!connected())throw Error('Sesión cambiada');return driveFetch(p,q,raw,AbortSignal.timeout(12000));
  });
  if(children?.some(f=>f.name===MASTER_NAME)&&!previous)throw Error('El catálogo existente no es válido o está duplicado; revisa Drive antes de exportar.');
  const source=async key=>{
   if(movieMetas.get(key))return movieMetas.get(key);
   if(seriesMetas.get(key))return seriesMetas.get(key);
   if(cineData.has(key))return cineData.get(key);
   return cacheRead(key);
  };
  const cached=createMasterCacheReader({section:ctx.section,namespace:ns,cacheRead:source,confirmLegacy});
  const result=await exportMaster({section:ctx.section,folderId:ctx.folderId,items,read:async item=>{
   if(stamp!==epoch||!connected())throw Error('Sesión cambiada');
   let local;
   if(ctx.section==='books'&&byId.get(item.id)?.modifiedTime===item.modifiedTime&&meta.has(item.id)){
    const m=meta.get(item.id);local={metadata:m,art:m.coverBlob,reviewStatus:m.reviewVersion===2&&!m.reviewRetryAt&&!m.id&&!m.description&&!m.manual?'unmatched':'ready'};
   }else local=await cached(item);
   const prev=previous?.rows.get(item.id);
   if(!prev)return local;
   // Never silently discard a still-valid published fiche or its existing art.
   // An explicitly selected local manual fiche takes precedence over the previous one.
   const preferPrevious=!local||prev.metadata.manual&&!local.metadata.manual||local.reviewStatus==='unmatched'&&prev.reviewStatus==='ready';
   let art=preferPrevious?null:local.art;
   if(!art&&prev.art){
    const known=masterViews.records.get(item.id),existing=masterData.get(item.id);
    if(known?.folderId===ctx.folderId&&await verifyArt(prev.art,existing?.masterArt))art=existing.masterArt;
    else art=await previous.readArt(prev.art);
    if(!art)throw Error('Falta una portada del catálogo anterior. No se exportó para evitar perderla.');
   }
   if(preferPrevious)return {metadata:prev.metadata,art,reviewStatus:prev.reviewStatus,cinema:prev.cinema,episode:prev.episode};
   const meaningful=Object.fromEntries(Object.entries(local.metadata).filter(([,v])=>v!==undefined&&v!==null&&v!==''&&(!Array.isArray(v)||v.length)));
   return {...local,metadata:{...prev.metadata,...meaningful},art,cinema:local.cinema||prev.cinema,episode:local.episode||prev.episode};
  }});
  if(stamp!==epoch||!connected())throw Error('Sesión cambiada');
  if(!result.manifest.entries.length)throw Error('Aún no hay fichas guardadas para publicar.');
  const exported=new Map(result.manifest.entries.map(e=>[e.fileId,e]));
  for(const [id,row] of previous?.rows||[])if(!exported.has(id)||row.art&&!exported.get(id).art)throw Error('La exportación descartaría fichas o portadas existentes. Revisa el catálogo antes de continuar.');
  return {ctx:{...ctx,info,children,items},result,previousRaw:previous?.raw??null};
}
async function downloadMaster(){
 const stamp=epoch,ns=namespace;
 const ctx=masterScans.filter(x=>canPublishMaster(x.info))[Number($('masterFolder').value)];
 if(masterExportBusy||publishBusy||syncing||!ctx||!connected()||!window.JSZip)return toast('Verifica tu permiso de publicación en Drive antes de exportar.');
 const cinema=ctx.section==='movies'||ctx.section==='series';
 if(cinema&&!confirm('Confirma que las fichas existentes de esta sección corresponden a los archivos actuales. Las fichas antiguas no registran la versión del archivo. ¿Continuar?'))return;
 const button=$('masterExport');masterExportBusy=true;button.disabled=true;$('masterStatus').textContent='Preparando fichas guardadas…';
 try{
  const {result}=await prepareMaster(ctx,stamp,ns,{fresh:true,confirmLegacy:()=>cinema});
  const zip=new window.JSZip();zip.file(MASTER_NAME,result.json);for(const [path,blob] of result.assets)zip.file(path,blob);
  const out=await zip.generateAsync({type:'blob'});if(stamp!==epoch||!connected())throw Error('Sesión cambiada');
  const url=URL.createObjectURL(out),link=document.createElement('a');link.href=url;link.download='alojo-catalogo-'+ctx.section+'.zip';link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
  $('masterStatus').textContent=result.manifest.entries.length+' fichas exportadas. Extrae el ZIP y sube el JSON y alojo-portadas dentro de esta sección de Drive. No compartas Media si deseas permisos separados.';
 }catch(e){if(stamp===epoch)$('masterStatus').textContent=e.message||'No se pudo exportar el catálogo.';}finally{if(stamp===epoch){masterExportBusy=false;paintMasterSettings();}}
}
$('masterExport').onclick=downloadMaster;
// The user can enable each section separately. Stored settings contain only
// approved Drive revisions, not access tokens, and are isolated by account.
function legacyApproval(ctx,prior,reset=false){
 const approved=new Map(reset?[]:prior?.approved||[]),added=[];
 for(const item of ctx.items){const fp=fingerprint(item);if(!fp)continue;
  if(!approved.has(item.id)){approved.set(item.id,serializeMaster(fp));added.push(item);}
 }
 if(approved.size>10000)throw Error('Demasiadas revisiones guardadas; revisa la sección.');
 return {approved,added};
}
async function runAutoPublisher(forceCtx=null){
 if(publishBusy||publishAuthBusy||pickerSession||masterExportBusy||syncing||!publishValid()||!publishReady())return;
 const now=Date.now(),list=forceCtx?[forceCtx]:masterScans.filter(x=>canPublishMaster(x.info)&&autoConfig.get(x.folderId)?.enabled&&now-(autoLast.get(x.folderId)||0)>=SYNC_INTERVAL);
 if(!list.length)return;
 const stamp=epoch,ns=namespace,generation=publishGeneration,scanGeneration=masterGeneration;
 publishBusy=true;$('masterExport').disabled=true;paintAuto();
 const active=()=>stamp===epoch&&ns===namespace&&generation===publishGeneration&&scanGeneration===masterGeneration&&publishValid()&&publishReady();
 try{
  for(const ctx of list){
   const cfg=autoConfig.get(ctx.folderId);if(!cfg?.enabled||!active())continue;
   autoLast.set(ctx.folderId,Date.now());autoMessages.set(ctx.folderId,'Preparando catálogo para Drive…');paintAuto();
   try{
    const {approved,added}=legacyApproval(ctx,cfg);
    const pendingIds=[...new Set([...(Array.isArray(cfg.pending)?cfg.pending:[]),...added.map(item=>item.id)])].filter(id=>ctx.items.some(item=>item.id===id)),batch=pendingIds.slice(0,10);
    await saveAuto(ctx,{enabled:true,approved:[...approved],pending:pendingIds.slice(10)},stamp,ns);
    if(!active())throw Error('Publicación pausada.');
    // New files only: use the existing enrichment queues, without reworking books.
    const newItems=ctx.items.filter(item=>batch.includes(item.id));
    if(ctx.section==='movies')for(const item of newItems)queueMovieMeta(item);
    if(ctx.section==='series')for(const group of groupEpisodes(newItems))queueSeriesMeta(group);
    const prepared=await prepareMaster(ctx,stamp,ns,{fresh:!!forceCtx,confirmLegacy:(item,fp)=>approved.get(item.id)===serializeMaster(fp)});
    if(!active()||!autoConfig.get(ctx.folderId)?.enabled)throw Error('Publicación pausada.');
    const result=await publishMaster({...prepared,live:()=>active()&&autoConfig.get(ctx.folderId)?.enabled===true,
     read:(p,q,raw)=>driveFetch(p,q,raw,AbortSignal.timeout(12000)),write:(m,p,q,b)=>scopedWrite(m,p,q,b,{stamp,generation})});
    autoMessages.set(ctx.folderId,result.changed||result.uploaded?'Catálogo publicado · '+prepared.result.manifest.entries.length+' fichas · '+result.uploaded+' portadas nuevas.':'Catálogo al día; no se volvió a subir.');
   }catch(e){if(stamp===epoch&&generation===publishGeneration&&autoConfig.get(ctx.folderId)?.enabled)autoMessages.set(ctx.folderId,e.message||'No se pudo publicar.');}
   if(active())paintAuto();
  }
 }finally{if(stamp===epoch&&generation===publishGeneration){publishBusy=false;paintMasterSettings();}}
}
$('masterFolder').onchange=paintAuto;
$('masterAuto').onclick=async()=>{
 const ctx=autoFolder();if(!ctx||!connected()||syncing||publishBusy||publishAuthBusy||pickerSession)return;
 const stamp=epoch,ns=namespace;
 try{
  let config=autoConfig.get(ctx.folderId);
  if(!config?.enabled){
   if(!confirm('Autorizar la publicación automática de '+SECTIONS[ctx.section]+' en Drive. Solo se generan fichas y portadas. Confirma también que las fichas guardadas corresponden a los archivos actuales. ¿Continuar?'))return;
   const {approved}=legacyApproval(ctx,null,true);
   config={enabled:true,approved:[...approved]};
   await authorizePublisher();if(stamp!==epoch||ns!==namespace)return;
   await saveAuto(ctx,config,stamp,ns);
  }else await authorizePublisher();
  if(stamp!==epoch||ns!==namespace)return;
  await runAutoPublisher(ctx);
 }catch(e){if(stamp===epoch){autoMessages.set(ctx.folderId,e.message);paintAuto();}}
};
$('masterAutoStop').onclick=async()=>{
 const ctx=autoFolder();if(!ctx)return;
 // Stop immediately; in-flight requests can finish but no later write starts.
 const prior=autoConfig.get(ctx.folderId);if(!prior)return;
 await saveAuto(ctx,{...prior,enabled:false},epoch,namespace);
 autoMessages.set(ctx.folderId,'Publicación automática pausada.');paintAuto();
};
function loadPicker(){
 if(window.google?.picker?.PickerBuilder)return Promise.resolve();
 if(pickerLoading)return pickerLoading;
 pickerLoading=new Promise((resolve,reject)=>{
  let script,settled=false;
  const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);if(error){script?.remove();reject(error);}else resolve();};
  const timer=setTimeout(()=>finish(Error('Google Picker no respondió. Comprueba tu conexión y vuelve a intentarlo.')),15000);
  const load=()=>{if(settled)return;try{window.gapi.load('picker',{callback:()=>finish(window.google?.picker?.PickerBuilder?null:Error('El selector de Google no terminó de cargar.')),onerror:()=>finish(Error('Google Picker no se pudo cargar.')),timeout:10000,ontimeout:()=>finish(Error('Google Picker no respondió.'))});}catch{finish(Error('No se pudo iniciar el selector de Google.'));}};
  if(window.gapi)load();else{script=document.createElement('script');script.src='https://apis.google.com/js/api.js';script.async=true;script.onload=load;script.onerror=()=>finish(Error('No se pudo cargar el selector de Google. Comprueba la conexión e inténtalo de nuevo.'));document.head.appendChild(script);}
 }).finally(()=>{pickerLoading=null;});return pickerLoading;
}
async function openMasterPicker(manual=false){
 const ctx=autoFolder();if(!ctx||!publishValid()||pickerSession||publishBusy||publishAuthBusy)return;
 const key=$('masterPickerKey').value.trim(),project=$('masterPickerProject').value.trim();
 if(!/^AIza[\w-]{30,}$/.test(key)||!/^\d{6,}$/.test(project)){autoMessages.set(ctx.folderId,'Configura la clave de Google Picker y el número del proyecto actual.');paintAuto();return;}
 const stamp=epoch,generation=publishGeneration,label=SECTIONS[ctx.section],returnKey=navCurrent?.parent;
 let picker,timer,finished=false,closedManage=false;
 const session={close(){finished=true;clearTimeout(timer);if(pickerSession===session)pickerSession=null;try{picker?.setVisible(false);}catch{}}};
 pickerSession=session;
 const current=()=>pickerSession===session&&stamp===epoch&&generation===publishGeneration&&publishValid();
 const message=text=>{autoMessages.set(ctx.folderId,text);paintAuto();toast(text);};
 const conclude=text=>{
  if(pickerSession!==session)return;
  session.close();
  if(stamp!==epoch||generation!==publishGeneration)return;
  message(text);
  // Picker is an iframe outside the native modal's top layer. Restore settings
  // only if the user is still on the screen we left, never over another screen.
  if(closedManage&&!document.hidden&&!$('manage').open&&!navPending&&navCurrent?.key===returnKey)manage();
 };
 message('Cargando el selector de Google…');
 try{
  try{await loadPicker();}catch(e){conclude(e.message||'No se pudo cargar el selector de Google.');return;}if(!current()){conclude('La autorización de escritura venció. Renuévala y vuelve a intentarlo.');return;}
  const p=google.picker,folderMime='application/vnd.google-apps.folder';
  const view=()=>new p.DocsView(p.ViewId.FOLDERS).setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes(folderMime).setMode(p.DocsViewMode.LIST);
  const first=view(),targeted=!manual&&typeof first.setFileIds==='function';
  // The exact section is already known from the authorized read-only scan.
  // Picker still requires the user's consent; no scope or access check is bypassed.
  if(targeted)first.setFileIds(ctx.folderId);
  else if(typeof first.setQuery==='function')first.setQuery(ctx.info?.name||label);
  const builder=new p.PickerBuilder().addView(first).setOAuthToken(publishToken).setDeveloperKey(key).setAppId(project).setOrigin(location.origin).setLocale('es').setTitle('Autoriza la carpeta de '+label).setCallback(async data=>{
   if(finished||pickerSession!==session)return;
   if(!current()){conclude('La autorización de escritura venció. Renuévala y vuelve a intentarlo.');return;}
   if(data.action===p.Action.CANCEL){conclude('Selección cancelada. No se autorizó ninguna carpeta.');return;}
   if(data.action===p.Action.ERROR){conclude('Google Picker informó un error. Comprueba la clave restringida y el proyecto de Google Cloud.');return;}
   if(data.action!==p.Action.PICKED)return;
   finished=true;clearTimeout(timer);
   if(data.docs?.length!==1||data.docs[0].id!==ctx.folderId){conclude('Selecciona exactamente la carpeta de '+label+'.');return;}
   message('Comprobando el permiso de escritura de '+label+'…');
   try{
    const info=await scopedWrite('GET','files/'+ctx.folderId,{supportsAllDrives:'true',fields:'id,mimeType,capabilities(canAddChildren)'},undefined,{stamp,generation});
    if(!current()){conclude('La autorización de escritura venció. Renuévala y vuelve a intentarlo.');return;}
    if(info?.id!==ctx.folderId||info.mimeType!=='application/vnd.google-apps.folder'||info.capabilities?.canAddChildren!==true)throw Error('Drive no confirmó el permiso para añadir archivos.');
    const liveCtx=masterScans.find(x=>x.folderId===ctx.folderId&&canPublishMaster(x.info));
    if(!liveCtx)throw Error('Actualiza el catálogo para verificar la carpeta nuevamente.');
    const enabled=autoConfig.get(ctx.folderId)?.enabled===true;
    autoLast.delete(ctx.folderId);
    conclude(enabled?'Carpeta autorizada. Publicación pendiente…':'Carpeta autorizada. Activa la publicación automática para continuar.');
    if(enabled)await runAutoPublisher(liveCtx);
   }catch(e){conclude('Google seleccionó la carpeta, pero Drive no confirmó la escritura. '+(e.message||'Inténtalo nuevamente.'));}
  });
  // Selection controls (rather than tapping into folders) are useful on touch screens.
  // The callback independently rejects zero, multiple or wrong folder IDs.
  builder.enableFeature(p.Feature.MULTISELECT_ENABLED).setMaxItems(1).setSelectableMimeTypes(folderMime);
  if(!targeted){const shared=view();if(typeof shared.setEnableDrives==='function')builder.addView(shared.setEnableDrives(true));}
  picker=builder.build();
  // Close synchronously before displaying Picker (history.back is asynchronous).
  if($('manage').open){$('manage').close();closedManage=true;navBack();}
  message(targeted?'Confirma la carpeta de '+label+' en Google Drive.':'Selecciona la carpeta de '+label+' en Google Drive.');
  timer=setTimeout(()=>conclude('El selector de Google no completó la selección. Vuelve a intentarlo.'),180000);
  picker.setVisible(true);
 }catch{conclude('No se pudo abrir Google Picker. Comprueba la conexión y vuelve a intentarlo.');}
}
$('masterPicker').onclick=()=>openMasterPicker();
$('masterPickerManual').onclick=()=>openMasterPicker(true);
function toast(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').hidden=true,3500)}
function status(s){$('loginStatus').textContent=s}
function driveLink(b){return 'https://drive.google.com/file/d/'+encodeURIComponent(b.id)+'/view'}
function tokenValid(){return !!token&&Date.now()<expiry}
function connected(){return authVerified&&tokenValid()}
function canBrowse(){return connected()||(remembered&&catalogLoaded)}
function lastSyncLabel(){return lastSync?new Date(lastSync).toLocaleString('es-MX',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'pendiente'}
function syncLabel(){return connected()?(syncing?'Actualizando en segundo plano…':'Drive: '+lastSyncLabel()):'Copia guardada · '+lastSyncLabel()}
function updateConnection(){const offline=!connected();$('reconnectBanner').hidden=!offline||!catalogLoaded;$('syncText').textContent=syncLabel();$('mediaSync').textContent=syncLabel();$('addBtn').disabled=authBusy||syncing;$('addBtn').title=offline?'Conectar con Google para actualizar':'Actualizar desde Drive';$('manageRemember').checked=remembered;$('loginBtn').disabled=authBusy||snapshotBusy;$('reconnectBtn').disabled=authBusy||snapshotBusy;$('connectionText').textContent=offline?'Catálogo guardado':'Conectado a Google Drive';$('connectionDot').classList.toggle('inactive',offline);if($('manage').open)paintMasterSettings()}
function loginMessage(s){$('appShell').hidden=true;$('login').hidden=false;status(s)}
function getDB(){if(!dbPromise)dbPromise=new Promise((res,rej)=>{const q=indexedDB.open('alojo-mora-browser-v1',1);q.onupgradeneeded=()=>q.result.createObjectStore('records');q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)});return dbPromise}
async function cacheRead(k){try{const db=await getDB();return await new Promise((res,rej)=>{const r=db.transaction('records').objectStore('records').get(k);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}catch{return undefined}}
async function cacheWrite(k,v){try{const db=await getDB();return await new Promise((res,rej)=>{const tx=db.transaction('records','readwrite');tx.objectStore('records').put(v,k);tx.oncomplete=()=>res(true);tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error)})}catch{return false}}
async function cacheClear(prefix){try{const db=await getDB();await new Promise((res,rej)=>{const tx=db.transaction('records','readwrite');const r=tx.objectStore('records').openCursor();r.onsuccess=()=>{let c=r.result;if(c){if(String(c.key).startsWith(prefix))c.delete();c.continue()}};tx.oncomplete=res;tx.onerror=()=>rej(tx.error)})}catch{}}
function key(b){return namespace+'book:'+b.id+':'+b.modifiedTime}
function revokeCovers(){for(const m of meta.values())if(m.objectUrl)URL.revokeObjectURL(m.objectUrl);meta.clear()}
function cancelPreview(){previewVersion++;if(previewTask){previewTask.destroy().catch(()=>{});previewTask=null}$('previewPages').replaceChildren()}
function resetCatalog(){clearMaster();closeTrailer();resetCinema();resetBookLookup();musicUI?.reset();musicArtistKey=musicAlbumKey='';stopResumeArt(true);homeScreen=true;query='';globalLimit=24;$('search').value='';$('clearSearch').hidden=true;$('searchResults').replaceChildren();$('resumeList').replaceChildren();closeVideo();clearEpisodePreviews();clearSeriesMeta();clearMovieMeta();selectedSeries='';selectedSeason=null;catalogLoaded=false;root='';namespace='';permissionId='';loginHint='';accountEmail='';lastSync=0;catalog=[];byId.clear();mediaById.clear();mediaSections={books:[],movies:[],series:[],music:[]};sectionFolders={};section='books';mediaGroup='';mediaOnlyFavorites=mediaOnlyWatching=false;$('mediaGrid').replaceChildren();pending.clear();revokeCovers();state={};if(observer)observer.disconnect();cancelPreview();for(const dlg of document.querySelectorAll('dialog[open]'))dlg.close();$('grid').replaceChildren();$('heroArt').replaceChildren();$('sidebar').classList.remove('open');$('overlay').hidden=true;resetNavigation();}
function forgetRemembered(){const pointer=readLocal(SNAPSHOT_KEY);removeLocal(SNAPSHOT_KEY);if(pointer)void cacheClear(pointer+'snapshot');remembered=false;}
function disconnect(message='Sesión cerrada.',erase=false){disconnectTmdb();disconnectBooks();const oldNs=namespace;epoch++;token='';expiry=0;authVerified=false;authBusy=false;syncing=false;forgetRemembered();if(erase&&oldNs)void cacheClear(oldNs);resetCatalog();$('rememberDevice').checked=true;loginMessage(message);updateConnection();}
function expireConnection(message='Permiso de Drive vencido. Tu catálogo sigue disponible.'){if(masterViews.readers.size){disconnect('Google necesita verificar nuevamente tu acceso.');return;}clearMaster();musicUI?.player.stop();musicUI?.stopMetadata();if($('musicDialog').open)$('musicDialog').close();stopMovieHero();const unwind=['video','video-connect','reader','music-player'].includes(navCurrent?.layer);closeVideo();stopEpisodePreviews();epoch++;token='';expiry=0;authVerified=false;authBusy=false;syncing=false;cancelPreview();if($('reader').open)$('reader').close();if(remembered&&catalogLoaded){$('login').hidden=true;$('appShell').hidden=false;render();if(message)toast(message);if(unwind)navBack();}else disconnect(message);updateConnection();}
function validSnapshot(data){return data&&validId(data.root)&&typeof data.permissionId==='string'&&data.permissionId.length>0&&data.namespace==='user:'+data.permissionId+':'+(data.folders?.books?.[0]||data.root)+':'&&Object.keys(SECTIONS).every(k=>Array.isArray(data.sections?.[k])&&Array.isArray(data.folders?.[k]));}
function matchingFolder(data,chosen){return !chosen||data.root===chosen||Object.values(data.folders).some(ids=>ids.includes(chosen));}
async function saveSnapshot(){if(!remembered||!catalogLoaded||!namespace||!permissionId||!validId(root)||!lastSync)return;const ns=namespace,stamp=epoch;const sections=Object.fromEntries(Object.entries(mediaSections).map(([k,items])=>[k,items.map(({thumbnail,...item})=>item)]));const saved=await cacheWrite(ns+'snapshot',{root,permissionId,namespace:ns,loginHint,folders:sectionFolders,sections,lastSync,requiresReauth:masterViews.readers.size>0});if(saved&&stamp===epoch&&remembered&&ns===namespace){writeLocal(SNAPSHOT_KEY,ns);return readLocal(SNAPSHOT_KEY)===ns;}else if(saved&&!remembered)void cacheClear(ns+'snapshot');else if(!saved&&stamp===epoch&&remembered)toast('No se pudo guardar la copia local. Comprueba el almacenamiento del navegador.');}
function setCatalogSections(sections,folders){mediaSections=sections;sectionFolders=folders;catalog=sections.books;byId=new Map(catalog.map(b=>[b.id,b]));mediaById=new Map(Object.entries(sections).filter(([k])=>k!=='books').flatMap(([,items])=>items.map(item=>[item.id,item])));catalogLoaded=true;}
async function hydrateBookMeta(list,stamp){await Promise.all(list.map(async b=>{if(meta.has(b.id))return;const cached=await cacheRead(key(b));if(stamp!==epoch||!byId.has(b.id))return;if(cached){meta.set(b.id,materialize(cached));applyEnriched(b,cached)}}));}
async function resumeRemembered(){const pointer=readLocal(SNAPSHOT_KEY);if(!pointer)return;snapshotBusy=true;updateConnection();status('Abriendo catálogo guardado…');const startEpoch=epoch;try{const saved=await cacheRead(pointer+'snapshot');const chosen=folderId($('folderInput').value.trim());if(startEpoch!==epoch||!validSnapshot(saved)||!matchingFolder(saved,chosen)||saved.requiresReauth)return;remembered=true;root=saved.root;permissionId=saved.permissionId;namespace=saved.namespace;loginHint=saved.loginHint||'';lastSync=Number(saved.lastSync)||0;if(saved.sections.music.some(x=>!Array.isArray(x.musicPath)))lastSync=0;setCatalogSections(saved.sections,saved.folders);state=await cacheRead(namespace+'preferences')||{};if(startEpoch!==epoch)return;section=sectionFolders.books.length?'books':Object.keys(SECTIONS).find(k=>sectionFolders[k].length)||'books';$('folderInput').value='https://drive.google.com/drive/folders/'+root;$('login').hidden=true;$('appShell').hidden=false;render();await hydrateBookMeta(catalog,startEpoch);if(startEpoch===epoch){render();updateConnection();}}finally{if(startEpoch===epoch){snapshotBusy=false;updateConnection();if(!catalogLoaded)status('')}}}
async function driveFetch(path,params={},raw=false,signal){
 if(!(path==='about'?tokenValid():connected()))throw Error('Tu permiso de Google venció. Vuelve a conectar.');
 const url=new URL('https://www.googleapis.com/drive/v3/'+path);for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 const requestEpoch=epoch;const r=await fetch(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',referrerPolicy:'no-referrer',signal});
 if(requestEpoch!==epoch)throw Error('Sesión cambiada');
 if(r.status===401){expireConnection('Google necesita renovar el permiso.');throw Error('Sesión vencida.')}
 if(!r.ok)throw Error(r.status===403||r.status===404?'Google Drive no permite acceder a esta carpeta o archivo.':'Google Drive respondió con un error ('+r.status+').');
 return raw?r:await r.json();
}
const configuredClient=()=>GOOGLE_CLIENT_ID||readLocal('alojo-oauth-client');
$('clientInput').value=configuredClient();
$('folderInput').value=readLocal('alojo-last-folder');
if(location.hash){const p=new URLSearchParams(location.hash.slice(1));const id=folderId(p.get('folder')||'');if(id){$('folderInput').value='https://drive.google.com/drive/folders/'+id;history.replaceState(null,'',location.pathname+location.search)}}
$('advancedSetup').open=!configuredClient();
function requestConnection({switchAccount=false,afterConnect=null,forceSync=false,forPlayback=false,onProgress=()=>{},onFailure=()=>{}}={}){
 const chosen=folderId($('folderInput').value.trim())||root,client=$('clientInput').value.trim()||GOOGLE_CLIENT_ID;
 const message=s=>{if(catalogLoaded)toast(s);else status(s)};
 const fail=s=>{if(onFailure(s)!==true)message(s);};
 if(authBusy||snapshotBusy){if(forPlayback)fail('Espera a que termine la conexión actual.');return;}
 if(!chosen){fail('Introduce un enlace válido a Media o Libros.');return}
 if(!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(client)){fail('Falta configurar el identificador de cliente OAuth.');$('advancedSetup').open=true;return}
 if(!window.google?.accounts?.oauth2){fail('No se cargó Google. Comprueba tu conexión y vuelve a intentarlo.');return}
 writeLocal('alojo-oauth-client',client);writeLocal('alojo-last-folder',chosen);
 const rememberThis=catalogLoaded?remembered:$('rememberDevice').checked,previousUser=permissionId,knownHint=!switchAccount&&remembered?loginHint:'';
 authBusy=true;updateConnection();onProgress('Conectando con Google…');if(!forPlayback)message('Esperando autorización de Google…');
 const authEpoch=epoch;let awaitingGoogle=true,authTimer;
 const authFailure=s=>{if(!awaitingGoogle)return;awaitingGoogle=false;clearTimeout(authTimer);if(authEpoch!==epoch)return;authBusy=false;updateConnection();fail(s);};
 authTimer=setTimeout(()=>authFailure('Google no respondió. Intenta conectar de nuevo.'),90000);
 try{const clientFlow=google.accounts.oauth2.initTokenClient({client_id:client,scope,include_granted_scopes:false,callback:async response=>{
  if(!awaitingGoogle)return;awaitingGoogle=false;clearTimeout(authTimer);
  if(authEpoch!==epoch){onFailure('La sesión cambió.');return}
  if(response.error||!response.access_token){authBusy=false;updateConnection();fail('Google no autorizó el acceso. Puedes volver a intentar.');return}
  if(!google.accounts.oauth2.hasGrantedAllScopes(response,scope)){authBusy=false;updateConnection();fail('Se necesita el permiso de solo lectura de Drive.');return}
  epoch++;const sessionEpoch=epoch;authVerified=false;token=response.access_token;expiry=Date.now()+Math.max(0,(Number(response.expires_in)||3600)-30)*1000;
  try{onProgress('Verificando tu cuenta de Google…');const a=await driveFetch('about',{fields:'user(permissionId,displayName,emailAddress)'});if(sessionEpoch!==epoch)return;if(!a.user?.permissionId)throw Error('Google no devolvió la identidad de la cuenta.');
   const same=catalogLoaded&&previousUser===a.user.permissionId&&chosen===root;
   if(!same){if(catalogLoaded){const oldNs=namespace;forgetRemembered();if(oldNs)void cacheClear(oldNs);resetCatalog();$('appShell').hidden=true;$('login').hidden=false;}root=chosen;section='books';view='all';query=genre=author=format='';$('search').value='';}
   permissionId=a.user.permissionId;accountEmail=a.user.emailAddress||'';remembered=rememberThis;loginHint=remembered?accountEmail:'';authVerified=true;if(!remembered)forgetRemembered();
   if(!same){await refreshCatalog(true);}else{try{onProgress('Verificando acceso a tu biblioteca…');await driveFetch('files/'+root,{fields:'id,mimeType'});}catch(err){if(sessionEpoch===epoch&&/no permite acceder/.test(err.message)){disconnect('Ya no tienes acceso a esta carpeta.',true);return;}throw err;}for(const b of catalog)if(needsMeta(b))pending.add(b.id);}
   if(sessionEpoch!==epoch)return;$('login').hidden=true;$('appShell').hidden=false;authBusy=false;updateConnection();
   // A remembered, re-authorized library can play immediately. Never wait for a full catalog scan.
   // The regular sync timer resumes the pending scan after the player closes.
   if(same&&forPlayback&&afterConnect?.()===true){void saveSnapshot();return;}
   render();updateConnection();toast('Conectado a Google Drive.');
   if(same){if(forceSync||Date.now()-lastSync>=SYNC_INTERVAL)await refreshCatalog(false);else{void saveSnapshot();runQueue();}}
   if(!forPlayback&&afterConnect&&connected()&&sessionEpoch===epoch)afterConnect();
  }catch(err){if(sessionEpoch===epoch){authBusy=false;if(catalogLoaded&&previousUser===permissionId&&remembered){expireConnection(err.message);}else disconnect(err.message);onFailure(err.message);} }
 },error_callback:()=>authFailure('La ventana de Google se cerró o fue bloqueada. Intenta nuevamente.')});
 clientFlow.requestAccessToken(knownHint?{prompt:'',login_hint:knownHint}:{prompt:'select_account'});
 }catch(err){authFailure('No se pudo iniciar la conexión con Google. Intenta nuevamente.');}
}
$('loginBtn').onclick=()=>requestConnection();$('reconnectBtn').onclick=()=>{if(navCurrent?.layer==='menu')navBack();else closeMenu();requestConnection()};function requestRefresh(){for(const [key,value] of movieMetas)if(!value)movieMetas.delete(key);if(!connected()){requestConnection({forceSync:true});return;}refreshCatalog(false);}
async function refreshCatalog(initial=false){
 if(syncing||!connected())return;syncing=true;masterScanFailed=false;const myEpoch=epoch;updateConnection();let previous=new Map(byId);
 try{
  const collection=await scanCollection(root,(path,p)=>{if(myEpoch!==epoch)throw Error('Sesión cambiada');return driveFetch(path,p)},(n,c)=>{if(initial)status('Leyendo '+n+' carpetas · '+c+' archivos…');else {$('syncText').textContent='Actualizando desde Drive…';$('mediaSync').textContent='Actualizando desde Drive…'}});
  const list=collection.sections.books;
  if(myEpoch!==epoch)return;
  const previousMedia=mediaById;root=collection.id;writeLocal('alojo-last-folder',root);$('folderInput').value='https://drive.google.com/drive/folders/'+root;
  if(initial){namespace='user:'+permissionId+':'+(collection.folders.books[0]||root)+':';state=await cacheRead(namespace+'preferences')||{};if(!collection.folders.books.length){section=Object.keys(SECTIONS).find(k=>collection.folders[k].length)||'books';}}
  if(myEpoch!==epoch)return;
  setCatalogSections(collection.sections,collection.folders);if(videoItem&&!mediaById.has(videoItem.id))closeVideo();const musicCurrent=musicUI?.player.snapshot().current;if(musicCurrent&&!mediaById.has(musicCurrent.id)){musicUI.player.stop();if($('musicDialog').open)$('musicDialog').close();}
  for(const [id,m] of meta)if(!byId.has(id)||byId.get(id).modifiedTime!==previous.get(id)?.modifiedTime){if(m.objectUrl)URL.revokeObjectURL(m.objectUrl);meta.delete(id)}
  await loadMasterViews(collection,myEpoch);if(myEpoch!==epoch)return;
  await hydrateBookMeta(list,myEpoch);
  if(myEpoch!==epoch)return;
  const added=list.filter(b=>!previous.has(b.id)),changed=list.filter(b=>previous.has(b.id)&&previous.get(b.id).modifiedTime!==b.modifiedTime);
  lastSync=Date.now();await saveSnapshot();if(myEpoch!==epoch)return;
  // First connection prioritizes visible books. On subsequent refreshes, every new or changed book enters the queue immediately.
  if(initial){for(const b of list)if(needsMeta(b))pending.add(b.id);}else for(const b of [...added,...changed])pending.add(b.id);
  render();
  const newMedia=[...mediaById.keys()].filter(id=>!previousMedia.has(id)).length;
  if(!initial&&(added.length||newMedia))toast((added.length+newMedia)+' archivo(s) nuevo(s) en Media.');
  runQueue();
 } catch(err){if(initial)throw err;if(myEpoch===epoch){masterScanFailed=true;$('syncText').textContent='No se pudo actualizar';$('mediaSync').textContent='No se pudo actualizar';toast(err.message);if(/no permite acceder/.test(err.message))disconnect('Ya no tienes acceso a esta carpeta.',true)}}finally{if(myEpoch===epoch){syncing=false;updateConnection()}}
}
function materialize(cached){const m={...cached};if(cached.coverBlob instanceof Blob)m.objectUrl=URL.createObjectURL(cached.coverBlob);return m}
function applyEnriched(b,m){if(m.author&&b.author==='Autor por confirmar')b.author=m.author;}
function bookTitle(b){return mFor(b).title||b.title;}
function bookAuthor(b){return mFor(b).author||b.author;}
function mFor(b){return masterReader(b)?masterMeta(b)||{}:meta.get(b.id)||masterMeta(b)||{}}
function palette(id){let n=0;for(const c of id)n=(n*31+c.charCodeAt(0))>>>0;return colors[n%colors.length]}
function cover(b,extra='',badge=false){const [bg,fg]=palette(b.id);const m=mFor(b),url=(m.manual?safeCover(m.cover):'')||m.objectUrl||safeCover(m.cover);return '<div class="cover '+extra+'" style="--cover:'+bg+';--cover-text:'+fg+'"><div class="fallback"><div class="fallback-author">'+esc(b.author)+'</div><div class="fallback-title">'+esc(bookTitle(b))+'</div><span class="fallback-lines"></span></div>'+(url?'<img loading="lazy" decoding="async" src="'+esc(url)+'" alt="Portada de '+esc(bookTitle(b))+'" referrerpolicy="no-referrer">':'')+(badge?'<span class="format-badge">'+esc(b.format)+'</span>':'')+'</div>'}
function moviePosterUrls(m){return [...new Set([m?.poster,...(Array.isArray(m?.posterAlternates)?m.posterAlternates:[])].map(safeMovieImage).filter(Boolean))];}
function bindImages(parent){parent.querySelectorAll('img').forEach(img=>{if(img.classList?.contains('cine-logo')||img.closest?.('[data-episode-thumb]'))return;let alternatives=[];try{alternatives=JSON.parse(img.dataset?.posterAlternates||'[]').map(safeMovieImage).filter(Boolean);}catch{}const fallback=()=>{while(alternatives.length){const next=alternatives.shift();if(next!==img.src){img.src=next;return;}}img.remove();};img.onerror=fallback;if(img.complete&&img.naturalWidth<2)fallback()})}
const mediaSymbol={movies:'▶',series:'▣',music:'♫'};
const mediaNoun={movies:'películas',series:'episodios',music:'pistas'};
function fileSize(size){if(!size)return 'Tamaño no disponible';const unit=size>=1024**3?'GB':size>=1024**2?'MB':'KB';return (size/({GB:1024**3,MB:1024**2,KB:1024}[unit])).toLocaleString('es-MX',{maximumFractionDigits:1})+' '+unit;}
function fileDuration(ms){if(!ms)return '';const sec=Math.floor(ms/1000);return (Math.floor(sec/3600)?Math.floor(sec/3600)+':':'')+String(Math.floor(sec/60)%60).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');}
function renderSectionTabs(){const searching=!!query.trim(),home=homeScreen&&!searching;for(const k of Object.keys(SECTIONS)){$('count-'+k).textContent=(k==='series'?groupEpisodes(mediaSections.series).length:mediaSections[k].length).toLocaleString('es-MX');const b=document.querySelector('[data-section="'+k+'"]');b.classList.toggle('active',!home&&!searching&&section===k);b.setAttribute('aria-pressed',String(!home&&!searching&&section===k));}const books=section==='books';$('bookPanel').hidden=home||searching||!books;renderSidebar();$('mediaPanel').hidden=home||searching||books;$('backBtn').hidden=home;$('homeIdentity').hidden=!home;$('homePanel').hidden=!home;$('searchPanel').hidden=!searching;$('appShell').classList.toggle('home-screen',home);$('search').placeholder='Busca libros, películas, series o música';}
function inProgress(item){const p=state[item.id];return !!p&&p.videoPosition>1&&p.videoDuration>p.videoPosition+2;}
function watched(item){const p=state[item.id];return Number(p?.videoDuration)>0&&Number(p?.videoPosition)>=p.videoDuration-1;}
function playbackProgress(item){const p=state[item.id];return inProgress(item)?Math.max(0,Math.min(100,100*p.videoPosition/p.videoDuration)):0;}
function playGlyph(){return '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>';}
function featureProgress(item){if(!inProgress(item))return '';const p=state[item.id],remaining=Math.max(1,Math.ceil((p.videoDuration-p.videoPosition)/60));return '<div class="feature-progress"><span><i style="width:'+playbackProgress(item)+'%"></i></span><small>'+remaining+' min restantes · '+Math.round(playbackProgress(item))+'% visto</small></div>';}
function featureArt(url,portrait=''){const source=portrait&&portrait!==url?'<source media="(max-width:600px)" srcset="'+esc(portrait)+'">':'';return '<div class="feature-art" aria-hidden="true">'+(url?'<picture>'+source+'<img src="'+esc(url)+'" alt="" decoding="async" referrerpolicy="no-referrer"></picture>':'')+'</div>';}
function autoNextToggle(id){return '<label class="auto-next-switch"><span><strong>Reproducir siguiente</strong><small>Continuar automáticamente al terminar.</small></span><input id="'+id+'" type="checkbox" role="switch" '+(autoNext?'checked':'')+' aria-label="Reproducir siguiente automáticamente"><span class="auto-next-track" aria-hidden="true"></span></label>';}
function setAutoNext(value){autoNext=!!value;writeLocal(VIDEO_NEXT_KEY,autoNext?'on':'off');$('videoAutoNext').checked=autoNext;const toggle=$('seriesHero').querySelector?.('#seriesAutoNext');if(toggle)toggle.checked=autoNext;}

function sidebarScope(){return homeScreen||query.trim()?'':section;}
const sidebarIcons={books:'▤',movies:'▷',series:'▣',music:'♫'};
function sidebarButton(attr,value,label,icon,active=false,count=null){return '<button type="button" class="nav-btn'+(active?' active':'')+'" '+attr+'="'+esc(value)+'"'+(active?' aria-current="true"':'')+'><span class="nav-icon" aria-hidden="true">'+icon+'</span><span class="context-label">'+esc(label)+'</span>'+(count===null?'':'<small class="nav-count">'+esc(count)+'</small>')+'</button>';}
function sidebarSubButton(attr,value,label,count,active){return '<button type="button" class="side-genre'+(active?' active':'')+'" '+attr+'="'+esc(value)+'"'+(active?' aria-current="true"':'')+'><span>'+esc(label)+'</span><small>'+count+'</small></button>';}
function renderSidebar(){
 const scope=sidebarScope(),panel=$('contextNavigation'),context=scope?SECTIONS[scope]:query.trim()?'Búsqueda general':'Inicio';$('sidebarContextTitle').textContent=context;
 $('manageBtn').textContent=scope?'Gestionar '+SECTIONS[scope].toLowerCase():'Gestionar catálogo';$('profileBtn').title=scope?'Gestionar '+SECTIONS[scope].toLowerCase():'Mi perfil';$('profileBtn').setAttribute('aria-label',$('profileBtn').title);
 $('bookNavigation').hidden=scope!=='books';panel.hidden=scope==='books';if(scope==='books'){panel.innerHTML='';return;}
 if(!scope){panel.innerHTML=Object.entries(SECTIONS).map(([key,label])=>sidebarButton('data-context-section',key,label,sidebarIcons[key])).join('');return;}
 if(scope==='music'&&musicUI){const lib=musicUI.index();panel.innerHTML=sidebarButton('data-context-filter','all','Toda la música','♫',!mediaOnlyFavorites&&mediaSort!=='recent'&&!musicArtistKey&&!musicAlbumKey,lib.tracks.size)+sidebarButton('data-context-filter','favorite','Favoritos','♡',mediaOnlyFavorites,mediaSections.music.filter(x=>state[x.id]?.favorite).length)+sidebarButton('data-context-filter','recent','Más recientes','◷',mediaSort==='recent')+(lib.artistList.length?'<div class="nav-caption categories-caption">ARTISTAS</div><div class="side-genres">'+lib.artistList.map(a=>sidebarSubButton('data-context-artist',a.key,a.name,a.albums.length,a.key===musicArtistKey)).join('')+'</div>':'');return;}
 const items=mediaSections[scope]||[],series=scope==='series',shows=series?groupEpisodes(items):[],show=shows.find(g=>g.group===selectedSeries),visibleItems=show?(show.seasons.get(selectedSeason)||[]).map(e=>e.item):items;
 const allLabel=series?(show?'Todos los episodios':'Todas las series'):scope==='movies'?'Todas las películas':'Toda la música';
 const favoriteCount=visibleItems.filter(x=>state[x.id]?.favorite).length,watchCount=visibleItems.filter(inProgress).length;
 const count=series&&!show?shows.length:visibleItems.length;const showsWith=predicate=>shows.filter(g=>[...g.seasons.values()].some(eps=>eps.some(({item})=>predicate(item)))).length;
 let markup=show?sidebarButton('data-context-back-series','all','Todas las series','‹'):'';
 markup+=sidebarButton('data-context-filter','all',allLabel,sidebarIcons[scope],!mediaOnlyFavorites&&!mediaOnlyWatching&&!mediaGroup&&(series||mediaSort!=='recent'),count);
 markup+=sidebarButton('data-context-filter','favorite',show?'Episodios favoritos':'Favoritos','♡',mediaOnlyFavorites,series&&!show?showsWith(x=>state[x.id]?.favorite):favoriteCount);
 if(scope!=='music')markup+=sidebarButton('data-context-filter','watching','Continuar viendo','▷',mediaOnlyWatching,series&&!show?showsWith(inProgress):watchCount);
 if(!series)markup+=sidebarButton('data-context-filter','recent','Más recientes','◷',mediaSort==='recent'&&!mediaOnlyFavorites&&!mediaOnlyWatching&&!mediaGroup);
 if(show){markup+='<div class="nav-caption categories-caption">TEMPORADAS</div><div class="side-genres">'+[...show.seasons].map(([n,eps])=>sidebarSubButton('data-context-season',n,'Temporada '+n,eps.length,n===selectedSeason)).join('')+'</div>';}
 else if(!series){
  const nav=movieFolderNavigation(items,mediaGroup);
  if(nav.roots.length){
   markup+='<div class="nav-caption categories-caption">COLECCIONES</div><div class="side-genres">';
   if(!nav.selected)markup+=nav.roots.map(g=>sidebarSubButton('data-context-group',g.path,g.label,g.count,false)).join('');
   else{
    markup+=sidebarButton('data-context-group','','Colecciones','‹');
    if(nav.back)markup+=sidebarButton('data-context-group',nav.back.path,nav.back.label,'‹');
    markup+=sidebarSubButton('data-context-group',nav.branch.path,'Todas en '+nav.branch.label,nav.branch.count,nav.branch.path===nav.selected.path);
    markup+=nav.children.map(g=>sidebarSubButton('data-context-group',g.path,g.label,g.count,g.path===nav.selected.path)).join('');
   }
   markup+='</div>';
  }
 }
 panel.innerHTML=markup;
}
function afterSidebar(action){if(navCurrent?.layer==='menu'){navAfterPop=action;navBack();}else{closeMenu();action();}}
function applyContextFilter(mode){if(section==='music')musicArtistKey=musicAlbumKey='';mediaOnlyFavorites=mode==='favorite';mediaOnlyWatching=mode==='watching';mediaGroup='';mediaSort=mode==='recent'?'recent':'title';mediaLimit=48;render();}
$('contextNavigation').onclick=e=>{
 const sectionLink=e.target.closest('[data-context-section]'),filter=e.target.closest('[data-context-filter]'),group=e.target.closest('[data-context-group]'),season=e.target.closest('[data-context-season]'),back=e.target.closest('[data-context-back-series]'),artist=e.target.closest('[data-context-artist]');
 if(sectionLink){selectSection(sectionLink.dataset.contextSection);return;}
 if(back){afterSidebar(backToSeries);return;}if(artist){afterSidebar(()=>openMusicArtist(artist.dataset.contextArtist));return;}
 if(filter){afterSidebar(()=>applyContextFilter(filter.dataset.contextFilter));return;}
 if(group){afterSidebar(()=>{mediaGroup=group.dataset.contextGroup;mediaOnlyFavorites=mediaOnlyWatching=false;mediaSort='title';mediaLimit=48;render()});return;}
 if(season){afterSidebar(()=>{stopEpisodePreviews();selectedSeason=Number(season.dataset.contextSeason);mediaLimit=48;render()});}
};
// Internal navigation: history entries contain an opaque key, never Drive IDs or search terms.
let navSession='',navNext=0,navCurrent=null,navFrames=new Map(),navRestoring=false,navPending=false,navAfterPop=null;
function screenState(){return {homeScreen,section,view,query,genre,author,format,sort,limit,globalLimit,mediaGroup,mediaSort,mediaOnlyFavorites,mediaOnlyWatching,mediaLimit,selectedSeries,selectedSeason,musicArtistKey,musicAlbumKey,scroll:window.scrollY||0};}
function resetNavigation(){navSession=Date.now().toString(36)+Math.random().toString(36).slice(2);navNext=0;navFrames.clear();navPending=false;navAfterPop=null;navCurrent={key:0,parent:null,layer:'home',id:'',screen:screenState()};navFrames.set(0,navCurrent);try{history.replaceState({alojo:navSession,key:0},'');}catch{}}
function rememberNavigation(){if(!navCurrent)resetNavigation();if(!navRestoring)navCurrent.screen=screenState();}
function addNavigation(layer,id='',replace=false){
 if(navRestoring)return;if(!navCurrent)resetNavigation();const old=navCurrent;replace=replace&&old.parent!==null;
 const frame={key:++navNext,parent:replace?old.parent:old.key,layer,id,screen:screenState()};navFrames.set(frame.key,frame);navCurrent=frame;
 try{history[replace?'replaceState':'pushState']({alojo:navSession,key:frame.key},'');}catch{}
}
function restoreNavigation(frame){
 if(!frame)return;
 const previous=navCurrent;navCurrent=frame;navPending=false;
 // Return to the exact underlying fiche (including the selected related title) without rebuilding it.
 if(previous?.layer==='trailer'&&previous.parent===frame.key){closeTrailer();return;}
 if(frame.layer==='trailer'&&frame.parent===previous?.key){openTrailer(frame.id,false);return;}
 closeTrailer();navRestoring=true;
 try{
  stopMovieHero();cancelPendingVideoConnection();if($('musicDialog').open)$('musicDialog').close();if(videoOpen())closeVideo();if($('reader').open){cancelPreview();$('reader').close();}if($('detail').open)$('detail').close();if($('manage').open)$('manage').close();closeMenu();
  ({homeScreen,section,view,query,genre,author,format,sort,limit,globalLimit,mediaGroup,mediaSort,mediaOnlyFavorites,mediaOnlyWatching,mediaLimit,selectedSeries,selectedSeason,musicArtistKey,musicAlbumKey}=frame.screen);
  $('search').value=query;$('clearSearch').hidden=!query;$('mediaFavorites').checked=mediaOnlyFavorites;render();
  if(canBrowse()){if(frame.layer==='detail'||frame.layer==='video')showDetail(frame.id);else if(frame.layer==='reader'){if(connected())void openPreview(frame.id);else showDetail(frame.id);}else if(frame.layer==='manage')manage();else if(frame.layer==='menu')showMenu();else if(frame.layer==='music-player'&&musicUI?.player.snapshot().current){$('musicDialog').showModal();musicUI.revealCurrent();}}
  window.scrollTo?.({top:frame.screen.scroll||0,behavior:'instant'});
 }finally{navRestoring=false;}
 const after=navAfterPop;navAfterPop=null;after?.();
}
function navBack(){
 if(navPending)return;
 if(navCurrent?.parent!=null){const parent=navFrames.get(navCurrent.parent);if(parent){if(typeof history.back==='function'){navPending=true;history.back();}else restoreNavigation(parent);return;}}
 if($('trailerDialog').open)closeTrailer();else if(videoOpen()){closeVideo();render();}else if($('reader').open){cancelPreview();$('reader').close();}else if($('detail').open)$('detail').close();else if($('manage').open)$('manage').close();else if(!$('overlay').hidden)closeMenu();else if(!homeScreen||query)goHome();
}
window.addEventListener('popstate',event=>{const f=event.state?.alojo===navSession&&navFrames.get(event.state.key);if(f){restoreNavigation(f);}else if(event.state?.alojo&&canBrowse()){navRestoring=true;try{goHomeScreen();}finally{navRestoring=false;}resetNavigation();}});
function goHomeScreen(){stopEpisodePreviews();musicArtistKey=musicAlbumKey='';homeScreen=true;selectedSeries='';selectedSeason=null;view='all';query=genre=author=format=mediaGroup='';$('search').value='';$('clearSearch').hidden=true;globalLimit=24;closeMenu();render();window.scrollTo?.({top:0,behavior:'instant'});}
function goHome(){if(navPending)return;let base=navCurrent,depth=0;while(base?.parent!=null){base=navFrames.get(base.parent);depth++;}if(depth&&base&&typeof history.go==='function'){navPending=true;navAfterPop=goHomeScreen;history.go(-depth);}else if(depth&&base){restoreNavigation(base);goHomeScreen();}else goHomeScreen();}
function selectSection(next){if(!Object.hasOwn(SECTIONS,next)||navPending)return;
 if(navCurrent?.layer==='series'&&navFrames.get(navCurrent.parent)?.layer==='section'){navAfterPop=()=>selectSection(next);navBack();return;}
 const replace=['section','menu'].includes(navCurrent?.layer)&&!query.trim();rememberNavigation();stopEpisodePreviews();musicArtistKey=musicAlbumKey='';homeScreen=false;selectedSeries='';selectedSeason=null;section=next;view='all';query=genre=author=format=mediaGroup='';mediaOnlyFavorites=mediaOnlyWatching=false;mediaSort='title';mediaLimit=limit=48;globalLimit=24;$('search').value='';$('clearSearch').hidden=true;$('mediaFavorites').checked=false;closeMenu();render();window.scrollTo?.({top:0,behavior:'instant'});addNavigation('section','',replace);}
$('backBtn').onclick=navBack;
$('homeBtn').onclick=goHome;$('sidebarHomeBtn').onclick=goHome;
$('mediaTabs').onclick=e=>{const b=e.target.closest('[data-section]');if(b)selectSection(b.dataset.section)};
function searchMatches(...fields){const hay=norm(fields.filter(Boolean).join(' '));return norm(query).split(/\s+/).filter(Boolean).every(word=>hay.includes(word));}
function searchRow(type,id,title,subtitle,art){return '<button class="search-row" data-search-'+type+'="'+esc(id)+'"><div class="search-art">'+art+'</div><span class="search-copy"><strong>'+esc(title)+'</strong><small>'+esc(subtitle)+'</small></span><span class="search-chevron" aria-hidden="true">›</span></button>';}
function renderGlobalSearch(){
 const groups=[
 ['Libros',catalog.filter(b=>searchMatches(b.title,b.author,b.category,b.fileName,mFor(b).title,mFor(b).author,mFor(b).description,mFor(b).publisher,...(mFor(b).isbn||[]),...(mFor(b).genres||[]))).map(b=>({row:()=>searchRow('book',b.id,bookTitle(b),[bookAuthor(b),b.category].filter(Boolean).join(' · '),cover(b))}))],
 ['Películas',mediaSections.movies.filter(b=>{const m=movieMetaFor(b);return searchMatches(b.title,b.fileName,b.folder,b.description,movieTitle(b),m?.originalTitle,m?.year,m?.summary,...(m?.genres||[]),...(m?.director||[]),...(m?.cast||[]));}).map(b=>({row:()=>{queueMovieMeta(b);return searchRow('media',b.id,movieTitle(b),movieFacts(b).slice(0,4).join(' · ')||'Película',moviePoster(b));}}))],
 ['Series',groupEpisodes(mediaSections.series).filter(g=>searchMatches(g.title,seriesTitle(g),seriesMetaFor(g.group)?.summary)||[...g.seasons.values()].some(es=>es.some(e=>searchMatches(e.title,e.item.fileName,e.item.folder,officialEpisode(e.item)?.title,officialEpisode(e.item)?.summary)))).map(g=>({row:()=>searchRow('series',g.group,seriesTitle(g),seasonCount(g.seasons.size)+' · '+episodesCount(g.count),seriesPoster(g))}))],
 ['Música',[
 ...(musicUI?.index().artistList||[]).filter(a=>searchMatches(a.name)).map(a=>({row:()=>searchRow('artist',a.key,a.name,'Artista · '+a.albums.length+' discos',musicUI.albumArt(a.albums[0]))})),
 ...(musicUI?.index().albumList||[]).filter(a=>searchMatches(a.title)).map(a=>({row:()=>searchRow('album',a.key,a.title,'Álbum · '+a.artist,musicUI.albumArt(a))})),
 ...[...(musicUI?.index().tracks.values()||[])].filter(t=>searchMatches(t.title,t.trackArtist,t.artist,t.album,t.genre,t.item.fileName,t.item.folder)).map(t=>({row:()=>searchRow('music',t.id,t.title,[t.trackArtist,t.album].filter(Boolean).join(' · '),musicUI.trackArt(t))}))
 ]]
 ];const total=groups.reduce((n,[,g])=>n+g.length,0);
 $('globalCount').textContent=total+' '+(total===1?'resultado':'resultados');
 $('searchResults').innerHTML=total?groups.filter(([,g])=>g.length).map(([label,g])=>'<section class="search-group"><h3>'+label+' <span>'+g.length+'</span></h3>'+g.slice(0,globalLimit).map(x=>x.row()).join('')+(g.length>globalLimit?'<button class="outline search-more" data-search-more>Ver más</button>':'')+'</section>').join(''):'<div class="empty"><h3>Sin resultados</h3><p>Prueba con otro título, autor o género.</p></div>';bindImages($('searchResults'));
}
// Recent viewing art: cached video still, then Drive thumbnail or verified series poster.
let resumeArtRunning=false,resumeArtAbort=null,resumeArtGeneration=0,resumeArtRead=new Set(),resumeArtTried=new Set(),resumeBadThumbs=new Set(),resumeArtRetry=false;
function stopResumeArt(clear=false){resumeArtGeneration++;resumeArtAbort?.abort();resumeArtAbort=null;if(clear){resumeArtRead.clear();resumeArtTried.clear();resumeBadThumbs.clear();resumeArtRetry=false;}}
function resumeItems(){return [...mediaSections.movies,...mediaSections.series].filter(m=>state[m.id]?.videoPosition>1&&state[m.id]?.videoDuration>state[m.id].videoPosition+2).sort((a,b)=>(state[b.id]?.videoUpdatedAt||0)-(state[a.id]?.videoUpdatedAt||0)).slice(0,10);}
function resumeArtwork(item){
 const info=item.kind==='series'?episodeInfo(item):null,m=info?seriesMetaFor(info.group):movieMetaFor(item),poster=info?safeSeriesImage(m?.backdrop||m?.poster||m?.posterLarge):safeMovieImage(m?.backdrop||m?.poster),frame=(info?safeTmdbArt(officialEpisode(item)?.still):'')||episodePreviewMap.get(key)||(!resumeBadThumbs.has(previewKey(item))?item.thumbnail:'')||'',title=info?seriesIdentity(info.seriesTitle).name:movieTitle(item);
 return '<div class="resume-artwork"><span class="resume-fallback"><span aria-hidden="true">'+(info?'▣':'▶')+'</span><b>'+esc(title)+'</b></span>'+(poster?'<img class="resume-poster" src="'+esc(poster)+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'')+(frame&&frame!==poster?'<img class="resume-frame" src="'+esc(frame)+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'')+'</div>';
}
function bindResumeImages(parent){parent.querySelectorAll('img').forEach(img=>{const failed=()=>{const row=img.closest?.('[data-resume-art]'),item=mediaById.get(row?.dataset.resumeArt);img.remove();if(item&&img.classList.contains('resume-frame')&&item.thumbnail&&!episodePreviewMap.has(previewKey(item))){resumeBadThumbs.add(previewKey(item));if(resumeArtRunning)resumeArtRetry=true;else void prepareResumeArt(resumeItems());}};img.onerror=failed;if(img.complete&&img.naturalWidth<2)failed();});}
function paintResumeArtwork(item){if(!homeScreen||query.trim()||videoItem)return;for(const n of $('resumeList').querySelectorAll('[data-resume-art="'+item.id+'"]')){n.innerHTML=resumeArtwork(item);bindResumeImages(n);}}
async function prepareResumeArt(items){
 if(resumeArtRunning||videoItem||pendingVideoConnection||!namespace||!homeScreen||query.trim())return;resumeArtRunning=true;const stamp=epoch,generation=resumeArtGeneration,ns=namespace;
 const live=()=>stamp===epoch&&generation===resumeArtGeneration&&ns===namespace&&homeScreen&&!query.trim()&&!videoItem;
 try{for(const item of items){
  if(!live())break;const key=previewKey(item);
  if(!resumeArtRead.has(key)&&!episodePreviewMap.has(key)){resumeArtRead.add(key);const cached=remembered?await cacheRead(key):null;if(!live()){resumeArtRead.delete(key);break;}if(cached instanceof Blob){paintEpisodePreview(item,cached,key);paintResumeArtwork(item);}}
  // Older watched films without a still get one bounded, authenticated range-read attempt.
  if(item.kind!=='movies'||safeMovieImage(movieMetaFor(item)?.poster)||episodePreviewMap.has(key)||(item.thumbnail&&!resumeBadThumbs.has(key))||!connected()||!item.size||resumeArtTried.has(key))continue;
  resumeArtTried.add(key);const ctrl=new AbortController();resumeArtAbort=ctrl;const timer=setTimeout(()=>ctrl.abort(),14000);
  try{const blob=await createEpisodeThumbnail({item,signal:ctrl.signal,getToken:()=>live()&&connected()?token:'',onUnauthorized:()=>{if(live())expireConnection();}});if(blob&&live()&&!ctrl.signal.aborted){paintEpisodePreview(item,blob,key);if(remembered)void cacheWrite(key,blob);paintResumeArtwork(item);}}catch{}finally{clearTimeout(timer);if(resumeArtAbort===ctrl)resumeArtAbort=null;if(!live())resumeArtTried.delete(key);}
 }}finally{resumeArtRunning=false;const retry=resumeArtRetry;resumeArtRetry=false;if((retry||generation!==resumeArtGeneration)&&homeScreen&&!query.trim()&&!videoItem&&canBrowse())void prepareResumeArt(resumeItems());}
}
function renderHome(){
 const items=resumeItems(),scroll=$('resumeList').scrollLeft||0;
 $('homeResume').hidden=!items.length;
 $('resumeList').innerHTML=items.map(item=>{const info=item.kind==='series'?episodeInfo(item):null,progress=Math.min(100,100*state[item.id].videoPosition/state[item.id].videoDuration),title=info?seriesIdentity(info.seriesTitle).name:movieTitle(item),sub=(info?'T'+info.season+(info.episode===null?'':' · E'+String(info.episode).padStart(2,'0'))+' · ':'')+Math.round(progress)+'% visto';return '<button class="resume-card" data-resume="'+esc(item.id)+'" aria-label="Continuar '+esc(item.title)+'"><div data-resume-art="'+esc(item.id)+'">'+resumeArtwork(item)+'</div><span class="resume-progress"><i style="width:'+progress+'%"></i></span><strong>'+esc(title)+'</strong><small>'+esc(sub)+'</small><span class="resume-play" aria-hidden="true">▶</span></button>'}).join('');$('resumeList').scrollLeft=scroll;bindResumeImages($('resumeList'));
 const shows=groupEpisodes(items.filter(i=>i.kind==='series'));for(const group of shows)queueSeriesMeta(group);for(const item of items)if(item.kind==='movies')queueMovieMeta(item);
 void prepareResumeArt(items);
}
$('searchResults').onclick=e=>{const b=e.target.closest('[data-search-book]'),m=e.target.closest('[data-search-media]'),g=e.target.closest('[data-search-series]');const song=e.target.closest('[data-search-music]'),artist=e.target.closest('[data-search-artist]'),album=e.target.closest('[data-search-album]');if(artist){openMusicArtist(artist.dataset.searchArtist);return;}if(album){openMusicAlbum(album.dataset.searchAlbum);return;}if(song){playMusicTrack(song.dataset.searchMusic);return;}if(b)showDetail(b.dataset.searchBook);else if(m)showDetail(m.dataset.searchMedia);else if(g)openSeries(g.dataset.searchSeries);else if(e.target.closest('[data-search-more]')){globalLimit+=24;render();}};
$('resumeList').onclick=e=>{const b=e.target.closest('[data-resume]');if(b)openVideo(b.dataset.resume);};
function mediaArtwork(item){if(item.kind==='movies')return moviePoster(item);const [bg,fg]=palette(item.id),symbol=mediaSymbol[item.kind];return '<div class="media-art '+esc(item.kind)+'" style="--media-bg:'+esc(bg)+';--media-fg:'+esc(fg)+'"><span class="media-art-symbol" aria-hidden="true">'+symbol+'</span><span class="media-art-title">'+esc(item.title)+'</span><span class="media-format">'+esc(item.format)+'</span>'+((item.kind==='movies'?movieArt(item):item.thumbnail)?'<img class="media-thumbnail" loading="lazy" decoding="async" src="'+esc(item.kind==='movies'?movieArt(item):item.thumbnail)+'" alt="Miniatura de '+esc(item.title)+'" referrerpolicy="no-referrer">':'')+'</div>';}
function openMusicArtist(key){
 const a=musicUI?.index().artists.get(key);if(!a)return;rememberNavigation();homeScreen=false;section='music';musicArtistKey=key;musicAlbumKey='';mediaOnlyFavorites=false;mediaSort='title';query='';$('search').value='';$('clearSearch').hidden=true;mediaLimit=48;render();window.scrollTo?.({top:0,behavior:'instant'});addNavigation('music-artist');
}
function openMusicAlbum(key){
 const a=musicUI?.index().albums.get(key);if(!a)return;rememberNavigation();homeScreen=false;section='music';musicArtistKey=a.artistKey;musicAlbumKey=key;mediaOnlyFavorites=false;mediaSort='title';query='';$('search').value='';$('clearSearch').hidden=true;mediaLimit=48;render();window.scrollTo?.({top:0,behavior:'instant'});addNavigation('music-album');
}
function backMusic(){if(['music-artist','music-album'].includes(navCurrent?.layer)){navBack();return;}if(musicAlbumKey)musicAlbumKey='';else musicArtistKey='';render();}
function openMusicPlayer(){if(!musicUI?.player.snapshot().current||videoOpen()||$('musicDialog').open)return;rememberNavigation();$('musicDialog').showModal();musicUI.revealCurrent();addNavigation('music-player');}
function minimizeMusicPlayer(){if(!$('musicDialog').open&&navCurrent?.layer!=='music-player')return;if(navCurrent?.layer==='music-player')navBack();else $('musicDialog').close();}
function playMusicTrack(id){if(videoOpen())return;if(musicUI?.startTrack(id))openMusicPlayer();}
function playMusicAlbum(id,shuffle=false){if(videoOpen())return;if(musicUI?.startAlbum(id,shuffle))openMusicPlayer();}
function renderMusic(){
 $('seriesDetail').hidden=true;$('mediaToolbar').hidden=true;$('mediaFavoritesLabel').hidden=true;$('mediaHeading').textContent='Música';$('mediaSubtitle').textContent='Tu colección de artistas y discos';
 const result=musicUI.render({artistKey:musicArtistKey,albumKey:musicAlbumKey,favorites:mediaOnlyFavorites,recent:mediaSort==='recent',limit:mediaLimit});
 $('mediaGrid').className='music-library';$('mediaGrid').innerHTML=result.html;bindImages($('mediaGrid'));
 $('mediaResult').textContent=result.lib.artistList.length+' artistas · '+result.lib.albumList.length+' discos · '+result.lib.tracks.size+' canciones';$('mediaSync').textContent=syncLabel();
 const filtered=mediaOnlyFavorites||mediaSort==='recent';$('mediaEmpty').hidden=result.count>0;$('mediaMore').hidden=!result.more;$('mediaEmptyTitle').textContent=filtered?'No hay canciones':'Tu colección está lista';$('mediaEmptyText').textContent=filtered?'Agrega canciones a tus favoritos o vuelve a la colección.':'Agrega carpetas de artistas y discos a Música en Google Drive.';$('mediaReset').hidden=!filtered;
 const folder=sectionFolders.music?.[0],link=$('mediaFolderLink');link.hidden=!folder||filtered||!!result.count;if(folder)link.href='https://drive.google.com/drive/folders/'+encodeURIComponent(folder);
}
const optionMarkup=new WeakMap();
function stableOptions(select,html,value){
 if(optionMarkup.get(select)!==html){select.innerHTML=html;optionMarkup.set(select,html);}
 if(select.value!==value)select.value=value;
}
function renderMedia(){
 if(observer)observer.disconnect();if(section==='music'&&musicUI){stopEpisodePreviews();renderMusic();return;}if(section==='series'){renderSeries();return;}$('seriesDetail').hidden=true;$('mediaToolbar').hidden=false;$('mediaFavoritesLabel').hidden=false;const items=mediaSections[section]||[],folders=sectionFolders[section]||[],name=SECTIONS[section];$('mediaHeading').textContent=name+(mediaOnlyWatching?' en curso':'');$('mediaSubtitle').textContent=section==='series'?'Tus series y episodios en Google Drive.':section==='music'?'Tu colección de audio en Google Drive.':'Tu colección de vídeo en Google Drive.';
 $('mediaSortLabel').hidden=section==='series';
 const folderNav=movieFolderNavigation(items,mediaGroup);
 mediaGroup=folderNav.selected?.path||'';
 const folderOption=g=>'<option value="'+esc(g.path)+'">'+esc(g.label)+' ('+g.count+')</option>';
 stableOptions($('mediaGroup'),'<option value="">Todas</option>'+folderNav.roots.map(folderOption).join(''),folderNav.root?.path||'');
 $('mediaSubgroupLabel').hidden=!folderNav.children.length;
 stableOptions($('mediaSubgroup'),folderNav.children.length?(folderNav.back?'<option value="'+esc(folderNav.back.path)+'">‹ '+esc(folderNav.back.label)+'</option>':'')+'<option value="'+esc(folderNav.branch.path)+'">Todas en '+esc(folderNav.branch.label)+' ('+folderNav.branch.count+')</option>'+folderNav.children.map(folderOption).join(''):'',mediaGroup);
 $('mediaFavorites').checked=mediaOnlyFavorites;$('mediaSort').value=mediaSort;
 const list=items.filter(x=>movieInFolder(x,mediaGroup)&&(!mediaOnlyFavorites||state[x.id]?.favorite)&&(!mediaOnlyWatching||inProgress(x))&&(!query||norm(x.title+' '+x.folder+' '+x.fileName+(section==='movies'?' '+movieTitle(x)+' '+(movieMetaFor(x)?.originalTitle||''):'' )).includes(norm(query)))).sort((a,b)=>section==='series'?compareEpisodes(a,b):mediaSort==='recent'?String(b.modifiedTime).localeCompare(String(a.modifiedTime)):mediaSort==='size'?b.size-a.size:(section==='movies'?movieTitle(a).localeCompare(movieTitle(b),'es'):a.title.localeCompare(b.title,'es')));
 $('mediaResult').textContent=list.length+' '+mediaNoun[section]+' · mostrando '+Math.min(mediaLimit,list.length);$('mediaSync').textContent=syncLabel();$('mediaGrid').className=section==='movies'?'media-grid show-grid movie-grid':'media-grid '+section;
 $('mediaGrid').innerHTML=section==='movies'?list.slice(0,mediaLimit).map(movieCard).join(''):section==='series'?seriesMarkup(list.slice(0,mediaLimit)):list.slice(0,mediaLimit).map(item=>'<article class="media-card"><button class="media-open" data-open="'+esc(item.id)+'" aria-label="Ficha de '+esc(item.title)+'">'+mediaArtwork(item)+'<div class="media-card-title">'+esc(item.title)+'</div><div class="media-card-meta">'+esc(item.folder||item.format)+' · '+esc(fileDuration(item.durationMs)||fileSize(item.size))+'</div></button><button class="fav-button '+(state[item.id]?.favorite?'active':'')+'" data-fav="'+esc(item.id)+'" aria-label="Favorito" aria-pressed="'+!!state[item.id]?.favorite+'">'+(state[item.id]?.favorite?'♥':'♡')+'</button></article>').join('');
 bindImages($('mediaGrid'));if(section==='movies')for(const item of list.slice(0,mediaLimit))queueMovieMeta(item);if(section==='series'&&!homeScreen&&!query.trim()&&!videoItem)observeEpisodePreviews();$('mediaEmpty').hidden=!!list.length;$('mediaMore').hidden=list.length<=mediaLimit;const filtered=!!(query||mediaGroup||mediaOnlyFavorites||mediaOnlyWatching);$('mediaEmptyTitle').textContent=filtered?'No hay resultados':folders.length?'Tu colección está lista':'Carpeta no disponible';$('mediaEmptyText').textContent=filtered?'Prueba otros filtros.':folders.length?'Agrega archivos a '+name+' en Drive. Aparecerán al actualizar o cada cinco minutos mientras esté conectada y abierta.':'Conecta la carpeta Media o pide acceso a esta sección.';$('mediaReset').hidden=!filtered;const link=$('mediaFolderLink');link.hidden=!folders.length||filtered;if(folders.length)link.href='https://drive.google.com/drive/folders/'+encodeURIComponent(folders[0]);
}
let movieHeroJob=null,movieHeroTried=new Set(),movieHeroBadThumbs=new Set();
function stopMovieHero(){movieHeroJob?.ctrl.abort();movieHeroJob=null;}
function movieArt(item){const key=previewKey(item);return episodePreviewMap.get(key)||(!movieHeroBadThumbs.has(key)?item.thumbnail:'')||'';}
function movieHero(item){
 const progress=inProgress(item),title=movieTitle(item),m=movieMetaFor(item),poster=safeMovieImage(m?.poster),backdrop=safeMovieImage(m?.backdrop),link=safeMovieLink(m?.link),wiki=/^https:\/\/(?:es|en)\.wikipedia\.org\/\?curid=\d+$/.test(m?.wiki||'')?m.wiki:'';
 const extra=cineFor('movie',m),facts=movieFacts(item),summary=m?.summary||item.description||'',original=m?.originalTitle&&norm(m.originalTitle)!==norm(title)?m.originalTitle:'';
 if(extra?.rating||m?.rating)facts.push((extra?.rating||m?.source==='tmdb'?'TMDB ':'IMDb ')+Number(extra?.rating||m.rating).toFixed(1)+'/10');
 const info=[['Título original',original],['Dirección',m?.director?.join(', ')],['Reparto',m?.cast?.join(', ')],['País',m?.country?.join(', ')]].filter(([,value])=>value);
 return '<div class="feature-stage feature-movie'+(poster&&!backdrop?' movie-poster-only':'')+'">'+featureArt(backdrop||poster||movieArt(item),extra?.logo&&backdrop?'':poster)+'<div class="feature-copy"><span class="feature-type">Película</span>'+featureTitle(title,extra)+'<p class="feature-meta">'+esc(facts.join(' · ')||item.format)+'</p>'+featureProgress(item)+'<div class="feature-actions"><button class="feature-play" data-play="'+esc(item.id)+'">'+playGlyph()+(progress?'Reanudar':watched(item)?'Volver a ver':'Reproducir')+'</button><button class="feature-favorite" data-fav="'+esc(item.id)+'" aria-label="Favorito" aria-pressed="'+!!state[item.id]?.favorite+'">'+(state[item.id]?.favorite?'♥':'♡')+'</button>'+trailerLink(extra)+'</div>'+(progress?'<button class="feature-restart" data-restart="'+esc(item.id)+'">Desde el inicio</button>':'')+'</div></div><div class="feature-details movie-details"><h3>Sinopsis</h3><p>'+esc(summary||(!movieMetas.has(movieMetaKey(item))?'Buscando ficha de la película…':'Sin sinopsis disponible. Puedes buscar la ficha correcta.'))+(m?.summaryLanguage==='en'?' <small>(inglés)</small>':'')+'</p>'+(info.length?'<dl class="movie-facts">'+info.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>':'')+'<div class="feature-attribution">'+(link?'<a href="'+esc(link)+'" target="_blank" rel="noopener noreferrer">IMDb ↗</a>':'')+(/^[1-9]\d{0,8}$/.test(m?.tmdbId||'')?'<a href="https://www.themoviedb.org/movie/'+esc(m.tmdbId)+'" target="_blank" rel="noopener noreferrer">TMDB ↗</a>':'')+(wiki?'<a href="'+esc(wiki)+'" target="_blank" rel="noopener noreferrer">Wikipedia ↗</a>':'')+(m?.private?'<span class="feature-source">Ficha privada de Drive</span>':'')+'<button id="movieLookupBtn" class="text-btn" type="button">'+(poster?'Cambiar portada y ficha':'Buscar portada y ficha')+'</button>'+'<a class="feature-source" href="'+driveLink(item)+'" target="_blank" rel="noopener noreferrer">Archivo original en Drive ↗</a></div>'+cinemaSupplement(extra,'movie',m?.tmdbId,poster,m?.collectionId||extra?.collectionId)+'</div>';
}
async function loadMovieHero(item,forceFrame=false){
 const key=previewKey(item);if(masterReader(item)||!namespace||!$('detail').open||detailId!==item.id||videoItem||pendingVideoConnection||movieHeroJob?.key===key||episodePreviewMap.has(key))return;
 stopMovieHero();const ctrl=new AbortController(),job={key,ctrl},stamp=epoch;movieHeroJob=job;
 const live=()=>movieHeroJob===job&&!ctrl.signal.aborted&&stamp===epoch&&detailId===item.id&&$('detail').open&&!videoItem&&mediaById.has(item.id)&&key===previewKey(item);
 let timer;try{
  const cached=remembered?await cacheRead(key):null;if(!live())return;
  if(cached instanceof Blob){paintEpisodePreview(item,cached,key);if(live())showMediaDetail(item,false);return;}
  if((item.thumbnail&&!forceFrame&&!movieHeroBadThumbs.has(key))||!connected()||!item.size||movieHeroTried.has(key))return;
  timer=setTimeout(()=>ctrl.abort(),14000);
  const blob=await createEpisodeThumbnail({item,width:960,signal:ctrl.signal,getToken:()=>live()&&connected()?token:'',onUnauthorized:()=>{if(live())expireConnection();}});
  if(live()){movieHeroTried.add(key);if(blob){paintEpisodePreview(item,blob,key);if(remembered)void cacheWrite(key,blob);if(live())showMediaDetail(item,false);}}
 }catch{if(live())movieHeroTried.add(key);}finally{clearTimeout(timer);if(movieHeroJob===job)movieHeroJob=null;}
}
function showMediaDetail(item,open=true){resetBookLookup();detailId=item.id;$('detail').classList.toggle('film-detail',item.kind==='movies');if(item.kind==='movies'){
 $('detailLabel').textContent='Película';$('detailBody').innerHTML=movieHero(item);
 if(open&&!$('detail').open){rememberNavigation();$('detail').showModal();addNavigation('detail',detailId);}
 const m=movieMetaFor(item),poster=safeMovieImage(m?.poster),backdrop=safeMovieImage(m?.backdrop),image=$('detailBody').querySelector?.('.feature-art img');
 if(image){const attempted=new Set(),fallback=()=>{attempted.add(image.currentSrc||image.src);const source=image.parentElement?.querySelector('source');if(source){source.remove();return;}const next=moviePosterUrls(m).find(u=>!attempted.has(u)&&u!==image.src);if(next){image.src=next;return;}const frame=movieArt(item);if(frame&&image.src!==frame){image.src=frame;image.onerror=()=>{image.remove();movieHeroBadThumbs.add(previewKey(item));void loadMovieHero(item,true);};return;}image.remove();movieHeroBadThumbs.add(previewKey(item));void loadMovieHero(item,true);};image.onerror=fallback;if(image.complete&&image.naturalWidth<2)fallback();}
 queueMovieMeta(item,'',true);wireCinemaArt($('detailBody'));if(m?.tmdbId)void loadCinema('movie',m.tmdbId,null,()=>{if($('detail').open&&detailId===item.id)showMediaDetail(item,false);});
 prepareMovieLookup(item);
 const lookup=$('detailBody').querySelector?.('#movieLookupBtn');if(lookup)lookup.onclick=()=>openMovieLookup(item);
 if(!poster&&!backdrop&&movieMetas.has(movieMetaKey(item)))void loadMovieHero(item);return;
 }resetMovieLookup();stopMovieHero();$('detailLabel').textContent='Ficha de '+SECTIONS[item.kind].toLowerCase();$('detailBody').innerHTML='<div class="detail-layout media-detail"><div>'+mediaArtwork(item)+'</div><div class="detail-desc"><span class="tag">'+esc(SECTIONS[item.kind])+'</span><span class="tag">'+esc(item.format)+'</span><h2>'+esc(officialEpisode(item)?.title||item.title)+'</h2><div class="detail-actions">'+(item.kind==='movies'||item.kind==='series'?'<button class="primary" data-play="'+esc(item.id)+'">▶ Reproducir</button>':item.kind==='music'?'<button class="primary" data-music-track="'+esc(item.id)+'">▶ Reproducir</button>':'')+'<a class="outline" href="'+driveLink(item)+'" target="_blank" rel="noopener noreferrer">Abrir en Drive</a><button class="outline" data-fav="'+esc(item.id)+'">'+(state[item.id]?.favorite?'♥ Favorito':'♡ Favorito')+'</button></div><h3>Información del archivo</h3><p>'+esc(fileSize(item.size))+(item.durationMs?' · '+esc(fileDuration(item.durationMs)):'')+'</p>'+((officialEpisode(item)?.summary||item.description)?'<h3>Descripción</h3><p>'+esc(officialEpisode(item)?.summary||item.description)+'</p>':'')+'<h3>Ubicación</h3><p class="detail-note">'+esc(item.folder||SECTIONS[item.kind])+' / '+esc(item.fileName)+'</p></div></div>';bindImages($('detailBody'));if(open&&!$('detail').open){rememberNavigation();$('detail').showModal();addNavigation('detail',detailId);}}
$('mediaGrid').onclick=e=>{const f=e.target.closest('[data-fav]'),b=e.target.closest('[data-open]'),p=e.target.closest('[data-play]'),g=e.target.closest('[data-series]');const artist=e.target.closest('[data-music-artist]'),album=e.target.closest('[data-music-album]'),track=e.target.closest('[data-music-track]'),playAlbum=e.target.closest('[data-music-play-album]'),shuffleAlbum=e.target.closest('[data-music-shuffle-album]');if(artist){openMusicArtist(artist.dataset.musicArtist);return;}if(album){openMusicAlbum(album.dataset.musicAlbum);return;}if(track){playMusicTrack(track.dataset.musicTrack);return;}if(playAlbum){playMusicAlbum(playAlbum.dataset.musicPlayAlbum);return;}if(shuffleAlbum){playMusicAlbum(shuffleAlbum.dataset.musicShuffleAlbum,true);return;}if(e.target.closest('[data-music-back]')){backMusic();return;}if(g){openSeries(g.dataset.series);return;}if(f)toggleFav(f.dataset.fav);else if(p)openVideo(p.dataset.play);else if(b)showDetail(b.dataset.open)};
function selectMovieFolder(path){mediaGroup=path;mediaLimit=48;render();}
$('mediaGroup').onchange=e=>selectMovieFolder(e.target.value);$('mediaSubgroup').onchange=e=>selectMovieFolder(e.target.value);$('mediaSort').onchange=e=>{mediaSort=e.target.value;render()};$('mediaFavorites').onchange=e=>{mediaOnlyFavorites=e.target.checked;mediaOnlyWatching=false;mediaLimit=48;render()};$('mediaReset').onclick=()=>applyContextFilter('all');$('mediaMoreBtn').onclick=()=>{mediaLimit+=48;render()};
function countBy(key){const m=new Map();for(const b of catalog){const v=key==='author'?bookAuthor(b):b[key];m.set(v,(m.get(v)||0)+1);}return [...m].sort((a,b)=>b[1]-a[1])}
function render(){
 if(!canBrowse())return;if(homeScreen&&!query.trim()||section!=='music'&&!query.trim())musicUI?.stopMetadata();if(!homeScreen||query.trim())stopResumeArt();updateConnection();renderSectionTabs();$('navTotal').textContent=catalog.length;if(query.trim()||homeScreen){if(observer)observer.disconnect();stopEpisodePreviews();if(query.trim()){renderGlobalSearch();musicUI?.prepare();}else renderHome();return;}if(section!=='books'){renderMedia();return}stopEpisodePreviews();const genres=countBy('category'),authors=countBy('author').sort((a,b)=>a[0].localeCompare(b[0],'es'));
 $('totalStat').textContent=catalog.length;$('navTotal').textContent=catalog.length;$('authorsStat').textContent=authors.filter(a=>a[0]!=='Autor por confirmar').length;$('genreStat').textContent=genres.length;$('favStat').textContent=catalog.filter(b=>state[b.id]?.favorite).length;
 $('sideGenres').innerHTML=genres.map(([g,n])=>'<button class="side-genre '+(genre===g?'active':'')+'" data-genre="'+esc(g)+'">'+esc(g)+'<small>'+n+'</small></button>').join('');
 $('chips').innerHTML=[['',catalog.length],...genres].map(([g,n])=>'<button class="chip '+(genre===g?'active':'')+'" data-genre="'+esc(g)+'">'+esc(g||'Todos')+'</button>').join('');
 $('authorFilter').innerHTML='<option value="">Todos</option>'+authors.map(([a,n])=>'<option value="'+esc(a)+'">'+esc(a)+' ('+n+')</option>').join('');$('authorFilter').value=author;
 $('formatFilter').value=format;$('sortFilter').value=sort;document.querySelectorAll('#bookNavigation [data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
 $('hero').hidden=view!=='all'||!!query||!!genre||!!author||!!format;$('heading').textContent=genre||author||({all:'Libros',authors:'Autores',favorite:'Favoritos',reading:'Mis lecturas',duplicates:'Posibles duplicados'}[view]);
 $('chips').hidden=$('filters').hidden=view==='authors';$('enrichBtn').hidden=view==='authors';$('syncText').textContent=syncLabel();
 if(observer)observer.disconnect();
 if(view==='authors'){const list=authors.filter(a=>!query||norm(a[0]).includes(norm(query)));$('grid').classList.add('authors-grid');$('grid').innerHTML=list.slice(0,limit).map(([a,n])=>'<button class="author-card" data-author="'+esc(a)+'"><span class="author-initial">'+esc(a.split(' ').map(w=>w[0]).slice(0,2).join(''))+'</span><span><strong>'+esc(a)+'</strong><small>'+n+' archivo(s)</small></span></button>').join('');$('resultCount').textContent=list.length+' autores';$('empty').hidden=!!list.length;$('moreWrap').hidden=list.length<=limit;return}
 $('grid').classList.remove('authors-grid');
 const dup=new Map();for(const b of catalog){const k=norm(b.title)+'|'+norm(b.author);dup.set(k,(dup.get(k)||0)+1)}for(const b of catalog)b.duplicates=dup.get(norm(b.title)+'|'+norm(b.author));
 const list=catalog.filter(b=>(!genre||b.category===genre)&&(!author||bookAuthor(b)===author)&&(!format||b.format===format)&&(!query||norm(b.title+' '+b.author+' '+b.category+' '+b.fileName+' '+bookTitle(b)+' '+bookAuthor(b)).includes(norm(query)))&&(view!=='favorite'||state[b.id]?.favorite)&&(view!=='reading'||state[b.id]?.status)&&(view!=='duplicates'||b.duplicates>1));
 list.sort((a,b)=>sort==='author'?bookAuthor(a).localeCompare(bookAuthor(b),'es')||a.title.localeCompare(b.title,'es'):sort==='size'?b.size-a.size:sort==='title'?a.title.localeCompare(b.title,'es'):Number(!!mFor(b).objectUrl)-Number(!!mFor(a).objectUrl)||a.title.localeCompare(b.title,'es'));
 $('resultCount').textContent=list.length+' archivo(s) · mostrando '+Math.min(limit,list.length);$('empty').hidden=!!list.length;$('moreWrap').hidden=list.length<=limit;
 $('grid').innerHTML=list.slice(0,limit).map(b=>'<article class="book-card" data-card-id="'+esc(b.id)+'"><button class="book-hit" data-open="'+esc(b.id)+'" aria-label="Ficha de '+esc(b.title)+'">'+cover(b,'',true)+'<div class="book-title">'+esc(bookTitle(b))+'</div><div class="book-author">'+esc(bookAuthor(b))+'</div></button><button class="fav-button '+(state[b.id]?.favorite?'active':'')+'" data-fav="'+esc(b.id)+'" aria-label="Favorito" aria-pressed="'+!!state[b.id]?.favorite+'">'+(state[b.id]?.favorite?'♥':'♡')+'</button><div class="book-status">'+(b.duplicates>1?'<span class="duplicate-pill">Posible duplicado</span>':'')+'</div></article>').join('');
 bindImages($('grid'));
 if('IntersectionObserver'in window){observer=new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){observer?.unobserve(e.target);const b=byId.get(e.target.dataset.cardId);if(connected()&&b&&needsMeta(b))pending.add(b.id)}runQueue()},{rootMargin:'120px'});$('grid').querySelectorAll('.book-card').forEach(e=>observer.observe(e));}
}
function needsMeta(b){return !masterReader(b)&&!masterEntry(b)&&bookReviewDue(meta.get(b.id),!!booksKey);}
function saveState(){if(namespace)cacheWrite(namespace+'preferences',state)}
function toggleFav(id){if(!byId.has(id)&&!mediaById.has(id))return;state[id]={...state[id],favorite:!state[id]?.favorite};saveState();render();if(detailId===id&&$('detail').open)showDetail(id,false)}
function showDetail(id,open=true){const b=byId.get(id);if(!b){if(mediaById.has(id))showMediaDetail(mediaById.get(id),open);return}if(bookLookup?.id!==id)resetBookLookup();resetMovieLookup();stopMovieHero();$('detail').classList.remove('film-detail');detailId=id;$('detailLabel').textContent='Ficha del libro';const m=mFor(b);$('detailBody').innerHTML='<div class="detail-layout"><div>'+cover(b)+'<p class="detail-note">'+(m.manual&&m.cover?'Portada elegida · '+esc(m.source||'Bibliografía'):m.coverBlob?'Portada extraída del archivo.':m.cover?'Portada de referencia bibliográfica.':'Portada provisional.')+'</p></div><div class="detail-desc"><span class="tag">'+esc(b.category)+'</span><span class="tag">'+esc(b.format)+'</span><h2>'+esc(bookTitle(b))+'</h2><div class="detail-author">'+esc(bookAuthor(b))+'</div><div class="detail-actions"><button class="primary" data-preview="'+esc(id)+'">'+(b.format==='PDF'?'Vista previa · 4 páginas':'Ficha EPUB')+'</button><a class="outline" href="'+driveLink(b)+'" target="_blank" rel="noopener noreferrer">Abrir en Drive</a><button class="outline" data-fav="'+esc(id)+'">'+(state[id]?.favorite?'♥ Favorito':'♡ Favorito')+'</button><select id="readStatus" aria-label="Estado de lectura"><option value="">Por leer</option><option value="reading">En lectura</option><option value="done">Leído</option></select></div><h3>Descripción</h3><p>'+esc(m.description||(m.reviewVersion?'No se encontró una sinopsis fiable. Puedes buscar otra edición.':'Sinopsis no disponible todavía.'))+'</p><div class="book-biblio">'+[m.publisher,m.year,m.pages?m.pages+' páginas':'',...(m.isbn||[]).slice(0,1),...(m.genres||[]).slice(0,3)].filter(Boolean).map(x=>'<span>'+esc(x)+'</span>').join('')+'</div><button class="outline book-lookup-trigger" data-book-lookup="'+esc(id)+'">Buscar portada y ficha</button>'+(m.link&&/^https:\/\/(?:books\.google\.com\/books\?id=[A-Za-z0-9_-]+|openlibrary\.org\/works\/OL\d+W)$/.test(m.link)?'<a class="text-btn" href="'+esc(m.link)+'" target="_blank" rel="noopener noreferrer">'+esc(m.source)+' ↗</a>':'')+(m.manual?'':'<button class="text-btn" data-enrich="'+esc(id)+'">Revisar datos del archivo</button>')+'<h3>Archivo de origen</h3><p class="detail-note">'+esc(b.fileName)+'<br>'+esc(b.folder)+'</p></div></div>';
 $('readStatus').value=state[id]?.status||'';$('readStatus').onchange=e=>{state[id]={...state[id],status:e.target.value};saveState();render()};bindImages($('detailBody'));if(open&&!$('detail').open){rememberNavigation();$('detail').showModal();addNavigation('detail',detailId);}if(connected()&&needsMeta(b)){pending.add(id);runQueue()}
}
async function pdfLib(){if(!pdfModulePromise)pdfModulePromise=import('./vendor/pdf.min.mjs').then(p=>{p.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.min.mjs',location.href).href;return p});return pdfModulePromise}
async function createPdfTask(b){
 const lib=await pdfLib();if(!connected()||!byId.has(b.id))throw Error('Acceso no autorizado.');
 const base=new URL('./vendor/',location.href).href;
 // Read only authenticated Drive file. Range loading limits unnecessary network reads where supported.
 return lib.getDocument({url:'https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(b.id)+'?alt=media',httpHeaders:{Authorization:'Bearer '+token},disableAutoFetch:true,disableStream:true,rangeChunkSize:65536,isEvalSupported:false,enableXfa:false,cMapUrl:base+'cmaps/',cMapPacked:true,standardFontDataUrl:base+'standard_fonts/',wasmUrl:base+'wasm/',iccUrl:base+'iccs/'});
}
async function renderPdfPage(doc,num,maxWidth){
 const page=await doc.getPage(num),base=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(2,maxWidth/base.width)}),canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
 await page.render({canvasContext:canvas.getContext('2d'),canvas,viewport}).promise;return canvas;
}
function canvasBlob(c){return new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.84))}
async function exactPdf(b){
 let task;try{task=await createPdfTask(b);const doc=await task.promise;let info={};try{const m=await doc.getMetadata();info=m.info||{}}catch{}
 const result={};if(doc.numPages>0){result.coverBlob=await canvasBlob(await renderPdfPage(doc,1,350))}
 const isbn=isbnOf(info.ISBN||'');if(isbn)result.isbn=[isbn];
 if(info.Author&&typeof info.Author==='string'&&info.Author.length<160)result.author=textOnly(info.Author,160);
 return result;
 }finally{if(task)await task.destroy().catch(()=>{})}
}
function parseXml(s){const d=new DOMParser().parseFromString(s,'application/xml');if(d.querySelector('parsererror'))throw Error('EPUB inválido');return d}
function xmlElements(d,name){return [...d.getElementsByTagName('*')].filter(n=>n.localName===name)}
function zipPath(base,path){const parts=base.split('/');parts.pop();for(const p of path.split('/'))if(p==='..')parts.pop();else if(p&&p!=='.')parts.push(p);return parts.join('/')}
async function exactEpub(b){
 if(b.size>35*1024*1024||!window.JSZip)return {};
 const r=await driveFetch('files/'+b.id,{alt:'media'},true);const zip=await JSZip.loadAsync(await r.arrayBuffer());let container=zip.file('META-INF/container.xml');if(!container)return {};
 const rootfile=xmlElements(parseXml(await container.async('string')),'rootfile')[0]?.getAttribute('full-path');const opf=zip.file(rootfile||'');if(!opf)return {};
 const xml=parseXml(await opf.async('string'));const out={description:textOnly(xmlElements(xml,'description')[0]?.textContent),author:textOnly(xmlElements(xml,'creator')[0]?.textContent,160)};
 const isbns=[...new Set(xmlElements(xml,'identifier').map(x=>isbnOf(x.textContent.replace(/^urn:isbn:/i,''))).filter(Boolean))];if(isbns.length)out.isbn=isbns;
 const items=xmlElements(xml,'item');let image=items.find(x=>x.getAttribute('properties')?.split(' ').includes('cover-image'));if(!image){const coverId=xmlElements(xml,'meta').find(x=>x.getAttribute('name')==='cover')?.getAttribute('content');image=items.find(x=>x.getAttribute('id')===coverId)}
 const href=image?.getAttribute('href'),mime=image?.getAttribute('media-type');if(href&&['image/jpeg','image/png','image/webp','image/gif'].includes(mime)){const f=zip.file(zipPath(rootfile,href));if(f){const blob=new Blob([await f.async('uint8array')],{type:mime});if(blob.size<5*1024*1024)out.coverBlob=blob}}
 return out;
}
async function publicJson(url){const r=await fetch(url,{signal:AbortSignal.timeout(9000),credentials:'omit',referrerPolicy:'no-referrer'});if(!r.ok)throw Error('Fuente no disponible');return r.json()}
async function bibliography(b,existing,client){
 const author=b.author==='Autor por confirmar'?'':b.author;
 const isbn=existing.isbn?.find(x=>isbnOf(x))||isbnOf(b.title);
 const candidates=await client.search(isbn||b.title,{author,manual:false});
 const primary=existing.id?candidates.find(c=>c.id===existing.id):candidates[0];if(!primary)return {};
 let best=primary;
 if(!best.description)try{best=await client.detail(best);}catch{}
 return best;
}
async function enrich(b,force=false){
 const current=epoch,client=booksClient,withKey=!!booksKey;if(!connected()||!byId.has(b.id)||masterReader(b))return;const old=meta.get(b.id);if(old?.manual||(!force&&!needsMeta(b)))return;
 let exact={};if(force||!old||(!old.coverBlob&&!old.cover))try{exact=b.format==='PDF'?await exactPdf(b):await exactEpub(b)}catch{}
 if(current!==epoch||!byId.has(b.id)||masterReader(b)||meta.get(b.id)?.manual)return;
 let data=mergeAutomaticBook(old,exact),retryAt=0;
 try{const pub=await bibliography({...b,author:data.author||b.author},data,client);data=mergeAutomaticBook(data,pub);}catch{retryAt=Date.now()+86400000;}
 if(current!==epoch||!byId.has(b.id)||masterReader(b)||meta.get(b.id)?.manual)return;
 data.reviewVersion=2;data.reviewWithKey=withKey;data.reviewRetryAt=retryAt;data.checkedAt=Date.now();
 if(old?.objectUrl)URL.revokeObjectURL(old.objectUrl);meta.set(b.id,materialize(data));applyEnriched(b,data);
 await cacheWrite(key(b),data);
 if(current!==epoch)return;if(section==='books'||query.trim())render();if(detailId===b.id&&$('detail').open)showDetail(b.id,false)
}
async function runQueue(){
 if(processing||!connected()||document.hidden||videoItem||pendingVideoConnection)return;processing=true;
 try{while(pending.size&&connected()&&!document.hidden&&!videoItem&&!pendingVideoConnection){const id=pending.values().next().value;pending.delete(id);const b=byId.get(id);if(!b)continue;$('progressWrap').hidden=false;$('progressText').textContent='Completando ficha: '+b.title+' · '+pending.size+' pendientes';$('progress').removeAttribute('value');try{await enrich(b)}catch{}await sleep(700)}}
 finally{processing=false;$('progressWrap').hidden=true}
}
async function openPreview(id){
 const b=byId.get(id);if(!b)return;if(authBusy){toast('Espera a que Google confirme tu cuenta.');return;}if(!connected()){requestConnection({afterConnect:()=>openPreview(id)});return;}rememberNavigation();cancelPreview();const version=previewVersion;$('detail').close();$('readerTitle').textContent=b.title;$('reader').showModal();addNavigation('reader',id);$('previewPages').textContent='Preparando vista previa…';
 if(b.format!=='PDF'){$('previewPages').textContent='Los EPUB no tienen páginas fijas. Consulta la portada y la descripción en la ficha.';return}
 try{const task=await createPdfTask(b);if(version!==previewVersion){task.destroy();return}previewTask=task;const doc=await task.promise;if(version!==previewVersion)return;$('previewPages').replaceChildren();const max=previewCount(doc.numPages);
 for(let page=1;page<=max;page++){const c=await renderPdfPage(doc,page,Math.min(1000,Math.max(600,window.innerWidth*1.5)));if(version!==previewVersion)return;const section=document.createElement('section');section.className='preview-page';const label=document.createElement('small');label.textContent='Página '+page+' de '+max+' de la muestra';section.append(label,c);$('previewPages').append(section)}if(max===0)$('previewPages').textContent='El PDF no contiene páginas disponibles.';
 }catch(err){if(version===previewVersion)$('previewPages').textContent='No se pudo preparar la muestra. Puede que Drive haya restringido la descarga o que el PDF esté protegido.'}
 finally{if(version===previewVersion&&previewTask){await previewTask.destroy().catch(()=>{});previewTask=null}}
}
function setView(v){const replace=['section','menu'].includes(navCurrent?.layer);rememberNavigation();homeScreen=false;section='books';view=v;genre=author=format=query='';$('search').value='';$('clearSearch').hidden=true;limit=48;closeMenu();render();addNavigation('section','',replace)}
function closeMenu(){$('sidebar').classList.remove('open');$('overlay').hidden=true;$('menuBtn').setAttribute('aria-expanded','false')}
function showMenu(){renderSidebar();$('sidebar').classList.add('open');$('overlay').hidden=false;$('menuBtn').setAttribute('aria-expanded','true')}
$('menuBtn').onclick=()=>{if(!$('overlay').hidden)return;rememberNavigation();showMenu();addNavigation('menu')};$('overlay').onclick=navBack;
document.querySelector('#bookNavigation nav').onclick=e=>{const b=e.target.closest('[data-view]');if(b)afterSidebar(()=>{view=b.dataset.view;genre=author=format=query='';$('search').value='';$('clearSearch').hidden=true;limit=48;render()})};
for(const id of ['chips','sideGenres'])$(id).onclick=e=>{const b=e.target.closest('[data-genre]');if(b){const apply=()=>{homeScreen=false;section='books';query='';$('search').value='';$('clearSearch').hidden=true;view='all';genre=b.dataset.genre;author='';limit=48;render()};if(id==='sideGenres')afterSidebar(apply);else apply()}};
$('grid').onclick=e=>{const f=e.target.closest('[data-fav]'),b=e.target.closest('[data-open]'),a=e.target.closest('[data-author]');if(f)toggleFav(f.dataset.fav);else if(b)showDetail(b.dataset.open);else if(a){view='all';author=a.dataset.author;genre=query='';$('search').value='';render()}};
$('detailBody').onclick=e=>{const trailer=e.target.closest('[data-trailer]');if(trailer){openTrailer(trailer.dataset.trailer);return;}const book=e.target.closest('[data-book-lookup]'),poster=e.target.closest('[data-cine-poster]'),related=e.target.closest('[data-open]');if(book){openBookLookup(book.dataset.bookLookup);return;}if(poster&&mediaById.has(detailId)){pickCinePoster('movie',mediaById.get(detailId),poster.dataset.cinePoster);return;}if(related&&mediaById.has(related.dataset.open)){showMediaDetail(mediaById.get(related.dataset.open),false);return;}const f=e.target.closest('[data-fav]'),p=e.target.closest('[data-preview]'),n=e.target.closest('[data-enrich]'),v=e.target.closest('[data-play]'),restart=e.target.closest('[data-restart]');const song=e.target.closest('[data-music-track]');if(song){playMusicTrack(song.dataset.musicTrack);return;}if(restart)openVideo(restart.dataset.restart,null,{restart:true});else if(v)openVideo(v.dataset.play);else if(f)toggleFav(f.dataset.fav);else if(p)openPreview(p.dataset.preview);else if(n){const b=byId.get(n.dataset.enrich);if(b){if(!connected()){requestConnection({afterConnect:()=>enrich(b,true)});return;}n.disabled=true;enrich(b,true).finally(()=>{n.disabled=false})}}};
// Confirming a search dismisses the mobile keyboard without reloading or changing the query.
$('searchForm').onsubmit=e=>{e.preventDefault();$('search').blur();};
$('search').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();$('search').blur();}};
$('search').onsearch=()=>{if($('search').value.trim())$('search').blur();};
$('search').oninput=e=>{const next=e.target.value,starting=!query.trim()&&!!next.trim();if(starting)rememberNavigation();if(!next.trim()&&navCurrent?.layer==='search'){navBack();return;}query=next;globalLimit=24;$('clearSearch').hidden=!query;limit=48;mediaLimit=48;render();if(starting)addNavigation('search');};$('clearSearch').onclick=()=>{if(navCurrent?.layer==='search'){navBack();return;}$('search').value='';query='';$('clearSearch').hidden=true;render()};
$('authorFilter').onchange=e=>{author=e.target.value;limit=48;render()};$('formatFilter').onchange=e=>{format=e.target.value;limit=48;render()};$('sortFilter').onchange=e=>{sort=e.target.value;render()};
$('resetBtn').onclick=()=>{genre=author=format=query='';$('search').value='';sort='recommended';render()};$('emptyReset').onclick=()=>setView('all');$('moreBtn').onclick=()=>{limit+=48;render()};$('exploreBtn').onclick=()=>$('browse').scrollIntoView({behavior:'smooth'});$('continueBtn').onclick=()=>setView('reading');
$('enrichBtn').onclick=()=>{if(!connected()){requestConnection({afterConnect:()=>{$('enrichBtn').onclick()}});return;}for(const b of catalog)if(needsMeta(b))pending.add(b.id);if(!pending.size&&!processing){toast('Las fichas ya se revisaron. Puedes buscar una edición distinta desde cada libro.');return;}runQueue()};$('pauseEnrich').onclick=()=>{pending.clear();toast('Cola pausada.')};
function manage(){const replace=navCurrent?.layer==='menu';rememberNavigation();closeMenu();const scope=sidebarScope(),label=scope?SECTIONS[scope]:'catálogo';$('manageLabel').textContent='Gestionar '+label.toLowerCase();$('manageHeading').textContent=scope?SECTIONS[scope]:'Tu catálogo';$('manageStatus').textContent=Object.entries(SECTIONS).filter(([k])=>!scope||scope===k).map(([k,label])=>(k==='series'?groupEpisodes(mediaSections.series).length:mediaSections[k].length)+' '+label.toLowerCase()+(k==='series'?' ('+mediaSections.series.length+' episodios)':'')).join(' · ')+' · Última sincronización '+new Date(lastSync).toLocaleString('es-MX');$('inviteScope').innerHTML='<option value="">Carpeta conectada</option>'+Object.keys(SECTIONS).filter(k=>sectionFolders[k]?.length).map(k=>'<option value="'+k+'">'+SECTIONS[k]+'</option>').join('');$('manageRemember').checked=remembered;paintTmdbSettings();paintBooksSettings();paintMasterSettings();$('manage').showModal();addNavigation('manage','',replace)}
$('copyInviteBtn').onclick=async()=>{if(!canBrowse()||!validId(root))return;const url=new URL(location.pathname,location.origin);url.hash='folder='+(sectionFolders[$('inviteScope').value]?.[0]||root);try{await navigator.clipboard.writeText(url.href);toast('Enlace copiado. No concede permisos en Drive.')}catch{prompt('Copia este enlace para un usuario autorizado:',url.href);}};
$('manageBtn').onclick=manage;$('profileBtn').onclick=manage;$('addBtn').onclick=()=>{if(navCurrent?.layer==='menu')navBack();else closeMenu();requestRefresh()};$('syncBtn').onclick=()=>{navBack();requestRefresh()};
$('manageRemember').onchange=async e=>{remembered=e.target.checked;if(remembered){if(connected()){loginHint=accountEmail;if(await saveSnapshot())toast('Catálogo recordado en este dispositivo.');}else{remembered=false;updateConnection();requestConnection();}}else{forgetRemembered();if(namespace){void cacheClear(namespace+'episode-preview:');void cacheClear(namespace+'series-meta:');void cacheClear(namespace+'movie-meta:');void cacheClear(namespace+'cinema:');void cacheClear(namespace+'music-tag:');void cacheClear(namespace+'music-cover:');musicUI?.reset({stop:false});}loginHint='';if(!connected())disconnect('Se eliminó el catálogo recordado.');else toast('Catálogo recordado eliminado.');}};
$('switchAccountBtn').onclick=()=>{ $('manage').close();disconnect('Conecta otra cuenta de Google.',true);requestConnection({switchAccount:true});};
$('clearCacheBtn').onclick=async()=>{if(namespace){await cacheClear(namespace+'book:');await cacheClear(namespace+'episode-preview:');await cacheClear(namespace+'series-meta:');await cacheClear(namespace+'movie-meta:');await cacheClear(namespace+'cinema:');resetCinema();await cacheClear(namespace+'music-tag:');await cacheClear(namespace+'music-cover:');await cacheClear(namespace+'master-art:');musicUI?.reset({stop:false});revokeCovers();clearEpisodePreviews();clearSeriesMeta();clearMovieMeta();stopResumeArt(true);render();toast('Caché de fichas eliminada.')}};$('disconnectBtn').onclick=()=>disconnect('Sesión cerrada y copia recordada eliminada.',true);
$('tmdbConnect').onclick=async()=>{
 if(readerOnly())return;
 const credential=validTmdbToken($('tmdbToken').value),remember=$('tmdbRemember').checked;
 if(!credential){tmdbStatus('Pega el API Read Access Token completo, no la clave corta.');return;}
 $('tmdbToken').value='';tmdbConnectAbort?.abort();const ctrl=new AbortController();tmdbConnectAbort=ctrl;
 $('tmdbConnect').disabled=true;tmdbStatus('Verificando acceso con TMDB…');
 try{
  const client=createTmdbClient(credential);await client.check(ctrl.signal);if(ctrl.signal.aborted||tmdbConnectAbort!==ctrl)return;
  tmdbCredential=credential;tmdbClient=client;
  try{if(remember)localStorage.setItem(TMDB_TOKEN_KEY,credential);else localStorage.removeItem(TMDB_TOKEN_KEY);}catch{}
  resetTmdbJobs();paintTmdbSettings();tmdbStatus(remember&&!readLocal(TMDB_TOKEN_KEY)?'TMDB conectado solo durante esta sesión; el dispositivo no permitió guardarlo.':'TMDB conectado. Las fichas se actualizarán al consultarlas.');
  refreshTmdbFiches();
 }catch(e){if(!ctrl.signal.aborted&&tmdbConnectAbort===ctrl)tmdbStatus(e?.message?.startsWith('TMDB')||e?.message?.startsWith('No se pudo')?e.message:'No se pudo conectar con TMDB. Comprueba la red o el token.');}
 finally{if(tmdbConnectAbort===ctrl){tmdbConnectAbort=null;$('tmdbConnect').disabled=false;}}
};
$('tmdbDisconnect').onclick=()=>{disconnectTmdb();$('tmdbConnect').disabled=false;tmdbStatus('TMDB desconectado. Las fichas guardadas se conservan.');};
function paintBooksSettings(){
 $('booksApiKey').value='';$('booksRemember').checked=!!readLocal(BOOKS_KEY);
 $('booksDisconnect').hidden=!booksKey;$('booksConnect').textContent=booksKey?'Cambiar clave':'Conectar Google Books';
 $('booksStatus').textContent=booksKey?'Google Books conectado en este dispositivo.':'Google Books y Open Library disponibles. Añade una clave de Google Books para mejorar las consultas.';
}
function disconnectBooks(){
 booksConnectAbort?.abort();booksConnectAbort=null;booksKey='';booksClient=createBookClient();
 try{localStorage.removeItem(BOOKS_KEY);}catch{}
 $('booksConnect').disabled=false;paintBooksSettings();resetBookLookup();
}
$('booksConnect').onclick=async()=>{
 if(readerOnly())return;
 const candidate=validBooksKey($('booksApiKey').value),remember=$('booksRemember').checked;
 if(!candidate){$('booksStatus').textContent='Introduce una clave de API de Google Books válida.';return;}
 $('booksApiKey').value='';booksConnectAbort?.abort();const ctrl=new AbortController();booksConnectAbort=ctrl;
 $('booksConnect').disabled=true;$('booksStatus').textContent='Verificando Google Books…';
 try{
  const client=createBookClient(candidate);await client.check(ctrl.signal);if(ctrl.signal.aborted||booksConnectAbort!==ctrl)return;
  const changed=booksKey!==candidate;booksKey=candidate;booksClient=client;
  try{if(remember)localStorage.setItem(BOOKS_KEY,candidate);else localStorage.removeItem(BOOKS_KEY);}catch{}
  paintBooksSettings();
  for(const b of catalog){const m=meta.get(b.id);if(changed&&m?.reviewRetryAt){m.reviewVersion=0;m.reviewRetryAt=0;}if(needsMeta(b))pending.add(b.id);}
  $('booksStatus').textContent='Google Books conectado y verificado correctamente. '+(pending.size?pending.size+' ficha(s) pendiente(s).':'No hay fichas pendientes de revisar.');
  if(connected())void runQueue();
 }catch{if(!ctrl.signal.aborted)$('booksStatus').textContent='No se pudo validar. Comprueba que Books API esté habilitada y que la clave permita este sitio.';}
 finally{if(booksConnectAbort===ctrl){booksConnectAbort=null;$('booksConnect').disabled=false;}}
};
$('booksDisconnect').onclick=()=>{disconnectBooks();$('booksStatus').textContent='Clave olvidada. Las fichas guardadas se conservan.';};
function resetBookLookup(){
 bookLookup?.ctrl?.abort();bookLookup=null;$('bookLookupPanel').hidden=true;$('bookLookupResults').replaceChildren();$('bookLookupStatus').textContent='';$('bookLookupSubmit').disabled=false;
}
function openBookLookup(id){
 if(masterReader(byId.get(id)))return toast('La ficha la gestiona el propietario.');
 const b=byId.get(id);if(!b)return;resetBookLookup();
 bookLookup={id,stamp:epoch,ctrl:null,candidates:[]};
 $('bookLookupInput').value=bookTitle(b);$('bookLookupAuthor').value=bookAuthor(b)==='Autor por confirmar'?'':bookAuthor(b);
 $('bookLookupPanel').hidden=false;$('bookLookupStatus').textContent='Elige la edición correcta. No se modifica el archivo en Drive.';
 $('bookLookupPanel').scrollIntoView?.({behavior:'smooth',block:'start'});$('bookLookupInput').focus?.();
}
function bookLookupLive(job,ctrl=null){return !!(job&&bookLookup===job&&job.stamp===epoch&&detailId===job.id&&$('detail').open&&byId.has(job.id)&&(!ctrl||job.ctrl===ctrl&&!ctrl.signal.aborted));}
$('bookLookupClose').onclick=resetBookLookup;
for(const name of ['bookLookupInput','bookLookupAuthor'])$(name).oninput=()=>{
 if(!bookLookup)return;bookLookup.ctrl?.abort();bookLookup.ctrl=null;bookLookup.candidates=[];$('bookLookupResults').replaceChildren();$('bookLookupSubmit').disabled=false;$('bookLookupStatus').textContent='Busca por título, autor o ISBN.';
};
$('bookLookupForm').onsubmit=async e=>{
 e.preventDefault();const job=bookLookup,value=$('bookLookupInput').value.trim();if(!bookLookupLive(job)||!value)return;
 $('bookLookupInput').blur?.();$('bookLookupAuthor').blur?.();job.ctrl?.abort();const ctrl=new AbortController();job.ctrl=ctrl;job.candidates=[];$('bookLookupResults').replaceChildren();$('bookLookupSubmit').disabled=true;$('bookLookupStatus').textContent='Consultando Google Books y Open Library…';
 try{
  const found=await booksClient.search(value,{author:$('bookLookupAuthor').value,signal:ctrl.signal});if(!bookLookupLive(job,ctrl))return;
  job.candidates=found;$('bookLookupStatus').textContent=found.length?'Elige la portada y edición que corresponde a tu libro.':'No encontramos resultados. Prueba otro título, autor o ISBN.';
  $('bookLookupResults').innerHTML=found.map(b=>'<button type="button" class="book-lookup-result" data-book-candidate="'+esc(b.id)+'"><span class="book-result-art">'+(safeCover(b.cover)?'<img src="'+esc(safeCover(b.cover))+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'')+'</span><span class="book-result-copy"><strong>'+esc(b.title)+'</strong><small>'+esc([b.author,b.year,b.publisher].filter(Boolean).join(' · '))+'</small><small>'+esc([b.source,b.language==='es'?'Español':'',b.isbn?.[0]].filter(Boolean).join(' · '))+'</small></span><span class="book-pick">Elegir</span></button>').join('');bindImages($('bookLookupResults'));
 }catch{if(bookLookupLive(job,ctrl))$('bookLookupStatus').textContent='No se pudo consultar la bibliografía. Inténtalo de nuevo.';}
 finally{if(bookLookupLive(job,ctrl)){$('bookLookupSubmit').disabled=false;job.ctrl=null;}}
};
$('bookLookupResults').onclick=async e=>{
 const pick=e.target.closest('[data-book-candidate]'),job=bookLookup;if(!pick||!bookLookupLive(job))return;
 const candidate=job.candidates.find(b=>b.id===pick.dataset.bookCandidate);if(!candidate)return;
 job.ctrl?.abort();const ctrl=new AbortController();job.ctrl=ctrl;$('bookLookupSubmit').disabled=true;$('bookLookupStatus').textContent='Guardando ficha seleccionada…';
 try{
  let detail=candidate;try{detail=await booksClient.detail(candidate,ctrl.signal);}catch{}
  if(!bookLookupLive(job,ctrl))return;
  const b=byId.get(job.id),old=mFor(b),data={...detail,manual:true,checkedAt:Date.now(),coverBlob:old.coverBlob};delete data.objectUrl;
  if(old.objectUrl)URL.revokeObjectURL(old.objectUrl);meta.set(b.id,materialize(data));pending.delete(b.id);if(remembered)await cacheWrite(key(b),data);
  if(!bookLookupLive(job,ctrl))return;resetBookLookup();render();showDetail(b.id,false);toast('Ficha del libro actualizada.');
 }catch{if(bookLookupLive(job,ctrl))$('bookLookupStatus').textContent='No se pudo guardar la ficha. Inténtalo de nuevo.';}
 finally{if(bookLookupLive(job,ctrl)){$('bookLookupSubmit').disabled=false;job.ctrl=null;}}
};
function validCachedMovie(m){return !!(m&&(safeMovieLink(m.link)||isTmdbMovie(m)));}
function needsTmdbMovie(m,key){return !!(tmdbClient&&m&&!m.private&&!isTmdbMovie(m)&&!tmdbTried.has(key)&&(m.tmdbId||safeMovieLink(m.link)));}
async function directMovieMetadata(raw,override,signal){
 const client=tmdbClient;if(!client)return null;
 try{
  const matches=await client.searchMovies(override||raw,{signal});if(signal.aborted||client!==tmdbClient||matches.length!==1)return null;
  return matches[0].details?matches[0]:await client.movie(matches[0].tmdbId,signal)||matches[0];
 }catch{return null;}
}
async function upgradeMovieFromTmdb(current,signal){
 const client=tmdbClient;if(!client)return current;
 try{
  const raw=current.tmdbId?'tmdb:'+current.tmdbId:current.link;
  const found=await client.searchMovies(raw,{signal});if(signal.aborted||client!==tmdbClient||found.length!==1)return current;
  const m=found[0].details?found[0]:await client.movie(found[0].tmdbId,signal)||found[0];
  if(signal.aborted||client!==tmdbClient||!isTmdbMovie(m))return current;
  // Preserve a manual film selection and its original identity. Replace failing proxies with real TMDB art.
  if(current.tmdbId&&String(current.tmdbId)!==m.tmdbId)return current;
  const oldImdb=current.imdbId||(/^tt\d+$/.test(current.id||'')?current.id:'');
  if(!current.tmdbId&&oldImdb&&(!m.imdbId||m.imdbId!==oldImdb))return current;
  return {...current,...m,manual:!!current.manual,poster:current.posterChosen?current.poster:m.poster||current.poster,posterAlternates:[...new Set([...(m.posterAlternates||[]),current.poster,...(current.posterAlternates||[])].filter(Boolean))].filter(url=>url!==(current.posterChosen?current.poster:m.poster||current.poster)).slice(0,8),backdrop:m.backdrop||current.backdrop,summary:m.summary||current.summary,summaryLanguage:m.summary?m.summaryLanguage:current.summaryLanguage,runtime:m.runtime||current.runtime,year:m.year||current.year,link:m.link||current.link,genres:m.genres?.length?m.genres:current.genres,cast:m.cast?.length?m.cast:current.cast,director:m.director?.length?m.director:current.director,country:m.country?.length?m.country:current.country};
 }catch{return current;}
}
function paintMovieMetadata(item){
 if(query.trim()){renderGlobalSearch();return;}
 if(homeScreen){paintResumeArtwork(item);return;}
 if(section!=='movies')return;
 const grid=$('mediaGrid'),card=grid.querySelector?.('[data-movie-card="'+item.id+'"]');
 // Replace one visible card instead of rebuilding the select controls and all artwork.
 if(card){card.outerHTML=movieCard(item);const replacement=grid.querySelector?.('[data-movie-card="'+item.id+'"]');if(replacement)bindImages(replacement);}
 else if(!grid.querySelector)renderMedia(); // simulated DOM fallback
}
function movieMetaKey(item){return namespace+'movie-meta:v2:'+item.id+':'+movieIdentity(item.fileName||item.title).name+':'+(movieIdentity(item.fileName||item.title).year||'');}
function movieMetaFor(item){const cached=movieMetas.get(movieMetaKey(item));return masterReader(item)?masterMeta(item)||localMovieMetadata(item.movieOverride)||null:cached?.manual?cached:localMovieMetadata(item.movieOverride)||cached||masterMeta(item)||null;}
function movieTitle(item){return movieMetaFor(item)?.title||movieIdentity(item.fileName||item.title).name||item.title;}
function movieFacts(item){const m=movieMetaFor(item);return [m?.year||movieIdentity(item.fileName||item.title).year,m?.runtime?m.runtime+' min':fileDuration(item.durationMs),...(m?.genres||[])].filter(Boolean);}
function clearMovieMeta(){resetMovieLookup();movieMetaGeneration++;movieMetaAbort?.abort();movieSpanishAbort?.abort();movieSpanishQueue.clear();movieMetaQueue.clear();movieMetas.clear();movieMetaActive='';}
function queueMovieMeta(item,override='',priority=false){
 if(!namespace||item?.kind!=='movies'||masterReader(item))return;
 const key=movieMetaKey(item);
 if(!override&&(movieMetas.has(key)||movieMetaActive===key)){if(movieMetas.has(key)&&(priority||needsTmdbMovie(movieMetas.get(key),key)))queueMovieSpanish(item,key,priority);return;}
 if(override||priority||!movieMetaQueue.has(key)){const job={item,override};movieMetaQueue.delete(key);if(priority)movieMetaQueue=new Map([[key,job],...movieMetaQueue]);else movieMetaQueue.set(key,job);}
 void runMovieMeta();
}
async function runMovieMeta(){
 if(movieMetaRunning)return;movieMetaRunning=true;
 try{while(movieMetaQueue.size&&namespace){
  const [key,job]=movieMetaQueue.entries().next().value;movieMetaQueue.delete(key);const {item,override}=job,stamp=epoch,generation=movieMetaGeneration;
  if(!override&&movieMetas.has(key))continue;
  movieMetaActive=key;const live=()=>generation===movieMetaGeneration&&stamp===epoch&&mediaById.has(item.id)&&movieMetaKey(mediaById.get(item.id))===key;
  const cached=remembered&&!override?await cacheRead(key):null;
  if(!live()||masterReader(item)){movieMetaActive='';continue;}
  if(movieMetas.get(key)?.manual){movieMetaActive='';continue;}
  if(validCachedMovie(cached))movieMetas.set(key,cached);
  else if(localMovieMetadata(item.movieOverride)||(!override&&masterEntry(item)))movieMetas.set(key,null);
  else{
   const ctrl=new AbortController();movieMetaAbort=ctrl;let result=null;
   try{result=await directMovieMetadata(item.fileName||item.title,override,ctrl.signal);if(!result&&!ctrl.signal.aborted)result=await fetchMovieMetadata(item.fileName||item.title,{override,signal:ctrl.signal});}catch{}
   if(movieMetaAbort===ctrl)movieMetaAbort=null;
   if(!live()||ctrl.signal.aborted||movieMetas.get(key)?.manual){movieMetaActive='';continue;}
   if(result){movieMetas.set(key,result);if(remembered)void cacheWrite(key,result);}
   else if(!movieMetas.has(key))movieMetas.set(key,null);
   if(override&&!result)toast('No encontramos una coincidencia única. Prueba con el título y año o el enlace IMDb.');
  }
  movieMetaActive='';
  if(live())queueMovieSpanish(item,key,!!($('detail').open&&detailId===item.id));
  if(live()&&canBrowse()&&!videoItem&&!pendingVideoConnection){
   paintMovieMetadata(item);
   if($('detail').open&&detailId===item.id){stopMovieHero();showMediaDetail(mediaById.get(item.id),false);}
  }
 }}finally{movieMetaActive='';movieMetaRunning=false;if(movieMetaQueue.size&&namespace)void runMovieMeta();}
}
function queueMovieSpanish(item,key,priority=false){
 const current=movieMetas.get(key);
 if(!namespace||masterReader(item)||!current||movieMetaFor(item)!==current||!(needsTmdbMovie(current,key)||needsMovieSpanish(current))||movieSpanishActive===key)return;
 if(!movieSpanishQueue.has(key)||priority){
  const job={item,key};movieSpanishQueue.delete(key);
  if(priority)movieSpanishQueue=new Map([[key,job],...movieSpanishQueue]);else movieSpanishQueue.set(key,job);
 }
 void runMovieSpanish();
}
async function runMovieSpanish(){
 if(movieSpanishRunning)return;movieSpanishRunning=true;
 try{while(movieSpanishQueue.size&&namespace){
  const [key,job]=movieSpanishQueue.entries().next().value;movieSpanishQueue.delete(key);
  const item=mediaById.get(job.item.id),current=movieMetas.get(key);
  if(!item||movieMetaKey(item)!==key||movieMetaFor(item)!==current||!(needsTmdbMovie(current,key)||needsMovieSpanish(current)))continue;
  const generation=movieMetaGeneration,stamp=epoch,ctrl=new AbortController();movieSpanishAbort=ctrl;movieSpanishActive=key;
  let result=current;
  try{if(needsTmdbMovie(current,key)){tmdbTried.add(key);result=await upgradeMovieFromTmdb(current,ctrl.signal);}else result=await localizeMovieMetadata(current,{signal:ctrl.signal});}catch{}
  if(movieSpanishAbort===ctrl)movieSpanishAbort=null;movieSpanishActive='';
  if(ctrl.signal.aborted||generation!==movieMetaGeneration||stamp!==epoch||movieMetas.get(key)!==current||!mediaById.has(item.id)||movieMetaKey(mediaById.get(item.id))!==key)continue;
  if(result===current)continue;
  movieMetas.set(key,result);if(remembered)void cacheWrite(key,result);
  if(result.title===current.title&&result.summary===current.summary&&result.summaryLanguage===current.summaryLanguage&&result.poster===current.poster&&result.backdrop===current.backdrop&&result.source===current.source)continue;
  if(canBrowse()&&!videoItem&&!pendingVideoConnection){
   paintMovieMetadata(item);
   if($('detail').open&&detailId===item.id)showMediaDetail(mediaById.get(item.id),false);
  }
 }}finally{movieSpanishActive='';movieSpanishRunning=false;if(movieSpanishQueue.size&&namespace)void runMovieSpanish();}
}
function resetMovieLookup(){
 movieLookupSession?.ctrl?.abort();movieLookupSession=null;
 $('movieLookupPanel').hidden=true;$('movieLookupResults').replaceChildren();$('movieLookupStatus').textContent='';$('movieLookupSubmit').disabled=false;
}
function syncMovieLookupLink(){
 const raw=$('movieLookupInput').value.trim(),id=tmdbMovieId(raw),identity=movieIdentity(raw);
 const base='https://www.themoviedb.org/';
 // Never forward an arbitrary pasted URL (e.g. a private Drive link) to TMDB.
 $('movieLookupTmdb').href=id?base+'movie/'+id:identity.imdb||/https?:|[\\/]/i.test(raw)||!identity.name?base+'search':base+'search?query='+encodeURIComponent(identity.name)+(identity.year?'&year='+identity.year:'');
}
function prepareMovieLookup(item){
 const key=movieMetaKey(item);
 if(movieLookupSession?.key===key&&movieLookupSession.stamp===epoch)return;
 resetMovieLookup();movieLookupSession={itemId:item.id,key,stamp:epoch,candidates:[],ctrl:null};
 const metadata=movieMetaFor(item),identity=movieIdentity(item.fileName||item.title);
 $('movieLookupInput').value=(metadata?.originalTitle||identity.name||item.title)+((metadata?.year||identity.year)?' ('+(metadata?.year||identity.year)+')':'');
 syncMovieLookupLink();
 $('movieLookupStatus').textContent='Busca el título y elige la película correcta.';
 $('movieLookupPanel').hidden=!!safeMovieImage(metadata?.poster);
}
function openMovieLookup(item){
 if(masterReader(item))return toast('La ficha la gestiona el propietario.');
 prepareMovieLookup(item);$('movieLookupPanel').hidden=false;
 $('movieLookupPanel').scrollIntoView?.({behavior:'smooth',block:'start'});
 $('movieLookupInput').focus?.({preventScroll:true});
}
function liveMovieLookup(session,ctrl){
 const item=mediaById.get(session?.itemId);
 return !!(session&&movieLookupSession===session&&session.stamp===epoch&&$('detail').open&&detailId===session.itemId&&item&&movieMetaKey(item)===session.key&&(!ctrl||session.ctrl===ctrl&&!ctrl.signal.aborted));
}
function movieLookupStatus(message){$('movieLookupStatus').textContent=message;}
function clearMovieLookupResults(session){session.candidates=[];$('movieLookupResults').replaceChildren();}
$('movieLookupClose').onclick=()=>{const session=movieLookupSession;if(session){session.ctrl?.abort();session.ctrl=null;clearMovieLookupResults(session);movieLookupStatus('Busca el título y elige la película correcta.');}$('movieLookupPanel').hidden=true;$('movieLookupSubmit').disabled=false;};
$('movieLookupInput').oninput=()=>{
 const session=movieLookupSession;if(!session)return;syncMovieLookupLink();session.ctrl?.abort();session.ctrl=null;clearMovieLookupResults(session);$('movieLookupSubmit').disabled=false;movieLookupStatus('Busca el título y elige la película correcta.');
};
$('movieLookupForm').onsubmit=async event=>{
 event.preventDefault();const session=movieLookupSession,value=$('movieLookupInput').value.trim();
 if(!liveMovieLookup(session)||!value)return;
 $('movieLookupInput').blur?.();session.ctrl?.abort();const ctrl=new AbortController();session.ctrl=ctrl;clearMovieLookupResults(session);$('movieLookupSubmit').disabled=true;movieLookupStatus('Consultando varias bases de películas…');
 try{
  let found=[];const client=tmdbClient;if(client){try{found=await client.searchMovies(value,{signal:ctrl.signal,manual:true});}catch{}}if(!found.length&&!ctrl.signal.aborted)found=await searchMovieCandidates(value,{signal:ctrl.signal});
  if(!liveMovieLookup(session,ctrl))return;
  session.candidates=found;
  if(!found.length){const identity=movieIdentity(value),year=identity.year;movieLookupStatus(tmdbMovieId(value)?'No se pudo resolver ese enlace con las fuentes disponibles. Prueba el IMDb de la misma película o su título y año.':year?'No encontramos una película de '+year+'. Prueba el título original o pega su enlace de IMDb o TMDB.':'No encontramos resultados. Prueba otro título o pega su enlace de IMDb o TMDB.');return;}
  movieLookupStatus('Selecciona la película correcta.');
  $('movieLookupResults').innerHTML=found.map(m=>'<button class="movie-lookup-result" type="button" data-movie-candidate="'+esc(m.id)+'"><span class="movie-lookup-art">'+(safeMovieImage(m.poster)?'<img src="'+esc(m.poster)+'" data-poster-alternates="'+esc(JSON.stringify(m.posterAlternates||[]))+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'')+'</span><span class="movie-lookup-copy"><strong>'+esc(m.title)+'</strong><small>'+esc([m.year||'Año no disponible',...(m.sources||[])].join(' · '))+'</small></span><span class="movie-lookup-pick">Elegir</span></button>').join('');
  bindImages($('movieLookupResults'));
 }catch{if(liveMovieLookup(session,ctrl))movieLookupStatus('No se pudo completar la búsqueda. Inténtalo de nuevo.');}
 finally{if(liveMovieLookup(session,ctrl)){$('movieLookupSubmit').disabled=false;session.ctrl=null;}}
};
$('movieLookupResults').onclick=async event=>{
 const choice=event.target.closest('[data-movie-candidate]'),session=movieLookupSession;
 if(!choice||!liveMovieLookup(session))return;
 const candidate=session.candidates.find(m=>m.id===choice.dataset.movieCandidate);if(!candidate)return;
 session.ctrl?.abort();const ctrl=new AbortController();session.ctrl=ctrl;movieLookupStatus('Cargando la ficha seleccionada…');$('movieLookupSubmit').disabled=true;
 try{
  let metadata;if(isTmdbMovie(candidate)){try{metadata=candidate.details?candidate:await tmdbClient?.movie(candidate.tmdbId,ctrl.signal)||candidate;}catch{metadata=candidate;}}else metadata=await selectMovieCandidate(candidate,{signal:ctrl.signal});
  if(!liveMovieLookup(session,ctrl))return;
  if(!metadata){movieLookupStatus('No se pudo cargar la ficha. Elige otra película o vuelve a buscar.');return;}
  const item=mediaById.get(session.itemId),manual={...metadata,manual:true};
  movieMetas.set(session.key,manual);movieMetaQueue.delete(session.key);movieSpanishQueue.delete(session.key);if(movieMetaActive===session.key)movieMetaAbort?.abort();if(movieSpanishActive===session.key){movieSpanishAbort?.abort();movieSpanishActive='';}if(!isTmdbMovie(manual))queueMovieSpanish(item,session.key,true);
  if(remembered)void cacheWrite(session.key,manual);
  clearMovieLookupResults(session);$('movieLookupInput').value=(manual.originalTitle||manual.title)+(manual.year?' ('+manual.year+')':'');
  syncMovieLookupLink();movieLookupStatus('Ficha actualizada.');$('movieLookupPanel').hidden=true;toast('Portada y ficha actualizadas.');
  stopMovieHero();render();if($('detail').open&&detailId===item.id)showMediaDetail(item,false);
 }catch{if(liveMovieLookup(session,ctrl))movieLookupStatus('No se pudo cargar la ficha. Inténtalo de nuevo.');}
 finally{if(liveMovieLookup(session,ctrl)){$('movieLookupSubmit').disabled=false;session.ctrl=null;}}
};
function moviePoster(item){
 const m=movieMetaFor(item),urls=moviePosterUrls(m),url=urls[0],[bg,fg]=palette(item.id),title=movieTitle(item);
 return '<div class="show-poster movie-poster" style="--poster-bg:'+esc(bg)+';--poster-fg:'+esc(fg)+'"><span class="show-poster-fallback"><span aria-hidden="true">🎬</span><strong>'+esc(title)+'</strong></span>'+(url?'<img src="'+esc(url)+'" data-poster-alternates="'+esc(JSON.stringify(urls.slice(1)))+'" alt="Portada de '+esc(title)+'" loading="lazy" decoding="async" referrerpolicy="no-referrer">':'')+'</div>';
}
function movieCard(item){
 const m=movieMetaFor(item),title=movieTitle(item),year=m?.year||movieIdentity(item.fileName||item.title).year;
 return '<article class="show-card movie-card" data-movie-card="'+esc(item.id)+'"><button class="show-open" data-open="'+esc(item.id)+'" aria-label="Ficha de '+esc(title)+'">'+moviePoster(item)+'<div class="show-card-text"><strong>'+esc(title)+'</strong><small>'+esc([year,m?.runtime?m.runtime+' min':''].filter(Boolean).join(' · '))+'</small>'+((m?.genres||[]).length?'<small>'+esc(m.genres.slice(0,2).join(' · '))+'</small>':'')+'</div></button><button class="fav-button '+(state[item.id]?.favorite?'active':'')+'" data-fav="'+esc(item.id)+'" aria-label="Favorito" aria-pressed="'+!!state[item.id]?.favorite+'">'+(state[item.id]?.favorite?'♥':'♡')+'</button></article>';
}
function seriesMetaKey(group){return namespace+'series-meta:'+group;}
function seriesMetaFor(group){return readerSeries(group)?masterViews.series.get(group)||null:seriesMetas.get(seriesMetaKey(group))||masterViews.series.get(group)||null;}
function clearSeriesMeta(){seriesMetaVersion++;seriesMetaAbort?.abort();seriesMetaQueue.clear();seriesMetas.clear();}
function queueSeriesMeta(group,override=''){
 if(!namespace||!group?.group||readerSeries(group.group))return;const existingKey=seriesMetaKey(group.group),existing=seriesMetas.get(existingKey);if(!override&&masterViews.series.has(group.group)&&seriesMetas.has(existingKey))return;if(!override&&seriesMetas.has(existingKey)&&!(tmdbClient&&existing?.source!=='tmdb'&&!tmdbSeriesTried.has(existingKey)))return;
 const key=seriesMetaKey(group.group);if(override||!seriesMetaQueue.has(key))seriesMetaQueue.set(key,{group,override});void runSeriesMeta();
}
async function runSeriesMeta(){
 if(seriesMetaRunning)return;seriesMetaRunning=true;
 try{while(seriesMetaQueue.size&&namespace){
  const [key,job]=seriesMetaQueue.entries().next().value;seriesMetaQueue.delete(key);const version=seriesMetaVersion,stamp=epoch;const {group,override}=job;
  if(!override&&seriesMetas.has(key)&&!(tmdbClient&&seriesMetas.get(key)?.source!=='tmdb'&&!tmdbSeriesTried.has(key)))continue;
  const cached=!override?(seriesMetas.get(key)||(remembered?await cacheRead(key):null)):null;if(version!==seriesMetaVersion||stamp!==epoch||readerSeries(group.group))continue;
  if(cached&&safeSeriesLink(cached.link)){seriesMetas.set(key,cached);if(tmdbClient&&cached.source!=='tmdb'&&!tmdbSeriesTried.has(key)){tmdbSeriesTried.add(key);const ctrl=new AbortController();seriesMetaAbort=ctrl;let direct=null;try{direct=await tmdbClient.series(cached.imdbId||(cached.originalTitle||group.title)+(cached.year?' ('+cached.year+')':''),{signal:ctrl.signal});}catch{}if(seriesMetaAbort===ctrl)seriesMetaAbort=null;if(version!==seriesMetaVersion||stamp!==epoch||ctrl.signal.aborted)continue;if(direct){seriesMetas.set(key,direct);if(remembered)void cacheWrite(key,direct);}}}
  else if(!override&&masterViews.series.has(group.group))seriesMetas.set(key,null);
  else{
   const ctrl=new AbortController();seriesMetaAbort=ctrl;let result=null;
   try{if(tmdbClient){tmdbSeriesTried.add(key);try{result=await tmdbClient.series(override||group.title,{signal:ctrl.signal});}catch{}}if(!result&&!ctrl.signal.aborted)result=await fetchSeriesMetadata(group.title,{override,signal:ctrl.signal});}catch{}
   if(seriesMetaAbort===ctrl)seriesMetaAbort=null;if(version!==seriesMetaVersion||stamp!==epoch||ctrl.signal.aborted)continue;
   if(result){seriesMetas.set(key,result);if(remembered)void cacheWrite(key,result);}else if(!seriesMetas.has(key))seriesMetas.set(key,null);
   if(override&&!result)toast('No encontramos una ficha que coincida. Intenta con el enlace de TVmaze o IMDb.');
  }
  if(!videoItem&&version===seriesMetaVersion&&stamp===epoch&&canBrowse()){if(homeScreen&&!query.trim()){for(const item of resumeItems().filter(i=>i.kind==='series'&&episodeInfo(i).group===group.group))paintResumeArtwork(item);}else if(section==='series'&&!query.trim())renderSeries();}
 }}finally{seriesMetaRunning=false;if(seriesMetaQueue.size&&namespace)void runSeriesMeta();}
}
function seriesCount(n){return n+' '+(n===1?'serie':'series');}
function episodesCount(n){return n+' '+(n===1?'episodio':'episodios');}
function seasonCount(n){return n+' '+(n===1?'temporada':'temporadas');}
function seriesTitle(g){return seriesMetaFor(g.group)?.source==='tmdb'?seriesMetaFor(g.group).title||seriesIdentity(g.title).name:seriesIdentity(g.title).name||g.title;}
function seriesPoster(g,large=false){
 const m=seriesMetaFor(g.group),url=safeSeriesImage(large?m?.posterLarge||m?.poster:m?.poster);const [bg,fg]=palette(g.group);
 return '<div class="show-poster" style="--poster-bg:'+esc(bg)+';--poster-fg:'+esc(fg)+'"><span class="show-poster-fallback"><span aria-hidden="true">▣</span><strong>'+esc(seriesTitle(g))+'</strong></span>'+(url?'<img src="'+esc(url)+'" alt="Portada de '+esc(seriesTitle(g))+'" loading="'+(large?'eager':'lazy')+'" referrerpolicy="no-referrer">':'')+'</div>';
}
function seriesCard(g){const m=seriesMetaFor(g.group),year=m?.year||seriesIdentity(g.title).year;return '<article class="show-card"><button class="show-open" data-series="'+esc(g.group)+'" aria-label="Abrir '+esc(seriesTitle(g))+'">'+seriesPoster(g)+'<div class="show-card-text"><strong>'+esc(seriesTitle(g))+'</strong><small>'+esc([year,seasonCount(g.seasons.size)].filter(Boolean).join(' · '))+'</small><small>'+episodesCount(g.count)+'</small></div></button></article>';}
function seriesChoice(g){
 const entries=[...g.seasons.values()].flat(),latest=entries.filter(({item})=>inProgress(item)||watched(item)).sort((a,b)=>(state[b.item.id]?.videoUpdatedAt||0)-(state[a.item.id]?.videoUpdatedAt||0))[0];
 if(!latest)return {entry:entries[0],label:'Reproducir'};
 if(inProgress(latest.item))return {entry:latest,label:'Reanudar'};
 const following=entries.slice(entries.indexOf(latest)+1).find(({item})=>!watched(item));
 if(following)return {entry:following,label:'Continuar'};
 const unwatched=entries.find(({item})=>!watched(item));
 return unwatched?{entry:unwatched,label:'Continuar'}:{entry:entries[0],label:'Volver a ver'};
}
function seriesHero(g){
 const m=seriesMetaFor(g.group),year=m?.year||seriesIdentity(g.title).year,poster=safeSeriesImage(m?.posterLarge||m?.poster),backdrop=safeSeriesImage(m?.backdrop),link=safeSeriesLink(m?.link);
 const extra=cineFor('tv',m),{entry,label}=seriesChoice(g),item=entry?.item,summary=String(m?.summary||'').slice(0,420),wiki=/^https:\/\/(?:es|en)\.wikipedia\.org\/\?curid=\d+$/.test(m?.wiki||'')?m.wiki:'';
 const subtitle=entry?'T'+entry.season+(entry.episode===null?'':' · E'+String(entry.episode).padStart(2,'0'))+' · '+(officialEpisode(entry.item)?.title||entry.title):'';
 const fallback=item&&(episodePreviewMap.get(previewKey(item))||item.thumbnail)||'';
 return '<div class="feature-stage feature-series">'+featureArt(backdrop||poster||fallback,extra?.logo&&backdrop?'':poster)+'<div class="feature-copy"><span class="feature-type">Serie</span>'+featureTitle(seriesTitle(g),extra)+'<p class="feature-meta">'+esc([year,seasonCount(g.seasons.size),episodesCount(g.count),extra?.rating?'TMDB '+Number(extra.rating).toFixed(1)+'/10':'',...(m?.genres||[])].filter(Boolean).join(' · '))+'</p>'+(item?featureProgress(item)+'<div class="feature-actions"><button class="feature-play" data-hero-play="'+esc(item.id)+'">'+playGlyph()+esc(label)+'</button>'+trailerLink(extra)+'</div><p class="feature-episode">'+esc(subtitle)+'</p>':'')+'</div></div><div class="feature-details">'+autoNextToggle('seriesAutoNext')+(summary?'<p>'+esc(summary)+(m?.summaryLanguage==='en'?' <small>(inglés)</small>':'')+'</p>':'')+'<div class="feature-attribution">'+(link?'<a href="'+esc(link)+'" target="_blank" rel="noopener noreferrer">Ficha: '+(m?.source==='tmdb'?'TMDB':'TVmaze')+' ↗</a>':'')+(wiki?'<a href="'+esc(wiki)+'" target="_blank" rel="noopener noreferrer">Wikipedia ↗</a>':'')+'<button id="seriesLookupBtn" class="text-btn" type="button">'+(link?'Cambiar ficha':'Buscar portada')+'</button></div>'+cinemaSupplement(extra,'tv',m?.tmdbId,poster)+'</div>';
}
function openSeries(group){const g=groupEpisodes(mediaSections.series).find(x=>x.group===group);if(!g)return;rememberNavigation();homeScreen=false;section='series';stopEpisodePreviews();selectedSeries=g.group;const seasons=[...g.seasons.keys()],filtering=!query.trim()&&(mediaOnlyFavorites||mediaOnlyWatching);selectedSeason=(filtering?seasons.find(n=>g.seasons.get(n).some(({item})=>(!mediaOnlyFavorites||state[item.id]?.favorite)&&(!mediaOnlyWatching||inProgress(item)))):null)??seasons[0]??null;if(!filtering)mediaOnlyFavorites=mediaOnlyWatching=false;query='';$('search').value='';$('clearSearch').hidden=true;mediaLimit=48;render();$('seriesDetail').scrollIntoView?.({block:'start',behavior:'smooth'});addNavigation('series');}
function backToSeries(){if(navCurrent?.layer==='series'){navBack();return;}stopEpisodePreviews();selectedSeries='';selectedSeason=null;query='';$('search').value='';$('clearSearch').hidden=true;mediaOnlyFavorites=mediaOnlyWatching=false;mediaLimit=48;render();}
$('seriesBack').onclick=backToSeries;
$('seriesSeasonSelect').onchange=e=>{stopEpisodePreviews();selectedSeason=Number(e.target.value);mediaLimit=48;render();};
function wireSeriesHero(g){wireCinemaArt($('seriesHero'));const m=seriesMetaFor(g.group),image=$('seriesHero').querySelector?.('.feature-art img');if(image){image.onerror=()=>{const source=image.parentElement?.querySelector('source');if(source){source.remove();return;}const poster=safeSeriesImage(m?.posterLarge||m?.poster);if(poster&&image.src!==poster){image.src=poster;return;}image.remove();};}
 const toggle=$('seriesHero').querySelector?.('#seriesAutoNext');if(toggle)toggle.onchange=e=>setAutoNext(e.target.checked);$('seriesHero').onclick=e=>{const trailer=e.target.closest('[data-trailer]');if(trailer){openTrailer(trailer.dataset.trailer);return;}const play=e.target.closest('[data-hero-play]'),poster=e.target.closest('[data-cine-poster]'),related=e.target.closest('[data-series]');if(play)void openVideo(play.dataset.heroPlay);else if(poster)pickCinePoster('tv',g,poster.dataset.cinePoster);else if(related)openSeries(related.dataset.series);};const button=$('seriesHero').querySelector?.('#seriesLookupBtn');if(button)button.onclick=()=>{const value=prompt('Busca por título original o pega el enlace de la serie en TMDB, TVmaze o IMDb.',seriesMetaFor(g.group)?.originalTitle||seriesTitle(g));if(value?.trim()){queueSeriesMeta(g,value.trim());toast('Buscando la ficha…');}};}
function seriesEpisodeMarkup(entries){return '<div class="episode-list">'+entries.map(({item,episode,title})=>{const official=officialEpisode(item);title=official?.title||title;const progress=state[item.id]?.videoDuration?Math.min(100,100*(state[item.id]?.videoPosition||0)/state[item.id].videoDuration):0;return '<article class="episode-row"><button class="episode-play" data-play="'+esc(item.id)+'" aria-label="Reproducir '+esc(title)+'"><span class="episode-number">'+(episode===null?'—':String(episode).padStart(2,'0'))+'</span>'+episodeThumb(item,progress)+'<span class="episode-copy"><strong>'+esc(title)+'</strong><small>'+esc(item.format)+' · '+esc(official?.runtime?official.runtime+' min':fileDuration(item.durationMs)||fileSize(item.size))+(progress>1?' · '+Math.round(progress)+'% visto':'')+'</small>'+(official?.summary?'<span class="episode-synopsis">'+esc(official.summary)+'</span>':'')+'</span></button><button class="episode-fav" data-fav="'+esc(item.id)+'" aria-label="Favorito" aria-pressed="'+!!state[item.id]?.favorite+'">'+(state[item.id]?.favorite?'♥':'♡')+'</button><button class="episode-info" data-open="'+esc(item.id)+'" aria-label="Ficha del episodio">ⓘ</button></article>';}).join('')+'</div>';}
function renderSeries(){
 const all=groupEpisodes(mediaSections.series),g=all.find(x=>x.group===selectedSeries),folders=sectionFolders.series||[];
 if(!g){selectedSeries='';selectedSeason=null;}
 $('mediaHeading').textContent='Series'+(mediaOnlyWatching?' en curso':'');$('mediaSubtitle').textContent=g?'Explora sus temporadas y episodios.':'Tu colección de series en Google Drive.';$('mediaToolbar').hidden=true;$('mediaFavoritesLabel').hidden=false;$('mediaFavorites').checked=mediaOnlyFavorites;$('seriesDetail').hidden=!g;$('mediaSync').textContent=syncLabel();
 let count=0,more=false,filtered=!!query||!!mediaOnlyFavorites||!!mediaOnlyWatching;
 if(g){
  const seasons=[...g.seasons.keys()];if(!seasons.includes(selectedSeason))selectedSeason=seasons[0];
  $('seriesHero').innerHTML=seriesHero(g);bindImages($('seriesHero'));wireSeriesHero(g);
  stableOptions($('seriesSeasonSelect'),seasons.map(n=>'<option value="'+n+'">Temporada '+n+' · '+episodesCount(g.seasons.get(n).length)+'</option>').join(''),String(selectedSeason));
  const entries=(g.seasons.get(selectedSeason)||[]).filter(({item,title})=>(!mediaOnlyFavorites||state[item.id]?.favorite)&&(!mediaOnlyWatching||inProgress(item))&&(!query||norm(title+' '+item.fileName).includes(norm(query))));
  count=entries.length;more=count>mediaLimit;$('mediaResult').textContent='Temporada '+selectedSeason+' · '+episodesCount(count);$('mediaGrid').className='media-grid series-episodes';$('mediaGrid').innerHTML=seriesEpisodeMarkup(entries.slice(0,mediaLimit));bindImages($('mediaGrid'));for(const node of $('mediaGrid').querySelectorAll('[data-episode-thumb]')){const item=mediaById.get(node.dataset.episodeThumb),img=node.querySelector('img');if(item&&img&&safeTmdbArt(officialEpisode(item)?.still)&&!episodePreviewFailed.has('official:'+previewKey(item))){img.onerror=()=>{episodePreviewFailed.add('official:'+previewKey(item));const fallback=episodePreviewMap.get(previewKey(item))||item.thumbnail;if(fallback&&img.src!==fallback){img.src=fallback;img.onerror=()=>img.remove();}else img.remove();episodePreviewQueue.add(item.id);void runEpisodePreviews();};if(img.complete&&img.naturalWidth<2)img.onerror();}else if(img){img.onerror=()=>{img.remove();if(item){episodePreviewQueue.add(item.id);void runEpisodePreviews();}};if(img.complete&&img.naturalWidth<2)img.onerror();}}queueSeriesMeta(g);const m=seriesMetaFor(g.group),requestedSeason=selectedSeason;if(m?.tmdbId){const refresh=()=>{if(section==='series'&&selectedSeries===g.group&&!homeScreen&&!query.trim())renderSeries();};void loadCinema('tv',m.tmdbId,null,refresh);void loadCinema('tv',m.tmdbId,requestedSeason,refresh);}if(!videoItem&&!((m?.tmdbId)&&cineTasks.has(cineKey('tv',m.tmdbId,requestedSeason))))observeEpisodePreviews();
 }else{
  stopEpisodePreviews();const matches=all.filter(x=>(!query||norm(x.title).includes(norm(query))||[...x.seasons.values()].some(es=>es.some(e=>norm(e.title).includes(norm(query)))))&&((!mediaOnlyFavorites&&!mediaOnlyWatching)||[...x.seasons.values()].some(es=>es.some(({item})=>(!mediaOnlyFavorites||state[item.id]?.favorite)&&(!mediaOnlyWatching||inProgress(item))))));count=matches.length;more=count>mediaLimit;
  $('mediaResult').textContent=seriesCount(count)+' · '+episodesCount(matches.reduce((sum,x)=>sum+x.count,0))+' disponibles';$('mediaGrid').className='media-grid show-grid';const visible=matches.slice(0,mediaLimit);$('mediaGrid').innerHTML=visible.map(seriesCard).join('');bindImages($('mediaGrid'));for(const entry of visible)queueSeriesMeta(entry);
 }
 $('mediaEmpty').hidden=count>0;$('mediaMore').hidden=!more;$('mediaEmptyTitle').textContent=filtered?'No hay resultados':folders.length?'Tu colección está lista':'Carpeta no disponible';$('mediaEmptyText').textContent=filtered?'Prueba otros filtros.':folders.length?'Agrega una carpeta por serie a Series en Google Drive.':'Conecta la carpeta Media o pide acceso a esta sección.';$('mediaReset').hidden=!filtered;const link=$('mediaFolderLink');link.hidden=!!g||!folders.length||filtered;if(folders.length)link.href='https://drive.google.com/drive/folders/'+encodeURIComponent(folders[0]);
}
// Actual episode stills: one visible thumbnail at a time, never compete with playback.
function previewKey(item){return namespace+'episode-preview:'+item.id+':'+(item.modifiedTime||item.size);}
function episodeThumb(item,progress=0){const official=safeTmdbArt(officialEpisode(item)?.still),src=(!episodePreviewFailed.has('official:'+previewKey(item))?official:'')||episodePreviewMap.get(previewKey(item))||item.thumbnail||'';return '<span class="episode-thumb" data-episode-thumb="'+esc(item.id)+'">'+(src?'<img src="'+esc(src)+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'')+'<span class="episode-triangle">▶</span>'+(progress>0?'<i style="width:'+progress+'%"></i>':'')+'</span>';}
function stopEpisodePreviews(){episodePreviewObserver?.disconnect();episodePreviewObserver=null;episodePreviewQueue.clear();episodePreviewAbort?.abort();episodePreviewAbort=null;}
function clearEpisodePreviews(){stopMovieHero();movieHeroTried.clear();movieHeroBadThumbs.clear();stopEpisodePreviews();for(const url of episodePreviewMap.values())URL.revokeObjectURL(url);episodePreviewMap.clear();episodePreviewFailed.clear();}
function paintEpisodePreview(item,blob,key=previewKey(item)){
 if(!(blob instanceof Blob)||!blob.size||!namespace||key!==previewKey(item))return;let url=episodePreviewMap.get(key);
 if(!url){url=URL.createObjectURL(blob);episodePreviewMap.set(key,url);}
 if(item.kind==='series'&&selectedSeries===episodeInfo(item).group&&!videoItem&&section==='series'&&!homeScreen){
 const art=$('seriesHero').querySelector?.('.feature-art');if(art&&!art.querySelector('img')){const image=document.createElement('img');image.alt='';image.src=url;image.style.objectFit='cover';art.append(image);}
 }
 for(const node of document.querySelectorAll('[data-episode-thumb="'+item.id+'"]')){let img=node.querySelector('img');if(!img){img=document.createElement('img');img.alt='';node.prepend(img);}img.src=url;}
}
function observeEpisodePreviews(){
 episodePreviewObserver?.disconnect();episodePreviewQueue.clear();if(videoItem||pendingVideoConnection||section!=='series'||!namespace||typeof IntersectionObserver==='undefined')return;
 episodePreviewObserver=new IntersectionObserver(entries=>{for(const {isIntersecting,target} of entries){const id=target.dataset.episodeThumb;if(isIntersecting){episodePreviewQueue.add(id);}else episodePreviewQueue.delete(id);}void runEpisodePreviews();},{rootMargin:'80px'});
 for(const el of $('mediaGrid').querySelectorAll('[data-episode-thumb]'))episodePreviewObserver.observe(el);
}
async function runEpisodePreviews(){
 if(episodePreviewRunning||videoItem||pendingVideoConnection||section!=='series')return;episodePreviewRunning=true;
 try{while(episodePreviewQueue.size&&!videoItem&&section==='series'&&namespace){
  const id=episodePreviewQueue.values().next().value;episodePreviewQueue.delete(id);const item=mediaById.get(id);if(!item||item.kind!=='series'||masterReader(item))continue;
  const key=previewKey(item),stamp=epoch,originalNamespace=namespace;if(episodePreviewMap.has(key)||(safeTmdbArt(officialEpisode(item)?.still)&&!episodePreviewFailed.has('official:'+key)))continue;
  const cached=remembered?await cacheRead(key):null;if(stamp!==epoch||videoItem||section!=='series'||namespace!==originalNamespace)break;
  if(cached instanceof Blob){paintEpisodePreview(item,cached,key);continue;}
  if(!connected()||episodePreviewFailed.has(key)||!item.size)continue;
  const node=$('mediaGrid').querySelector?.('[data-episode-thumb="'+id+'"]');const img=node?.querySelector('img');
  if(item.thumbnail&&img&&!img.complete){img.addEventListener('error',()=>{if(section==='series'&&!videoItem){episodePreviewQueue.add(id);void runEpisodePreviews();}},{once:true});continue;}
  if(item.thumbnail&&img?.naturalWidth>2)continue;
  const ctrl=new AbortController();episodePreviewAbort=ctrl;const timer=setTimeout(()=>ctrl.abort(),16000);
  try{const blob=await createEpisodeThumbnail({item,signal:ctrl.signal,getToken:()=>stamp===epoch&&connected()&&!videoItem&&mediaById.has(id)?token:'',onUnauthorized:()=>{if(stamp===epoch)expireConnection();}});
   if(!ctrl.signal.aborted&&stamp===epoch&&!videoItem&&mediaById.has(id)){if(blob){paintEpisodePreview(item,blob,key);if(remembered)void cacheWrite(key,blob);}else episodePreviewFailed.add(key);}
  }catch{if(!ctrl.signal.aborted&&stamp===epoch)episodePreviewFailed.add(key);}
  finally{clearTimeout(timer);if(episodePreviewAbort===ctrl)episodePreviewAbort=null;}
 }}finally{episodePreviewRunning=false;if(episodePreviewQueue.size&&!videoItem&&section==='series')void runEpisodePreviews();}
}
function saveVideoProgress(force=false,completed=false){if(!videoItem||!videoEngine||!namespace||(!force&&Date.now()-videoSaveAt<10000))return;videoSaveAt=Date.now();const duration=videoEngine.duration,position=videoEngine.position;if(!Number.isFinite(duration)||duration<=0)return;state[videoItem.id]={...state[videoItem.id],videoPosition:completed?duration:position,videoDuration:duration,videoUpdatedAt:Date.now()};saveState();}
function videoOpen(){return !$('videoPlayer').hidden&&!!videoItem;}
function stopVideoEngine(completed=false){saveVideoProgress(true,completed);$('videoNextPrompt').hidden=true;videoVersion++;videoAbort?.abort();videoAbort=null;const old=videoEngine;videoEngine=null;old?.dispose();clearTimeout(videoChromeTimer);videoPlaying=videoLoading=false;}
function unlockVideoOrientation(){if(videoOrientationLocked){try{screen.orientation?.unlock?.();}catch{}videoOrientationLocked=false;}}
function closeVideo(){
 cancelPendingVideoConnection();screenKeeper.setActive(false);resetBrightnessGesture();stopVideoEngine();videoItem=videoFollowing=null;const d=$('videoPlayer');d.hidden=true;$('appShell').inert=false;$('login').inert=false;document.body?.classList.remove('cinema-open');if(videoAudio){void videoAudio.close().catch(()=>{});videoAudio=null;}
 if(document.fullscreenElement===d)void document.exitFullscreen?.().catch(()=>{});unlockVideoOrientation();$('videoEpisodesPanel').hidden=true;$('videoEpisodeBackdrop').hidden=true;$('videoEpisodesBtn').setAttribute('aria-expanded','false');resetVideoSettings();
 if(videoReturnFocus){try{videoReturnFocus.focus?.({preventScroll:true});}catch{}videoReturnFocus=null;}musicUI?.refresh();
}
function backToCatalog(){if(navCurrent?.layer==='video'){navBack();return;}closeVideo();if(canBrowse())render();}
function seriesNeighbors(item){if(item.kind!=='series')return [];const list=mediaSections.series.filter(x=>x.group===item.group).sort(compareEpisodes),i=list.findIndex(x=>x.id===item.id);return i<0?[]:[list[i-1],list[i+1]];}
function renderEpisodePanel(item,season=episodeInfo(item).season){
 if(item.kind!=='series'){$('videoEpisodeList').innerHTML='';return;}
 const [g]=groupEpisodes(mediaSections.series.filter(x=>x.group===item.group));if(!g)return;
 const seasons=[...g.seasons.keys()];playerSeason=seasons.includes(Number(season))?Number(season):seasons[0];const episodes=g.seasons.get(playerSeason)||[];
 $('videoSeasonSelect').innerHTML=seasons.map(n=>'<option value="'+n+'">Temporada '+n+' · '+episodesCount(g.seasons.get(n).length)+'</option>').join('');$('videoSeasonSelect').value=String(playerSeason);
 $('videoEpisodesSeries').textContent=seriesTitle(g);$('videoEpisodeList').innerHTML=episodes.map(({item:ep,episode,title})=>{title=officialEpisode(ep)?.title||title;
 const current=ep.id===item.id,progress=state[ep.id]?.videoDuration?Math.min(100,100*(state[ep.id]?.videoPosition||0)/state[ep.id].videoDuration):0;
 return '<button class="cinema-episode-choice" data-video-episode="'+esc(ep.id)+'" aria-current="'+current+'"><span class="cinema-episode-num">'+(episode===null?'—':String(episode).padStart(2,'0'))+'</span>'+episodeThumb(ep,progress)+'<span><strong>'+esc(title)+'</strong><small>'+(current?'En reproducción':esc(fileDuration(ep.durationMs)||ep.format))+'</small></span></button>';
 }).join('');bindImages($('videoEpisodeList'));
}
function toggleEpisodePanel(open){if(open)resetVideoSettings();if(!videoItem||videoItem.kind!=='series')open=false;$('videoEpisodesPanel').hidden=!open;$('videoEpisodeBackdrop').hidden=!open;$('videoEpisodesBtn').setAttribute('aria-expanded',String(open));showVideoChrome();if(open){renderEpisodePanel(videoItem);$('videoEpisodesClose').focus?.({preventScroll:true});$('videoEpisodeList').querySelector?.('[aria-current="true"]')?.scrollIntoView?.({block:'nearest'});}else if(videoOpen())$('videoEpisodesBtn').focus?.({preventScroll:true});}
function resetVideoSettings(){$('videoSettingsPanel').hidden=true;$('videoSettingsBackdrop').hidden=true;$('videoSettingsBtn').setAttribute('aria-expanded','false');}
function toggleVideoSettings(open){if(!videoOpen())return;if(open){$('videoEpisodesPanel').hidden=true;$('videoEpisodeBackdrop').hidden=true;$('videoEpisodesBtn').setAttribute('aria-expanded','false');}$('videoSettingsPanel').hidden=!open;$('videoSettingsBackdrop').hidden=!open;$('videoSettingsBtn').setAttribute('aria-expanded',String(open));showVideoChrome();(open?$('videoSettingsClose'):$('videoSettingsBtn')).focus?.({preventScroll:true});}
function setVideoBrightness(value,{feedback=false,save=false}={}){
 videoBrightness=normalizeBrightness(value);
 $('videoStage').style.setProperty('--video-brightness',String(videoBrightness/100));
 $('videoBrightnessSlider').value=String(videoBrightness);
 $('videoBrightnessValue').textContent=videoBrightness+'%';
 $('videoBrightnessHudValue').textContent=videoBrightness+'%';
 $('videoBrightnessFill').style.height=((videoBrightness-BRIGHTNESS_MIN)/(BRIGHTNESS_MAX-BRIGHTNESS_MIN)*100)+'%';
 if(save)writeLocal(VIDEO_BRIGHTNESS_KEY,String(videoBrightness));
 if(feedback){clearTimeout(brightnessTimer);$('videoBrightnessHud').hidden=false;brightnessTimer=setTimeout(()=>$('videoBrightnessHud').hidden=true,1050);}
}
function resetBrightnessGesture(){
 if(brightnessGesture?.drag)writeLocal(VIDEO_BRIGHTNESS_KEY,String(videoBrightness));
 brightnessGesture=null;suppressStageClickUntil=0;clearTimeout(brightnessTimer);$('videoBrightnessHud').hidden=true;
}
function brightnessPointerDown(e){
 if(!videoOpen()||e.isPrimary===false||(e.pointerType==='mouse'&&e.button!==0)||!$('videoIntro').hidden||!$('videoSettingsPanel').hidden||!$('videoEpisodesPanel').hidden||videoScrubbing)return;
 suppressStageClickUntil=0;
 brightnessGesture={id:e.pointerId,x:e.clientX,y:e.clientY,lastY:e.clientY,raw:videoBrightness,height:$('videoStage').clientHeight||400,drag:false,ignore:false};
 // Capture immediately, before the finger enters a control or leaves the canvas.
 try{$('videoStage').setPointerCapture?.(e.pointerId);}catch{}
}
function brightnessPointerMove(e){
 const g=brightnessGesture;if(!g||g.id!==e.pointerId){if(e.pointerType==='mouse')showVideoChrome();return;}if(g.ignore)return;
 const dx=e.clientX-g.x,dy=e.clientY-g.y;
 if(!g.drag){if(Math.max(Math.abs(dx),Math.abs(dy))<12)return;if(Math.abs(dy)<=Math.abs(dx)*1.1){g.ignore=true;return;}g.drag=true;}
 e.preventDefault?.();
 g.raw=brightnessAfterMovement(g.raw,e.clientY-g.lastY,g.height);g.lastY=e.clientY;
 setVideoBrightness(g.raw,{feedback:true});
}
function brightnessPointerEnd(e){
 // Transferring implicit capture from the canvas to its parent bubbles a
 // lostpointercapture event from the canvas; that is NOT the end of the drag.
 if(e.type==='lostpointercapture'&&e.target!==$('videoStage'))return;
 const g=brightnessGesture;if(!g||g.id!==e.pointerId)return;
 brightnessGesture=null;
 if(g.drag||g.ignore){suppressStageClickUntil=Date.now()+400;if(g.drag)writeLocal(VIDEO_BRIGHTNESS_KEY,String(videoBrightness));e.preventDefault?.();}
}
function setVideoAspect(value){videoAspect=normalizeAspect(value);$('videoStage').dataset.fit=videoAspect;$('videoAspectSelect').value=videoAspect;}
function showVideoQuality({mode,original,current}){$('videoQualitySelect').value=mode;$('videoResolutionInfo').textContent='Archivo original: '+original.width+' × '+original.height+' px\nImagen mostrada: '+current.width+' × '+current.height+' px'+(original.width===current.width&&original.height===current.height?' · máxima disponible':'')+' · El archivo descargado mantiene su resolución original.';}
function hideVideoChrome(){if(!videoPlaying||videoLoading||!$('videoEpisodesPanel').hidden||!$('videoSettingsPanel').hidden||videoScrubbing)return;$('videoChrome').classList.add('cinema-controls-hidden');$('videoChrome').inert=true;}
function showVideoChrome(){clearTimeout(videoChromeTimer);if(!$('videoIntro').hidden){$('videoChrome').inert=true;return;}$('videoChrome').classList.remove('cinema-controls-hidden');$('videoChrome').inert=false;if(videoPlaying&&!videoLoading&&$('videoEpisodesPanel').hidden&&$('videoSettingsPanel').hidden)videoChromeTimer=setTimeout(hideVideoChrome,3000);}
function showVideoStatus(message){$('videoStatus').textContent=message;if(videoLoading)$('videoLoadingText').textContent=message;}
function setVideoLoading(loading,message){videoLoading=loading;$('videoLoading').hidden=!loading;$('videoPlayer').classList.toggle('is-loading',loading);if(message)showVideoStatus(message);if(loading)showVideoChrome();}
// The studio intro is a separate public asset. Prepare the private film in parallel.
let finishVideoIntro=null,videoInterrupted=false;
function playVideoIntro(signal){
 const overlay=$('videoIntro'),media=$('videoIntroMedia'),player=$('videoPlayer');
 if(signal.aborted||typeof media.play!=='function')return Promise.resolve();
 return new Promise(resolve=>{
  let finished=false,timer;
  const finish=()=>{if(finished)return;finished=true;clearTimeout(timer);signal.removeEventListener('abort',finish);media.onended=media.onerror=null;
   try{media.pause();media.removeAttribute('src');media.load?.();}catch{}
   overlay.hidden=true;player.classList.remove('is-intro');if(finishVideoIntro===finish)finishVideoIntro=null;
   if(!signal.aborted&&videoOpen()){showVideoChrome();$('videoClose').focus?.({preventScroll:true});}resolve();
  };
  finishVideoIntro=finish;signal.addEventListener('abort',finish,{once:true});media.onended=media.onerror=finish;
  overlay.hidden=false;player.classList.add('is-intro');$('videoChrome').inert=true;$('videoIntroSkip').focus?.({preventScroll:true});
  timer=setTimeout(finish,13000);
  try{media.volume=Math.max(0,Math.min(1,Number($('videoVolume').value)||0));media.src='./intro.mp4?v=20261222-brand1';Promise.resolve(media.play()).catch(finish);}catch{finish();}
 });
}
let lastFrameCapture=-1;
function captureEpisodeFrame(){if(!videoItem||!['series','movies'].includes(videoItem.kind)||lastFrameCapture===videoVersion||episodePreviewMap.has(previewKey(videoItem))||!connected()||!videoEngine||videoEngine.position<1)return;
 const item=videoItem,key=previewKey(item),stamp=epoch;lastFrameCapture=videoVersion;
 try{const native=$('videoNative'),src=native.hidden?$('videoCanvas'):native,c=document.createElement('canvas'),width=src.videoWidth||src.width,height=src.videoHeight||src.height;if(!width||!height){lastFrameCapture=-1;return;}c.width=320;c.height=Math.round(320*height/width);c.getContext('2d').drawImage(src,0,0,c.width,c.height);c.toBlob(blob=>{if(blob&&stamp===epoch&&key===previewKey(item)&&mediaById.has(item.id)){paintEpisodePreview(item,blob,key);if(remembered)void cacheWrite(key,blob);paintResumeArtwork(item);}},'image/jpeg',.77);}catch{}
}
function showPlayerMode(mode){
 const native=mode==='native'||mode==='legacy';$('videoModeInfo').textContent=mode==='legacy'?'Compatibilidad de formatos antiguos · conversión local (hasta 720p)':native?'Nativo · audio y vídeo integrados':'Compatible · sincronización personalizada';
 for(const option of Array.from($('videoQualitySelect').options||[]))if(['1080','original'].includes(option.value))option.disabled=mode==='legacy';
 $('videoEngineMode').disabled=mode==='legacy';$('videoLegacyLicense').hidden=mode!=='legacy';
 $('videoAudioDelay').disabled=native;$('videoAudioDelayReset').disabled=native;$('videoAudioDelayRow').hidden=native;$('videoAudioDelayReset').hidden=native;
}
function showAudioDelay(value){
 const delay=normalizeAudioDelay(value);$('videoAudioDelay').value=String(delay);$('videoAudioDelayValue').textContent=(delay>0?'+':'')+delay+' ms';
}
function updateNextEpisodePrompt(data){
 const next=videoFollowing,remaining=data.duration-data.position;
 const visible=!!next&&Number.isFinite(remaining)&&data.duration>0&&data.position>0&&remaining<=30&&remaining>=0&&!data.loading&&$('videoIntro').hidden;
 const button=$('videoNextPrompt');button.hidden=!visible;
 if(visible){button.dataset.next=next.id;const info=episodeInfo(next);const label='T'+info.season+(info.episode===null?'':' · E'+String(info.episode).padStart(2,'0'));if($('videoNextPromptLabel').textContent!==label)$('videoNextPromptLabel').textContent=label;}
 else delete button.dataset.next;
}
function showVideoUpdate(data){
 const buffered=data.sync,bufferLabel=$('videoBufferInfo'),reserve=data.buffer;
 const native=buffered?.mode==='native',ahead=native?buffered?.renderedAheadMs:buffered?.readAheadBytes;
 if(reserve&&(reserve.anchored||reserve.paused)){
  const seconds=reserve.kind==='seconds',scale=seconds?1:1048576,unit=seconds?' s':' MB';
  const loaded=(Math.max(0,reserve.loaded)/scale).toFixed(1),target=(Math.max(0,reserve.target)/scale).toFixed(1);
  bufferLabel.hidden=false;
  bufferLabel.textContent=(seconds?'Búfer: ':'Precarga de red: ')+loaded+(reserve.paused&&reserve.target>0?' / '+target:'')+unit+(reserve.paused&&reserve.target>0&&reserve.loaded>=reserve.target-(seconds ? .05 : 0)?' · lista':'');
 }else{
  bufferLabel.hidden=!Number.isFinite(ahead)||ahead<0;
  bufferLabel.textContent=bufferLabel.hidden?'':native?'Búfer: '+(ahead/1000).toFixed(1)+' s':'Precarga de red: '+(ahead/1048576).toFixed(1)+' MB';
 }
 if(data.sync){const d=data.sync;$('videoSyncReport').textContent=[
  'Motor: '+(d.mode==='native'?'Nativo':'Compatible'),'Vídeo: '+d.videoCodec+' · '+d.quality,'Audio: '+d.audioCodec,'Posición: '+d.position.toFixed(2)+' s','Fotograma: '+(d.frameTime===null?'—':d.frameTime.toFixed(3)+' s'),
  'Atraso de imagen medido: '+d.lagMs+' ms',d.mode==='native'?'Búfer de reproducción: '+d.renderedAheadMs+' ms':'Latencia de salida: '+d.latencyMs+' ms · audio en cola: '+d.renderedAheadMs+' ms · precarga de red: '+((d.readAheadBytes||0)/1048576).toFixed(1)+' MB','Fotogramas omitidos: '+d.droppedFrames,'Recuperaciones: '+d.recoveries,'Ajuste de audio: '+(d.mode==='native'?'motor nativo':videoAudioDelay+' ms')
 ].join('\n');}
 const loading=data.loading||(!videoEngine&&!data.playing),changed=videoPlaying!==data.playing||videoLoading!==loading;videoPlaying=data.playing;setVideoLoading(loading);
 $('videoPlay').textContent=data.loading?'×':data.playing?'❚❚':'▶';$('videoPlay').setAttribute('aria-label',data.loading?'Cancelar carga':data.playing?'Pausar':'Reproducir');$('videoSeek').max=data.duration||1;if(!videoScrubbing)$('videoSeek').value=data.position;$('videoTime').textContent=fileDuration(data.position*1000||1)+' / '+fileDuration(data.duration*1000||1);
 updateNextEpisodePrompt(data);if(changed)showVideoChrome();if(data.playing)captureEpisodeFrame();saveVideoProgress();
}
// The connection dialog lives above movie details, and has its own history entry.
function cancelPendingVideoConnection(){
 const job=pendingVideoConnection;if(!job)return;
 pendingVideoConnection=null;clearTimeout(job.hintTimer);if($('videoConnect').open)$('videoConnect').close();
 if(videoAudio===job.audio&&!videoOpen()&&videoAudio){void videoAudio.close().catch(()=>{});videoAudio=null;}
}
function dismissVideoConnection(){cancelPendingVideoConnection();if(navCurrent?.layer==='video-connect')navBack();}
$('videoConnectCancel').onclick=dismissVideoConnection;
$('videoConnect').addEventListener('cancel',e=>{e.preventDefault();dismissVideoConnection();});
function connectForVideo(item,options){
 if(pendingVideoConnection)return;
 stopMovieHero();stopResumeArt();stopEpisodePreviews();
 rememberNavigation();addNavigation('video-connect',item.id);
 const dialog=$('videoConnect'),job={audio:videoAudio,hintTimer:null,failed:false};pendingVideoConnection=job;
 const info=item.kind==='series'?episodeInfo(item):null;
 $('videoConnectTitle').textContent=info?info.seriesTitle+' · '+info.title:item.title;
 $('videoConnectStatus').textContent='Conectando con Google…';$('videoConnectSpinner').hidden=false;$('videoConnectHint').hidden=true;$('videoConnectCancel').textContent='Cancelar';dialog.showModal();
 job.hintTimer=setTimeout(()=>{if(pendingVideoConnection===job)$('videoConnectHint').hidden=false;},12000);
 requestConnection({forPlayback:true,
  onProgress:message=>{if(pendingVideoConnection===job)$('videoConnectStatus').textContent=message;},
  onFailure:message=>{
   if(pendingVideoConnection!==job)return false;
   job.failed=true;clearTimeout(job.hintTimer);
   if(videoAudio===job.audio&&!videoOpen()&&videoAudio){void videoAudio.close().catch(()=>{});videoAudio=null;}
   $('videoConnectSpinner').hidden=true;$('videoConnectHint').hidden=true;$('videoConnectStatus').textContent=message;$('videoConnectCancel').textContent='Cerrar';return true;
  },
  afterConnect:()=>{
   if(pendingVideoConnection!==job||job.failed||!connected()||!mediaById.has(item.id))return false;
   pendingVideoConnection=null;clearTimeout(job.hintTimer);dialog.close();
   void openVideo(item.id,job.audio,options);return true;
  }
 });
}
async function openVideo(id,preparedAudio=null,{restart=false,skipCredits=false}={}){
 const item=mediaById.get(id);if(!item||!['series','movies'].includes(item.kind)||pendingVideoConnection)return;if(authBusy){toast('Espera a Google.');return;}musicUI?.pauseForVideo();musicUI?.stopMetadata();
 // Unlock Web Audio synchronously on the very first episode tap, BEFORE any asynchronous metadata/decoder loading.
 videoAudio=primeAudioContext(preparedAudio||videoAudio);
 if(!connected()){connectForVideo(item,{restart,skipCredits});return;}
 const first=!videoOpen();if(first){rememberNavigation();videoReturnFocus=document.activeElement;}
 stopMovieHero();stopResumeArt();stopEpisodePreviews();resetBrightnessGesture();stopVideoEngine(skipCredits);videoInterrupted=false;const v=videoVersion,stamp=epoch;videoItem=item;videoSaveAt=Date.now();videoAbort=new AbortController();const signal=videoAbort.signal,d=$('videoPlayer');if($('detail').open)$('detail').close();
 const info=item.kind==='series'?episodeInfo(item):null;if(info&&section==='series'){selectedSeries=info.group;selectedSeason=info.season;}$('videoSeriesTitle').textContent=info?info.seriesTitle:'';$('videoSeriesTitle').hidden=!info;$('videoTitle').textContent=info?('T'+info.season+(info.episode===null?'':' · E'+String(info.episode).padStart(2,'0'))+' · '+(officialEpisode(item)?.title||info.title)):item.kind==='movies'?movieTitle(item):item.title;
 $('videoEpisodesBtn').hidden=!info;$('videoEpisodesPanel').hidden=true;$('videoEpisodeBackdrop').hidden=true;$('videoEpisodesBtn').setAttribute('aria-expanded','false');$('videoPlay').textContent='▶';$('videoPlay').setAttribute('aria-label','Reproducir');for(const key of ['videoPlay','videoSeek','videoBack','videoForward'])$(key).disabled=true;
 resetVideoSettings();$('videoNative').hidden=true;$('videoCanvas').hidden=false;$('videoEngineMode').value=videoEnginePreference;showPlayerMode('compatible');setVideoBrightness(videoBrightness);showAudioDelay(videoAudioDelay);$('videoSyncReport').textContent='Reproduce unos segundos para medir.';$('videoBufferInfo').hidden=true;$('videoBufferInfo').textContent='';$('videoAutoNextRow').hidden=!info;$('videoAutoNext').checked=autoNext;setVideoAspect(videoAspect);$('videoQualitySelect').value=videoQuality;$('videoQualitySelect').disabled=true;$('videoResolutionInfo').textContent='Detectando resolución…';$('videoTrack').hidden=true;$('videoTrackSelect').replaceChildren();$('videoTime').textContent='00:00 / —';videoScrubbing=false;$('videoSeek').value=0;$('videoCanvas').width=640;$('videoCanvas').height=360;$('videoOriginal').href=driveLink(item);
 const [prev,next]=seriesNeighbors(item);videoFollowing=next;$('videoPrev').hidden=!prev;$('videoNext').hidden=!next;$('videoPrev').onclick=()=>prev&&openVideo(prev.id);$('videoNext').onclick=()=>next&&openVideo(next.id);
 d.hidden=false;screenKeeper.setActive(true);if(first)addNavigation('video',id,navCurrent?.layer==='video-connect');else if(navCurrent?.layer==='video')navCurrent.id=id;const returnFrame=navFrames.get(navCurrent?.parent);if(info&&returnFrame?.layer==='series'&&returnFrame.screen.selectedSeries===info.group)returnFrame.screen.selectedSeason=info.season;$('appShell').inert=true;$('login').inert=true;document.body?.classList.add('cinema-open');setVideoLoading(true,'Preparando '+(info?'episodio':'vídeo')+'…');$('videoClose').focus?.({preventScroll:true});
 const live=()=>v===videoVersion&&stamp===epoch&&videoOpen()&&!signal.aborted;
 const progress=state[id],startAt=restart||watched(item)?0:(progress?.videoPosition||0),atStart=startAt<=1;
 const introDone=atStart?playVideoIntro(signal):Promise.resolve();
 try{
  const engine=await createVideoPlayer({item,canvas:$('videoCanvas'),nativeElement:$('videoNative'),preferNative:videoEnginePreference!=='compatible',onMode:mode=>{if(live())showPlayerMode(mode)},signal,quality:videoQuality,onQuality:data=>{if(live())showVideoQuality(data)},startAt,audioContext:videoAudio,audioDelay:videoAudioDelay,getToken:()=>live()&&connected()&&mediaById.has(id)?token:'',onUnauthorized:()=>{if(live())expireConnection('Google necesita renovar el permiso de reproducción.');},onUpdate:data=>{if(live())showVideoUpdate(data)},onStatus:s=>{if(live())showVideoStatus(s)},onEnded:()=>{if(!live())return;saveVideoProgress(true);showVideoChrome();const following=seriesNeighbors(item)[1];if(autoNext&&following&&connected()&&!document.hidden){void openVideo(following.id,videoAudio);}},onError:s=>{if(live()){setVideoLoading(false,s);showVideoChrome();}},onTracks:(tracks,selected)=>{if(!live())return;$('videoTrack').hidden=!tracks.length;$('videoTrackSelect').disabled=tracks.filter(t=>t.supported).length<2;$('videoTrackSelect').innerHTML=tracks.map(t=>'<option value="'+t.index+'" '+(t.supported?'':'disabled')+'>'+esc(t.label)+(t.supported?'':' (no compatible)')+'</option>').join('');$('videoTrackSelect').value=selected;}});
  if(!live()){engine.dispose();return;}videoEngine=engine;await introDone;if(!live())return;$('videoQualitySelect').disabled=false;engine.setVolume($('videoVolume').value);for(const key of ['videoPlay','videoSeek','videoBack','videoForward'])$(key).disabled=false;
  // Playback begins after preparation and the optional intro; the original file is unchanged.
  if(videoInterrupted){setVideoLoading(false,'En pausa · pulsa reproducir para continuar');showVideoChrome();}else void engine.play();
 }catch(err){if(live()){finishVideoIntro?.();setVideoLoading(false,'No se pudo preparar el vídeo: '+err.message+' · toca reproducir para reintentar.');$('videoPlay').disabled=false;showVideoChrome();}}
}
function toggleVideoPlay(){if(!videoEngine){if(videoItem&&!videoLoading)void openVideo(videoItem.id);return;}if(videoEngine.playing){videoEngine.pause();saveVideoProgress(true);}else{videoInterrupted=false;primeAudioContext(videoAudio);void videoEngine.play();}showVideoChrome();}
$('videoPlay').onclick=toggleVideoPlay;$('videoClose').onclick=backToCatalog;$('videoIntroSkip').onclick=()=>finishVideoIntro?.();$('videoIntroClose').onclick=backToCatalog;
$('videoStage').onclick=()=>{if(!$('videoSettingsPanel').hidden){toggleVideoSettings(false);return;}if(!$('videoEpisodesPanel').hidden){toggleEpisodePanel(false);return;}if(Date.now()<suppressStageClickUntil){suppressStageClickUntil=0;return;}if($('videoChrome').inert)showVideoChrome();else if(videoPlaying)hideVideoChrome();else showVideoChrome();};
$('videoStage').onpointerdown=brightnessPointerDown;
$('videoStage').onpointermove=brightnessPointerMove;
$('videoStage').onpointerup=brightnessPointerEnd;
$('videoStage').onpointercancel=brightnessPointerEnd;
$('videoStage').onlostpointercapture=brightnessPointerEnd;
$('videoStage').onwheel=e=>{if(!videoOpen()||!$('videoIntro').hidden||!$('videoEpisodesPanel').hidden||!$('videoSettingsPanel').hidden||videoScrubbing)return;e.preventDefault?.();const pixels=e.deltaMode===1?e.deltaY*16:e.deltaMode===2?e.deltaY*$('videoStage').clientHeight:e.deltaY;setVideoBrightness(brightnessAfterMovement(videoBrightness,pixels,$('videoStage').clientHeight||400),{feedback:true,save:true});};
$('videoNextPrompt').onclick=()=>{const id=$('videoNextPrompt').dataset.next;if(!$('videoNextPrompt').hidden&&videoEngine&&videoItem&&videoFollowing?.id===id){$('videoNextPrompt').hidden=true;void openVideo(id,videoAudio,{skipCredits:true});}};
$('videoEngineMode').onchange=e=>{videoEnginePreference=e.target.value==='compatible'?'compatible':'auto';writeLocal(VIDEO_ENGINE_KEY,videoEnginePreference);if(!videoItem)return;if(videoEnginePreference==='auto'){videoQuality='original';writeLocal(VIDEO_QUALITY_KEY,'original');}void openVideo(videoItem.id,videoAudio);};
$('videoAudioDelay').oninput=e=>showAudioDelay(e.target.value);
$('videoAudioDelay').onchange=e=>{videoAudioDelay=normalizeAudioDelay(e.target.value);showAudioDelay(videoAudioDelay);writeLocal(VIDEO_AUDIO_DELAY_KEY,String(videoAudioDelay));void videoEngine?.setAudioDelay(videoAudioDelay);};
$('videoSyncCopy').onclick=async()=>{try{await navigator.clipboard.writeText($('videoSyncReport').textContent);toast('Diagnóstico copiado.');}catch{toast('No se pudo copiar. Puedes tomar una captura.');}};
$('videoAudioDelayReset').onclick=()=>{videoAudioDelay=0;showAudioDelay(0);writeLocal(VIDEO_AUDIO_DELAY_KEY,'0');void videoEngine?.setAudioDelay(0);};
$('videoBrightnessSlider').oninput=e=>setVideoBrightness(e.target.value,{save:true});

$('videoEpisodesBtn').onclick=()=>toggleEpisodePanel($('videoEpisodesPanel').hidden);$('videoEpisodesClose').onclick=()=>toggleEpisodePanel(false);$('videoEpisodeBackdrop').onclick=()=>toggleEpisodePanel(false);
$('videoSettingsBtn').onclick=()=>toggleVideoSettings($('videoSettingsPanel').hidden);$('videoSettingsClose').onclick=()=>toggleVideoSettings(false);$('videoSettingsBackdrop').onclick=()=>toggleVideoSettings(false);
$('videoAutoNext').onchange=e=>setAutoNext(e.target.checked);
$('videoAspectSelect').onchange=e=>{setVideoAspect(e.target.value);writeLocal(VIDEO_ASPECT_KEY,videoAspect);showVideoChrome();};
$('videoQualitySelect').onchange=e=>{if(!videoEngine)return;videoQuality=normalizeQuality(e.target.value);writeLocal(VIDEO_QUALITY_KEY,videoQuality);void videoEngine.selectQuality(videoQuality);showVideoChrome();};
$('videoSeasonSelect').onchange=e=>{if(videoItem){renderEpisodePanel(videoItem,Number(e.target.value));const list=$('videoEpisodeList');list.scrollTop=0;}};
$('videoEpisodeList').onclick=e=>{const b=e.target.closest('[data-video-episode]');if(b){const id=b.dataset.videoEpisode;if(id===videoItem?.id)toggleEpisodePanel(false);else void openVideo(id);}};
$('videoSeek').onpointerdown=()=>{videoScrubbing=true;showVideoChrome();};$('videoSeek').onpointercancel=()=>{videoScrubbing=false;showVideoChrome();};$('videoSeek').oninput=e=>{if(videoScrubbing&&videoEngine)$('videoTime').textContent=fileDuration(Number(e.target.value)*1000||1)+' / '+fileDuration(videoEngine.duration*1000||1);};$('videoSeek').onchange=e=>{videoScrubbing=false;if(videoEngine)void videoEngine.seek(Number(e.target.value));showVideoChrome();};$('videoSeek').onpointerup=()=>{videoScrubbing=false;showVideoChrome();};
$('videoBack').onclick=()=>{if(videoEngine)void videoEngine.seek(videoEngine.position-10);showVideoChrome();};$('videoForward').onclick=()=>{if(videoEngine)void videoEngine.seek(videoEngine.position+10);showVideoChrome();};
function setVideoVolume(v){const val=Math.max(0,Math.min(1,Number(v)||0));$('videoVolume').value=val;if(val>0)lastAudibleVolume=val;videoEngine?.setVolume(val);$('videoMute').textContent=val?'♪':'♪̸';$('videoMute').setAttribute('aria-label',val?'Silenciar':'Activar sonido');showVideoChrome();}
$('videoVolume').oninput=e=>setVideoVolume(e.target.value);$('videoMute').onclick=()=>setVideoVolume(Number($('videoVolume').value)>0?0:lastAudibleVolume);$('videoTrackSelect').onchange=e=>{if(videoEngine)void videoEngine.selectAudio(e.target.value);showVideoChrome();};
$('videoFullscreen').onclick=async()=>{const d=$('videoPlayer');if(!videoOpen())return;showVideoChrome();if(document.fullscreenElement===d){await document.exitFullscreen?.().catch(()=>{});unlockVideoOrientation();return;}
 try{if(!d.requestFullscreen)throw Error('No disponible');await d.requestFullscreen({navigationUI:'hide'});if(document.fullscreenElement===d&&typeof screen!=='undefined'&&screen.orientation?.lock&&matchMedia('(pointer: coarse)').matches){try{await screen.orientation.lock('landscape');if(document.fullscreenElement===d)videoOrientationLocked=true;else screen.orientation.unlock?.();}catch{}}}
 catch{showVideoStatus('Vista ampliada activa. Gira el dispositivo para ver en horizontal.');}};
document.addEventListener('fullscreenchange',()=>{const full=document.fullscreenElement===$('videoPlayer');$('videoFullscreen').textContent=full?'↙':'⛶';$('videoFullscreen').setAttribute('aria-label',full?'Salir de pantalla completa':'Pantalla completa');if(!full)unlockVideoOrientation();if(videoOpen())showVideoChrome();});
document.addEventListener('keydown',e=>{if(!videoOpen())return;if(!$('videoIntro').hidden){if(e.key==='Escape'&&!document.fullscreenElement){e.preventDefault();backToCatalog();}return;}if(e.key==='Escape'){if(!$('videoSettingsPanel').hidden){e.preventDefault();toggleVideoSettings(false);}else if(!$('videoEpisodesPanel').hidden){e.preventDefault();toggleEpisodePanel(false);}else if(!document.fullscreenElement){e.preventDefault();backToCatalog();}return;}if(e.key==='Tab'){showVideoChrome();return;}if(['INPUT','SELECT','BUTTON','A'].includes(e.target?.tagName))return;if(e.code==='Space'){e.preventDefault();toggleVideoPlay();}else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();if(videoEngine)void videoEngine.seek(videoEngine.position+(e.key==='ArrowLeft'?-10:10));showVideoChrome();}else if(e.key.toLowerCase()==='f')$('videoFullscreen').click();});
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=navBack);for(const id of ['detail','reader','manage'])$(id).addEventListener('cancel',e=>{e.preventDefault();navBack()});$('detail').addEventListener('close',()=>{if(!$('detail').open){resetBookLookup();resetMovieLookup();stopMovieHero();detailId=null;}});$('reader').addEventListener('close',()=>{if(!$('reader').open)cancelPreview()});
function scheduledSync(){if(token&&!tokenValid()){expireConnection('');return;}if(connected()&&!authBusy&&!document.hidden&&!videoItem&&!pendingVideoConnection&&!musicUI?.player.snapshot().loading){if(!publishBusy){if(Date.now()-lastSync>=SYNC_INTERVAL)refreshCatalog();else void runAutoPublisher();}runQueue();}}
document.addEventListener('visibilitychange',()=>{screenKeeper.refresh();if(!document.hidden){scheduledSync();if(section==='series'&&!homeScreen&&!query.trim()&&!videoItem)observeEpisodePreviews();}else{stopEpisodePreviews();if(videoOpen()){videoInterrupted=true;finishVideoIntro?.();}if(videoEngine){videoEngine.pause({preload:false});saveVideoProgress(true);}}});setInterval(scheduledSync,30000);
window.addEventListener('pagehide',()=>screenKeeper.setActive(false));
window.addEventListener('pageshow',()=>screenKeeper.setActive(videoOpen()));
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e});
async function install(){if(installPrompt){const p=installPrompt;installPrompt=null;await p.prompt();await p.userChoice;return}alert('Android: abre la página en Chrome, toca los tres puntos y elige Instalar aplicación o Añadir a pantalla de inicio. En iPhone: Safari → Compartir → Añadir a pantalla de inicio.')}
$('installBtn').onclick=install;$('loginInstall').onclick=install;if(navigator.serviceWorker&&isSecureContext)navigator.serviceWorker.register('./sw.js').catch(()=>{});
function authorizeMusic(signal,report){
 if(connected())return Promise.resolve();
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(new DOMException('Cancelado','AbortError'));return;}
  const abort=()=>reject(new DOMException('Cancelado','AbortError'));signal.addEventListener('abort',abort,{once:true});
  requestConnection({forPlayback:true,onProgress:s=>{if(!signal.aborted)report(s);},onFailure:s=>{signal.removeEventListener('abort',abort);if(!signal.aborted){reject(Error(s));return true;}return false;},afterConnect:()=>{signal.removeEventListener('abort',abort);if(signal.aborted)return false;resolve();return true;}});
 });
}
musicUI=createMusicUI({
 items:()=>mediaSections.music,
 session:()=>({namespace,epoch,remembered}),same:s=>s.namespace===namespace&&s.epoch===epoch&&!!namespace,
 cacheRead,cacheWrite,masterTag:masterMeta,isReader:masterReader,
 connected,authorize:authorizeMusic,expiresAt:()=>expiry,unauthorized:()=>expireConnection('Google necesita renovar el permiso de reproducción.'),
 tokenFor:(id,cover=false)=>connected()&&(cover?mediaSections.music.some(x=>x.musicCover?.id===id):mediaById.get(id)?.kind==='music')?token:'',
 viewActive:()=>canBrowse()&&!videoItem&&!pendingVideoConnection&&(!homeScreen&&section==='music'||!!query.trim()),
 canFetchMetadata:()=>connected()&&!authBusy&&!document.hidden&&!videoItem&&!pendingVideoConnection&&!musicUI?.player.snapshot().loading&&!query.trim()&&section==='music',
 viewCanPlay:()=>!videoItem&&!pendingVideoConnection,
 refresh:()=>{if(!videoItem&&!pendingVideoConnection&&canBrowse()){if(query.trim())renderGlobalSearch();else if(!homeScreen&&section==='music'){renderSidebar();renderMusic();}}},
 favorite:id=>!!state[id]?.favorite,toggleFavorite:toggleFav,openPlayer:openMusicPlayer,minimizePlayer:minimizeMusicPlayer
});
resetNavigation();void resumeRemembered();
