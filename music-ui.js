import {esc} from './library.js?v=20261222-music2';
import {musicKey,musicGroups,readMusicTags,fetchMusicBlob,createMusicPlayer,openMusicStream,progressiveAudioMime} from './music.js?v=20261223-stream1';

const $=id=>document.getElementById(id), seconds=s=>{const n=Math.max(0,Math.floor(Number(s)||0));return (n>=3600?Math.floor(n/3600)+':':'')+String(Math.floor(n/60)%60).padStart(2,'0')+':'+String(n%60).padStart(2,'0');};
const plural=(n,s,p)=>n+' '+(n===1?s:p);
export function createMusicUI(host){
 let tags=new Map(),sharedKeys=new Set(),tagArt=new Map(),folderArt=new Map(),cacheChecked=new Set(),coverChecked=new Set(),tagTried=new Set(),coverTried=new Set(),jobs=new Map(),running=null,timer=null,generation=0,queueSignature='',sessionSignature='',revision=0,indexRevision=-1,indexItems=null,indexValue=null,lastLoading=false,queueCurrent='';
 const index=()=>{const items=host.items();if(indexItems!==items||indexRevision!==revision){indexItems=items;indexRevision=revision;indexValue=musicGroups(items,item=>tags.get(musicKey(item)));}return indexValue;};
 const coverKey=c=>c.id+':'+(c.modifiedTime||'');
 const artUrl=(a,track=null)=>track&&tagArt.get(musicKey(track.item))||a?.tracks.map(t=>tagArt.get(musicKey(t.item))).find(Boolean)||a?.cover&&folderArt.get(coverKey(a.cover))||'';
 const art=(url='')=>'<span class="music-art"><span class="music-art-glyph" aria-hidden="true">♫</span>'+(url?'<img src="'+esc(url)+'" alt="" decoding="async">':'')+'</span>';
 const albumArt=a=>art(artUrl(a));
 function trackArt(t){return art(artUrl(index().albums.get(t.albumKey),t));}
 function installArt(map,key,blob){if(!(blob instanceof Blob)||!blob.size||!/^image\/(jpeg|png|webp|gif)$/i.test(blob.type)||blob.size>8*1024*1024||map.has(key))return;map.set(key,URL.createObjectURL(blob));}
 function rememberTags(item,data,session,persist=true){if(!data||typeof data!=='object'||!host.same(session))return;const key=musicKey(item);if(!persist)sharedKeys.add(key);else sharedKeys.delete(key);tags.set(key,data);revision++;cacheChecked.add(key);installArt(tagArt,key,data.picture);if(persist&&session.remembered)void host.cacheWrite(session.namespace+'music-tag:'+key,data);}
 function notify(){if(timer)return;const stamp=generation;timer=setTimeout(()=>{timer=null;if(stamp!==generation)return;if(host.viewActive())host.refresh();updatePlayer(player.snapshot());},80);}
 function stopMetadata(){jobs.clear();running?.ctrl.abort();player.cancelPrime();}
 function reset({stop=true}={}){generation++;stopMetadata();running=null;clearTimeout(timer);timer=null;for(const map of [tagArt,folderArt]){for(const url of map.values())URL.revokeObjectURL(url);map.clear();}tags.clear();sharedKeys.clear();revision++;indexItems=null;indexValue=null;cacheChecked.clear();coverChecked.clear();tagTried.clear();coverTried.clear();if(stop)player.stop();}
 async function loadFolderArt(c,session,signal,priority=false){
  if(!c)return;const key=coverKey(c);if(folderArt.has(key))return;
  if(!coverChecked.has(key)){const cached=session.remembered?await host.cacheRead(session.namespace+'music-cover:'+key):null;if(signal.aborted||!host.same(session))return;coverChecked.add(key);installArt(folderArt,key,cached);}
  if(folderArt.has(key)||!(priority?host.connected()&&host.viewCanPlay():host.canFetchMetadata())||coverTried.has(key)||signal.aborted)return;
  coverTried.add(key);
  try{const blob=await fetchMusicBlob({item:c,cover:true,signal,getToken:()=>!signal.aborted&&host.same(session)?host.tokenFor(c.id,true):'',onUnauthorized:host.unauthorized});if(signal.aborted||!host.same(session))return;installArt(folderArt,key,blob);if(session.remembered)void host.cacheWrite(session.namespace+'music-cover:'+key,blob);}
  catch{if(signal.aborted)coverTried.delete(key);}
 }
 async function readOne(item,session,signal){
  const key=musicKey(item);
  if(host.isReader?.(item)){
   const shared=host.masterTag?.(item);if(shared)rememberTags(item,shared,session,false);else cacheChecked.add(key);
   notify();return;
  }
  if(!cacheChecked.has(key)){const cached=session.remembered?await host.cacheRead(session.namespace+'music-tag:'+key):null;if(signal.aborted||!host.same(session))return;cacheChecked.add(key);if(cached)rememberTags(item,cached,session);}
  if(!tags.has(key)){const shared=host.masterTag?.(item);if(shared)rememberTags(item,shared,session,false);}
  if(!tagArt.has(key)&&!host.masterTag?.(item))await loadFolderArt(item.musicCover,session,signal);
  if(signal.aborted||!host.same(session))return;if(tags.has(key)||item.musicCover&&folderArt.has(coverKey(item.musicCover)))notify();
  if(tags.has(key)||tagTried.has(key)||!item.size||!host.canFetchMetadata())return;tagTried.add(key);
  try{const data=await readMusicTags({item,signal,getToken:()=>!signal.aborted&&host.same(session)?host.tokenFor(item.id):'',onUnauthorized:host.unauthorized});if(signal.aborted||!host.same(session))return;rememberTags(item,data,session);notify();}
  catch{if(signal.aborted)tagTried.delete(key);}
 }
 function prepare(preferred=[]){
  if(!host.viewActive()||!host.session().namespace)return;
  const list=index(),ordered=[...preferred,...list.albumList.map(a=>a.tracks[0]?.item).filter(Boolean),...host.items()];
  for(const item of ordered){if(host.isReader?.(item)&&(!host.masterTag?.(item)||tags.has(musicKey(item))))continue;const k=musicKey(item),c=item.musicCover,needTags=!tags.has(k)&&(!cacheChecked.has(k)||host.canFetchMetadata()&&!tagTried.has(k)&&item.size),needCover=c&&!tagArt.has(k)&&!folderArt.has(coverKey(c))&&(!coverChecked.has(coverKey(c))||host.canFetchMetadata()&&!coverTried.has(coverKey(c)));if(needTags||needCover)jobs.set(k,item);}
  if(!running&&jobs.size)void run();
 }
 async function run(){
  if(running)return;const session=host.session(),job={ctrl:new AbortController(),stamp:generation};running=job;
  try{while(jobs.size&&host.same(session)&&host.viewActive()&&!job.ctrl.signal.aborted){
   const [key,item]=jobs.entries().next().value;jobs.delete(key);
   const timeout=setTimeout(()=>job.ctrl.abort(),14000);
   try{await readOne(item,session,job.ctrl.signal);}finally{clearTimeout(timeout);}
   if(player.snapshot().loading)break;
  }}finally{if(running===job)running=null;}
 }
 function artistCard(a){return '<button class="music-card music-artist-card" data-music-artist="'+esc(a.key)+'">'+albumArt(a.albums.find(x=>artUrl(x))||a.albums[0])+'<strong>'+esc(a.name)+'</strong><small>'+plural(a.albums.length,'disco','discos')+'</small></button>';}
 function albumCard(a){return '<button class="music-card" data-music-album="'+esc(a.key)+'">'+albumArt(a)+'<strong>'+esc(a.title)+'</strong><small>'+esc(a.artist)+' · '+plural(a.tracks.length,'pista','pistas')+'</small></button>';}
 function trackRow(t,n){const favorite=host.favorite(t.id),active=player.snapshot().current?.id===t.id;return '<div class="music-track'+(active?' active':'')+'"><button class="music-track-main" data-music-track="'+esc(t.id)+'" aria-label="Reproducir '+esc(t.title)+'"><span>'+(active?'♫':t.track??n+1)+'</span><span class="music-track-text"><strong>'+esc(t.title)+'</strong><small>'+esc(t.trackArtist)+(t.genre?' · '+esc(t.genre):'')+'</small></span></button><span class="music-track-duration">'+(t.duration?seconds(t.duration):'—')+'</span><button class="music-track-fav" data-fav="'+esc(t.id)+'" aria-label="Favorito" aria-pressed="'+favorite+'">'+(favorite?'♥':'♡')+'</button></div>';}
 const heading=(title,detail='')=>'<div class="music-section-title"><h2>'+esc(title)+'</h2>'+(detail?'<small>'+esc(detail)+'</small>':'')+'</div>';
 function render({artistKey='',albumKey='',favorites=false,recent=false,limit=48}={}){
  const lib=index(),a=lib.albums.get(albumKey),artist=lib.artists.get(artistKey),all=lib.albumList.flatMap(x=>x.tracks);
  let html='',count=0,more=false,preferred=[];
  const trackList=tracks=>'<div class="music-track-list">'+tracks.slice(0,limit).map(trackRow).join('')+'</div>';
  if(favorites||recent){
   const list=favorites?all.filter(t=>host.favorite(t.id)):[...all].sort((a,b)=>String(b.modifiedTime).localeCompare(String(a.modifiedTime)));
   count=list.length;more=count>limit;preferred=list.slice(0,limit).map(t=>t.item);
   html=heading(favorites?'Tus canciones favoritas':'Añadidas recientemente',plural(count,'canción','canciones'))+trackList(list);
  }else if(a){
   const year=a.tracks.find(t=>t.year)?.year;const total=a.tracks.reduce((n,t)=>n+t.duration,0);
   count=a.tracks.length;more=count>limit;preferred=a.tracks.map(t=>t.item);
   html='<button class="music-back" data-music-back>‹ Volver</button><div class="music-album-hero">'+albumArt(a)+'<div><h2>'+esc(a.title)+'</h2><p>'+esc(a.artist)+' · '+plural(count,'canción','canciones')+(year?' · '+year:'')+(total&&a.tracks.every(t=>t.duration)?' · '+Math.round(total/60)+' min':'')+'</p><div class="music-album-actions"><button class="primary" data-music-play-album="'+esc(a.key)+'">▶ Reproducir</button><button class="outline" data-music-shuffle-album="'+esc(a.key)+'">⤨ Aleatorio</button></div></div></div>'+heading('Canciones')+trackList(a.tracks);
  }else if(artist){
   count=artist.albums.length;more=count>limit;preferred=artist.albums.map(x=>x.tracks[0].item);
   html='<button class="music-back" data-music-back>‹ Todos los artistas</button><div class="music-artist-title">'+albumArt(artist.albums.find(x=>artUrl(x))||artist.albums[0])+'<div><h2>'+esc(artist.name)+'</h2><p>'+plural(count,'disco','discos')+' · '+plural(artist.count,'canción','canciones')+'</p></div></div>'+heading('Discografía')+'<div class="music-album-grid">'+artist.albums.slice(0,limit).map(albumCard).join('')+'</div>';
  }else{
   const loose=all.filter(t=>!t.item.folder&&t.album==='Sencillos');
   count=all.length;more=lib.artistList.length>limit||lib.albumList.length>limit||loose.length>limit;
   if(count)html=heading('Artistas',plural(lib.artistList.length,'artista','artistas'))+'<div class="music-artist-grid">'+lib.artistList.slice(0,limit).map(artistCard).join('')+'</div>'+heading('Álbumes',plural(lib.albumList.length,'disco','discos'))+'<div class="music-album-grid">'+lib.albumList.slice(0,limit).map(albumCard).join('')+'</div>'+(loose.length?heading('Pistas sueltas')+trackList(loose):'');
  }
  if(a&&!favorites&&!recent)player.prime(a.tracks[0]?.item);else player.cancelPrime();
  prepare(preferred);return {html,count,more,lib};
 }
 async function load(item,{signal,preload,report}){
  if(!preload){jobs.clear();running?.ctrl.abort();}
  if(!host.connected()){
   if(preload)throw Error('No conectado.');
   report('Conectando con Google…');await host.authorize(signal,report);
  }
  if(signal.aborted)throw new DOMException('Cancelado','AbortError');
  report('Cargando pista desde Drive…');
  return fetchMusicBlob({item,signal,getToken:()=>host.tokenFor(item.id),onUnauthorized:host.unauthorized,onProgress:p=>{if(!preload)report('Cargando pista desde Drive… '+p+'%');}});
 }
 async function streamTrack(item,{signal,report}){
  const mime=progressiveAudioMime(item),worker=navigator.serviceWorker?.controller;
  if(!worker||!mime||!$('musicAudio').canPlayType?.(mime))return null;
  jobs.clear();running?.ctrl.abort();
  if(!host.connected()){report('Conectando con Google…');await host.authorize(signal,report);}
  if(signal.aborted)return null;
  report('Preparando reproducción directa…');
  try{return await openMusicStream({item,token:host.tokenFor(item.id),expiry:host.expiresAt(),signal,worker});}catch{return null;}
 }
 const player=createMusicPlayer({audio:$('musicAudio'),load,openStream:streamTrack,canPreload:item=>host.connected()&&host.viewCanPlay()&&!!host.tokenFor(item.id),onChange:updatePlayer,onLoaded:async(item,blob)=>{
  const session=host.session(),key=musicKey(item);if(!host.same(session))return;
  if(!tags.has(key))try{const data=await readMusicTags({item,blob});if(host.same(session)){rememberTags(item,data,session);notify();}}catch{}
  if(host.same(session)&&!tagArt.has(key)&&item.musicCover){const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),12000);try{await loadFolderArt(item.musicCover,session,ctrl.signal,true);if(host.same(session))notify();}finally{clearTimeout(timeout);}}
 }});
 function startTrack(id){const lib=index(),t=lib.tracks.get(id),a=t&&lib.albums.get(t.albumKey);if(!a)return false;jobs.clear();running?.ctrl.abort();player.start(a.tracks.map(x=>x.item),id);return true;}
 function startAlbum(key,shuffle=false){const a=index().albums.get(key);if(!a)return false;jobs.clear();running?.ctrl.abort();player.start(a.tracks.map(x=>x.item),null,shuffle);return true;}
 function setHTML(id,markup){const n=$(id);if(n.innerHTML!==markup)n.innerHTML=markup;}
 function revealCurrent(){const panel=$('musicQueue'),row=panel.querySelector?.('[aria-current=true]');if(row&&panel.clientHeight){const top=row.offsetTop,bottom=top+row.offsetHeight;if(top<panel.scrollTop)panel.scrollTop=top;else if(bottom>panel.scrollTop+panel.clientHeight)panel.scrollTop=bottom-panel.clientHeight;}}
 function updatePlayer(s){
  const current=s.current,visible=!!current;$('musicMini').hidden=!visible;document.body?.classList.toggle('music-active',visible);
  if(!current){setSession(null);lastLoading=false;queueSignature=queueCurrent='';$('musicQueue').innerHTML='';$('musicQueueCount').textContent='';return;}
  const lib=index(),t=lib.tracks.get(current.id);if(!t)return;
  const a=lib.albums.get(t.albumKey),url=artUrl(a,t),artMarkup=art(url);
  setHTML('musicMiniArt',artMarkup);setHTML('musicNowArt',artMarkup);
  $('musicMiniTitle').textContent=$('musicNowTitle').textContent=t.title;
  $('musicMiniSubtitle').textContent=s.message||t.trackArtist;$('musicNowArtist').textContent=t.trackArtist;$('musicNowAlbum').textContent=t.album;
  $('musicNowStatus').textContent=s.message||'';
  const playText=s.loading?'×':s.playing?'❚❚':'▶',label=s.loading?'Cancelar carga':s.playing?'Pausar':'Reproducir';
  for(const id of ['musicPlay','musicMiniPlay']){const b=$(id);b.textContent=playText;b.setAttribute('aria-label',label);}
  $('musicMiniProgress').style.width=(s.duration?Math.min(100,100*s.position/s.duration):0)+'%';
  $('musicSeek').max=s.duration||1;if(!seekDragging)$('musicSeek').value=s.position;$('musicSeek').disabled=!s.duration||s.loading;
  $('musicTime').textContent=seconds(s.position);$('musicDuration').textContent=s.duration?seconds(s.duration):'—';
  $('musicPrevious').disabled=s.index===0&&!s.duration;$('musicNext').disabled=$('musicMiniNext').disabled=s.index===s.queue.length-1&&s.repeat!=='all';
  $('musicShuffle').setAttribute('aria-pressed',String(s.shuffle));$('musicRepeat').setAttribute('aria-pressed',String(s.repeat!=='off'));$('musicRepeat').textContent=s.repeat==='one'?'↻¹':'↻';$('musicRepeat').title=s.repeat==='one'?'Repetir canción':s.repeat==='all'?'Repetir álbum':'Repetición desactivada';
  const fav=host.favorite(current.id);$('musicNowFavorite').textContent=fav?'♥':'♡';$('musicNowFavorite').setAttribute('aria-pressed',String(fav));
  // Keep all tracks, including those already played. Only the queue scrolls.
  const list=s.queue,sig=JSON.stringify([s.index,list.map(x=>[x.id,lib.tracks.get(x.id)?.title])]);
  if(sig!==queueSignature){
   const panel=$('musicQueue'),oldTop=panel.scrollTop||0,changed=queueCurrent!==current.id;queueSignature=sig;queueCurrent=current.id;
   $('musicQueueCount').textContent=(s.index+1)+' de '+list.length;
   panel.innerHTML=list.map((x,i)=>'<button type="button" data-music-queue="'+esc(x.id)+'" aria-current="'+(i===s.index)+'"'+(i<s.index?' class="played"':'')+'><span>'+(i===s.index?'♫':i+1)+'</span><span>'+esc(lib.tracks.get(x.id)?.title||x.title)+'</span></button>').join('');
   panel.scrollTop=oldTop;
   if(changed)revealCurrent();
  }
  for(const button of document.querySelectorAll('[data-music-track]'))button.closest('.music-track')?.classList.toggle('active',button.dataset.musicTrack===current.id);
  if(host.viewCanPlay())setSession(s,t,a,url);else setSession(null);
  const finishedLoading=lastLoading&&!s.loading;lastLoading=s.loading;if(finishedLoading&&host.viewActive())prepare();else if(!s.loading&&host.viewActive()&&!running&&jobs.size)void run();
 }
 function setSession(s,t,a,url){
  const media=navigator.mediaSession;if(!media)return;const sig=s?JSON.stringify([t.id,t.title,t.trackArtist,t.album,url,s.playing]):'';
  if(sig===sessionSignature)return;sessionSignature=sig;
  try{media.playbackState=s?(s.playing?'playing':'paused'):'none';media.metadata=s&&typeof MediaMetadata!=='undefined'?new MediaMetadata({title:t.title,artist:t.trackArtist,album:a?.title||t.album,...(url?{artwork:[{src:url}]}:{})}):null;}catch{}
  const actions={play:()=>{if(!player.snapshot().playing)player.toggle()},pause:()=>{if(player.snapshot().playing)player.toggle()},previoustrack:()=>player.previous(),nexttrack:()=>player.next(),seekto:d=>player.seek(d.seekTime),stop:()=>{player.stop();host.minimizePlayer();}};
  for(const [action,fn] of Object.entries(actions))try{media.setActionHandler(action,s?fn:null)}catch{}
 }
 let seekDragging=false;
 $('musicSeek').oninput=e=>{seekDragging=true;$('musicTime').textContent=seconds(e.target.value);};
 $('musicSeek').onchange=e=>{seekDragging=false;player.seek(e.target.value);};
 $('musicSeek').onpointercancel=()=>{seekDragging=false;updatePlayer(player.snapshot());};
 $('musicMiniPlay').onclick=$('musicPlay').onclick=()=>player.toggle();
 $('musicMiniNext').onclick=$('musicNext').onclick=()=>player.next();$('musicPrevious').onclick=()=>player.previous();
 $('musicShuffle').onclick=()=>player.toggleShuffle();$('musicRepeat').onclick=()=>player.cycleRepeat();
 $('musicQueue').onclick=e=>{const b=e.target.closest('[data-music-queue]');if(b)player.choose(b.dataset.musicQueue);};
 $('musicNowFavorite').onclick=()=>{const t=player.snapshot().current;if(t){host.toggleFavorite(t.id);updatePlayer(player.snapshot());}};
 $('musicExpand').onclick=host.openPlayer;$('musicMinimize').onclick=host.minimizePlayer;$('musicStop').onclick=$('musicPlayerStop').onclick=()=>{player.stop();host.minimizePlayer();};
 $('musicDialog').addEventListener('cancel',e=>{e.preventDefault();host.minimizePlayer();});
 return {installShared:(item,data)=>{const k=musicKey(item);if(host.isReader?.(item)||sharedKeys.has(k)||!tags.has(k)){rememberTags(item,data,host.session(),false);notify();}else if(!tagArt.has(k)&&data.picture instanceof Blob){installArt(tagArt,k,data.picture);revision++;notify();}},index,art,albumArt,trackArt,render,prepare,stopMetadata,reset,startTrack,startAlbum,player,revealCurrent,refresh:()=>updatePlayer(player.snapshot()),pauseForVideo:()=>{if(player.snapshot().current){player.suspend();setSession(null);}}};
}
