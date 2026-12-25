import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
// Simulate the DOM, IndexedDB, Google token callback and Drive. No real account or files.
const root='MEDIA_TEST_FOLDER_12345',books='BOOKS_TEST_FOLDER_12345',movie='MOVIES_TEST_FOLDER_12345',series='SERIES_TEST_FOLDER_12345',music='MUSIC_TEST_FOLDER_12345';
const folder=(id,name,parents=[])=>({id,name,parents,mimeType:'application/vnd.google-apps.folder'}),dirs=[folder(root,'Media'),folder(books,'Libros',[root]),folder(movie,'Películas',[root]),folder(series,'Series',[root]),folder(music,'Música',[root])];
const files={[root]:dirs.slice(1),[books]:[{id:'BOOK_TEST_FILE_12345',name:'Libro de prueba.pdf',mimeType:'application/pdf'}],[movie]:[],[series]:[],[music]:[]};
const persisted=new Map(),storage=new Map();let network=[],prompts=[],extra=false,account='TEST_USER_1234',authCalls=0,run=0,nodes,sessionScheduler;
const pointer='alojo-remembered-catalog-v2';
function el(id){if(!nodes.has(id))nodes.set(id,{id,value:'',textContent:'',innerHTML:'',hidden:['appShell','overlay','videoPlayer','videoEpisodesPanel','videoEpisodeBackdrop','videoSettingsPanel','videoSettingsBackdrop','videoIntro','videoNextPrompt'].includes(id),open:false,checked:id==='rememberDevice',dataset:{},style:{setProperty(k,v){this[k]=v;}},classList:{toggle(){},add(){},remove(){}},querySelectorAll(){return []},setAttribute(){},removeAttribute(){},addEventListener(){},replaceChildren(){this.innerHTML=''},showModal(){this.open=true},close(){this.open=false}});return nodes.get(id)}
function fakeDB(){return {transaction(){const tx={};tx.objectStore=()=>({get:k=>{const req={};queueMicrotask(()=>{req.result=structuredClone(persisted.get(k));req.onsuccess?.()});return req},put:(v,k)=>{persisted.set(k,structuredClone(v));queueMicrotask(()=>tx.oncomplete?.())},openCursor:()=>{const req={},keys=[...persisted.keys()];let i=0;function next(){queueMicrotask(()=>{const k=keys[i++];req.result=k===undefined?null:{key:k,delete(){persisted.delete(k)},continue:next};req.onsuccess?.();if(!req.result)tx.oncomplete?.()})}next();return req}});return tx}}}
async function boot(chosen='',mockPlayer=false){
 nodes=new Map();const docListeners=new Map();globalThis.document={hidden:true,fullscreenElement:null,getElementById:el,querySelector:el,querySelectorAll(){return []},addEventListener(name,fn){docListeners.set(name,fn)},dispatchEvent(e){docListeners.get(e.type)?.(e)}};const listeners=new Map(),entries=[null];let index=0;globalThis.window={addEventListener(name,fn){listeners.set(name,fn)},google:null,scrollY:0,scrollTo(){}};globalThis.location=new URL('https://test.example/'+(chosen?'#folder='+chosen:''));globalThis.history={get state(){return entries[index]},replaceState(v){entries[index]=structuredClone(v)},pushState(v){entries.splice(index+1);entries.push(structuredClone(v));index++},go(delta){const next=index+delta;if(next<0||next>=entries.length)return;index=next;listeners.get('popstate')?.({state:entries[index]})},back(){this.go(-1)}};globalThis.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};globalThis.indexedDB={open(){const req={};queueMicrotask(()=>{req.result=fakeDB();req.onsuccess?.()});return req}};globalThis.isSecureContext=false;const audioEvents=new Map();Object.assign(el('musicAudio'),{paused:true,currentTime:0,duration:120,src:'',addEventListener(n,fn){audioEvents.set(n,fn)},emit(n){audioEvents.get(n)?.()},pause(){this.paused=true;this.emit('pause')},play(){this.paused=false;this.emit('playing');return Promise.resolve()},load(){this.currentTime=0}});
 globalThis.google=window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:opts=>({requestAccessToken:config=>{prompts.push(config);authCalls++;return opts.callback({access_token:'NOT_PERSISTED_TOKEN',expires_in:3600})}})}}};
 globalThis.fetch=async raw=>{const u=new URL(raw);network.push(u.pathname);let body={};if(u.pathname.endsWith('/about'))body={user:{permissionId:account,emailAddress:'owner@example.test'}};else if(u.pathname.endsWith('/files')){const id=u.searchParams.get('q').match(/'([^']+)'/)[1];body={files:[...(files[id]||[]),...(extra&&id===movie?[{id:'MOVIE_TEST_FILE_12345',name:'Película de prueba.mp4',mimeType:'video/mp4'}]:[])]}}else if(u.pathname.includes('/drive/v3/files/'))body=dirs.find(x=>x.id===u.pathname.split('/').pop())||{};return new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}})};
 const interval=globalThis.setInterval;globalThis.setInterval=(fn,ms)=>{if(ms===30000)sessionScheduler=fn;return 0;};try{
 if(mockPlayer){
   Object.assign(el('videoIntroMedia'),{play(){globalThis.playerEvents.push('intro');return Promise.resolve()},pause(){globalThis.playerEvents.push('intro-stop')},load(){}});
   const code=await readFile(new URL('./app.js',import.meta.url),'utf8');const fake=`
   export {normalizeQuality,normalizeAspect,normalizeAudioDelay} from '${new URL('./video-player.js',import.meta.url).href}';
   export function primeAudioContext(ctx){globalThis.playerEvents.push('prime');return ctx||{close:async()=>{},state:'running'};}
   export async function createEpisodeThumbnail(){return null;}
   export async function createVideoPlayer(opts){globalThis.playerEvents.push('prepare:'+opts.item.id);let playing=false,position=opts.startAt||2;globalThis.mockPosition=value=>{position=value;update();};globalThis.mockFinish=()=>{playing=false;position=100;update();opts.onEnded?.();};const update=()=>opts.onUpdate({duration:100,position,playing,loading:false});const showQuality=mode=>{const current=mode==='original'?{width:1920,height:1080}:mode==='480'?{width:854,height:480}:mode==='1080'?{width:1920,height:1080}:{width:1280,height:720};opts.onQuality({mode,original:{width:1920,height:1080},current});};showQuality(opts.quality);opts.onTracks([{index:0,label:'Español',supported:true},{index:1,label:'Inglés',supported:true}],0);update();return {get duration(){return 100},get position(){return position},get playing(){return playing},setVolume(){},setAudioDelay(value){globalThis.playerEvents.push('delay:'+value)},play(){globalThis.playerEvents.push('play:'+opts.item.id);playing=true;update()},pause(){playing=false;update()},dispose(){globalThis.playerEvents.push('dispose:'+opts.item.id)},seek(){},selectQuality(mode){globalThis.playerEvents.push('quality:'+mode);showQuality(mode);update()},selectAudio(index){globalThis.playerEvents.push('audio:'+index)}};}
   `;const url='data:text/javascript;base64,'+Buffer.from(fake).toString('base64');
   const resolved=code.replace("'./master-catalog.js'","'"+new URL('./master-catalog.js',import.meta.url).href+"'").replace("'./master-cache.js'","'"+new URL('./master-cache.js',import.meta.url).href+"'") .replace("'./master-publish.js?v=20261224-auto1'","'"+new URL('./master-publish.js',import.meta.url).href+"'").replace("'./master-drive.js?v=20261224-auto1'","'"+new URL('./master-drive.js',import.meta.url).href+"'").replace("'./book-metadata.js?v=20261224-local3'","'"+new URL('./book-metadata.js',import.meta.url).href+"'").replace("'./tmdb.js?v=20261224-cinema2'","'"+new URL('./tmdb.js',import.meta.url).href+"'").replace("'./movie-metadata.js?v=20261224-tmdb1'","'"+new URL('./movie-metadata.js',import.meta.url).href+"'").replace("'./music-ui.js?v=20261224-master1'","'"+new URL('./music-ui.js',import.meta.url).href+"'").replace("'./video-player.js?v=20261224-recovery1'","'"+url+"'").replace("'./config.js'","'"+new URL('./config.js',import.meta.url).href+"'").replace("'./library.js?v=20261224-master-access1'","'"+new URL('./library.js',import.meta.url).href+"'").replace("'./series-metadata.js?v=20261224-tmdb1'","'"+new URL('./series-metadata.js',import.meta.url).href+"'").replace("'./player-comfort.js?v=20261222-sync2'","'"+new URL('./player-comfort.js',import.meta.url).href+"'");
   await import('data:text/javascript;base64,'+Buffer.from(resolved+'\n// Mock run '+run++).toString('base64'));
 }else await import('./app.js?session-test='+run++);
 }finally{globalThis.setInterval=interval;}
}
async function until(fn){for(let i=0;i<130;i++){if(fn())return;await new Promise(r=>setTimeout(r,5))}throw Error('Timed out: '+el('loginStatus').textContent+' / '+el('toast').textContent)}
const sectionClick=k=>el('mediaTabs').onclick({target:{closest:()=>({dataset:{section:k}})}});
const contextClick=(kind,value)=>{el('menuBtn').onclick();const attr='[data-context-'+kind+']',key='context'+kind.charAt(0).toUpperCase()+kind.slice(1);el('contextNavigation').onclick({target:{closest:sel=>sel===attr?{dataset:{[key]:String(value)}}:null}});};

test('remembered catalog opens without Google or scan; reconnect uses account hint, fresh cache; explicit update and forget work',async()=>{
 await boot(books);await el('loginBtn').onclick();await until(()=>el('login').hidden===true&&storage.has(pointer));assert.equal(el('count-books').textContent,'1');assert.equal(prompts[0].prompt,'select_account');assert(!JSON.stringify([...storage,...persisted]).includes('NOT_PERSISTED_TOKEN'));assert.equal(persisted.get(storage.get(pointer)+'snapshot').root,root);
 const savedNetwork=network.length;await boot();await until(()=>el('login').hidden===true&&el('count-books').textContent==='1'&&!el('reconnectBtn').disabled);assert.equal(network.length,savedNetwork,'cached start must make no Drive requests');assert.equal(authCalls,1,'no Google popup at cached startup');assert.equal(el('reconnectBanner').hidden,false);assert.equal(el('homePanel').hidden,false);assert.equal(el('bookPanel').hidden,true);assert.equal(el('bookNavigation').hidden,true);assert.equal(el('sidebarContextTitle').textContent,'Inicio');assert.match(el('contextNavigation').innerHTML,/data-context-section="series"/);el('search').oninput({target:{value:'libro prueba'}});assert.match(el('searchResults').innerHTML,/Libro de prueba/);let blurred=0,prevented=0;el('search').value='libro prueba';el('search').blur=()=>{blurred++};const searchState=JSON.stringify(history.state),searchResults=el('searchResults').innerHTML;el('searchForm').onsubmit({preventDefault(){prevented++}});assert.equal(blurred,1);assert.equal(prevented,1);el('search').onkeydown({key:'Enter',isComposing:false,preventDefault(){prevented++}});assert.equal(blurred,2);assert.equal(prevented,2);el('search').onkeydown({key:'Enter',isComposing:true,preventDefault(){prevented++}});assert.equal(blurred,2);el('search').onsearch();assert.equal(blurred,3);assert.equal(el('search').value,'libro prueba');assert.equal(el('searchResults').innerHTML,searchResults);assert.equal(JSON.stringify(history.state),searchState);el('clearSearch').onclick();assert.equal(el('homePanel').hidden,false);sectionClick('books');assert.equal(el('bookNavigation').hidden,false);assert.equal(el('contextNavigation').hidden,true);assert.equal(el('sidebarContextTitle').textContent,'Libros');assert.match(el('grid').innerHTML,/Libro de prueba/);assert.equal(el('backBtn').hidden,false);el('grid').onclick({target:{closest:sel=>sel==='[data-open]'?{dataset:{open:'BOOK_TEST_FILE_12345'}}:null}});assert.equal(el('detail').open,true);history.back();assert.equal(el('detail').open,false);assert.equal(el('bookPanel').hidden,false);history.back();assert.equal(el('homePanel').hidden,false);assert.equal(el('backBtn').hidden,true);for(const k of ['movies','series','music']){sectionClick(k);assert.equal(el('mediaPanel').hidden,false);assert.equal(el('bookNavigation').hidden,true);assert.equal(el('contextNavigation').hidden,false);assert.doesNotMatch(el('contextNavigation').innerHTML,/Autores|Mis lecturas|duplicados/);assert.match(el('contextNavigation').innerHTML,/Favoritos/);if(k==='music')assert.doesNotMatch(el('contextNavigation').innerHTML,/Continuar viendo/);history.back();assert.equal(el('homePanel').hidden,false);assert.equal(el('sidebarContextTitle').textContent,'Inicio');}sectionClick('books');
 await el('reconnectBtn').onclick();await until(()=>el('reconnectBanner').hidden===true&&!el('addBtn').disabled);assert.equal(prompts.at(-1).prompt,'');assert.equal(prompts.at(-1).login_hint,'owner@example.test');assert.deepEqual(network.slice(savedNetwork),['/drive/v3/about','/drive/v3/files/'+root],'fresh catalog should not be rescanned when reconnecting');
 extra=true;await el('addBtn').onclick();await until(()=>el('count-movies').textContent==='1'&&!el('addBtn').disabled);el('homeBtn').onclick();el('search').oninput({target:{value:'prueba'}});assert.match(el('searchResults').innerHTML,/Película de prueba/);assert.match(el('searchResults').innerHTML,/Libro de prueba/);sectionClick('movies');assert.match(el('mediaGrid').innerHTML,/Película de prueba/);el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-open]'?{dataset:{open:'MOVIE_TEST_FILE_12345'}}:null}});assert.equal(el('detail').open,true);history.back();assert.equal(el('detail').open,false);assert.equal(el('mediaPanel').hidden,false);contextClick('filter','favorite');assert.equal(el('mediaEmpty').hidden,false);contextClick('filter','all');assert.match(el('mediaGrid').innerHTML,/Película de prueba/);el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-fav]'?{dataset:{fav:'MOVIE_TEST_FILE_12345'}}:null}});contextClick('filter','favorite');assert.match(el('mediaGrid').innerHTML,/Película de prueba/);contextClick('filter','recent');assert.equal(el('mediaSort').value,'recent');el('profileBtn').onclick();assert.equal(el('manageLabel').textContent,'Gestionar películas');assert.doesNotMatch(el('manageStatus').textContent,/libros|series|música/);history.back();assert.equal(el('manage').open,false);el('backBtn').onclick();assert.equal(el('searchPanel').hidden,false);assert.match(el('searchResults').innerHTML,/Película de prueba/);history.back();assert.equal(el('homePanel').hidden,false);el('disconnectBtn').onclick();await until(()=>!storage.has(pointer)&&persisted.size===0);assert.equal(el('appShell').hidden,true);await boot();assert.equal(el('appShell').hidden,true,'sign-out must not restore old catalog');
});


test('one episode tap starts playback, overlay list switches episodes and fullscreen stays on the same player',async()=>{
 storage.clear();persisted.clear();globalThis.playerEvents=[];
 const e2='SERIES_TEST_EPISODE_002',e3='SERIES_TEST_EPISODE_003',e4='SERIES_TEST_EPISODE_004',showFolder='SHOW_TEST_FOLDER_123456';
 dirs.push(folder(showFolder,'Serie de ejemplo (2004) Completa',[series]));
 files[series]=[folder(showFolder,'Serie de ejemplo (2004) Completa',[series])];files[showFolder]=[{id:e4,name:'2x01 Cuarto.mkv',mimeType:'application/octet-stream',size:'1024'},{id:e3,name:'1x03 Tercero.mkv',mimeType:'application/octet-stream',size:'1024'},{id:e2,name:'1x02 Segundo.mkv',mimeType:'application/octet-stream',size:'1024'}];
 files[music]=[{id:'MUSIC_TEST_TRACK_12345',name:'Música de ejemplo.mp3',mimeType:'audio/mpeg'}];await boot(books,true);await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));el('search').oninput({target:{value:'ejemplo'}});assert.match(el('searchResults').innerHTML,/Serie de ejemplo/);assert.match(el('searchResults').innerHTML,/Música de ejemplo/);assert.equal(el('globalCount').textContent,'2 resultados');sectionClick('music');assert.match(el('mediaGrid').innerHTML,/Música de ejemplo/);sectionClick('series');
 assert.equal(el('count-series').textContent,'1','three episodes count as one series');assert.match(el('mediaGrid').innerHTML,/data-series=/);assert.match(el('mediaResult').textContent,/1 serie · 3 episodios/);assert.doesNotMatch(el('mediaGrid').innerHTML,/Segundo/);
 el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-series]'?{dataset:{series:'Serie de ejemplo (2004) Completa'}}:null}});
 assert.equal(el('seriesDetail').hidden,false);assert.match(el('seriesSeasonSelect').innerHTML,/Temporada 1.*Temporada 2/);assert.match(el('mediaGrid').innerHTML,/Segundo/);assert.match(el('mediaGrid').innerHTML,/data-episode-thumb/);assert.doesNotMatch(el('mediaGrid').innerHTML,/Cuarto/);
 assert.match(el('contextNavigation').innerHTML,/Temporada 1.*Temporada 2/);contextClick('season',2);assert.equal(el('seriesSeasonSelect').value,'2');assert.match(el('mediaGrid').innerHTML,/Cuarto/);assert.doesNotMatch(el('mediaGrid').innerHTML,/Segundo/);el('seriesSeasonSelect').onchange({target:{value:'1'}});el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-fav]'?{dataset:{fav:e2}}:null}});contextClick('filter','favorite');assert.match(el('mediaGrid').innerHTML,/Segundo/);assert.doesNotMatch(el('mediaGrid').innerHTML,/Tercero/);contextClick('filter','all');assert.match(el('mediaGrid').innerHTML,/Tercero/);
 
 el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-play]'?{dataset:{play:e2}}:null}});
 await until(()=>playerEvents.includes('prepare:'+e2));assert.equal(el('videoIntro').hidden,false);assert.deepEqual(playerEvents.slice(0,3),['prime','intro','prepare:'+e2]);assert(!playerEvents.includes('play:'+e2),'episode waits for the intro');el('videoIntroMedia').onended();await until(()=>playerEvents.includes('play:'+e2));assert.equal(el('videoIntro').hidden,true);assert.equal(el('videoPlayer').hidden,false);
 // Vertical gestures affect only the picture; the seek value and controls stay unchanged.
 const stage=el('videoStage'),gesture=(y,x=32)=>({pointerType:'touch',pointerId:1,isPrimary:true,clientX:x,clientY:y,preventDefault(){}});
 stage.clientHeight=400;const originalSeek=el('videoSeek').value;
 let captures=0;stage.setPointerCapture=()=>captures++;
 stage.onpointerdown(gesture(250));assert.equal(captures,1);
 stage.onlostpointercapture({...gesture(250),type:'lostpointercapture',target:el('videoCanvas')});
 stage.onpointermove(gesture(120));assert.equal(el('videoBrightnessValue').textContent,'150%');
 stage.onpointermove(gesture(20));stage.onpointermove(gesture(46));assert.equal(el('videoBrightnessValue').textContent,'140%','reverse immediately at limit without lifting');
 stage.onpointermove(gesture(20));assert.equal(el('videoBrightnessValue').textContent,'150%');stage.onpointerup(gesture(20));
 assert.equal(el('videoBrightnessHud').hidden,false);assert.equal(el('videoBrightnessHudValue').textContent,'150%');assert.equal(stage.style['--video-brightness'],'1.5');assert.equal(storage.get('alojo-video-brightness-v1'),'150');assert.equal(el('videoSeek').value,originalSeek);
 const beforeChrome=el('videoChrome').inert;stage.onclick();assert.equal(el('videoChrome').inert,beforeChrome,'post-swipe click is suppressed');
 stage.onpointerdown(gesture(100));stage.onpointermove(gesture(230));stage.onpointerup(gesture(230));assert.equal(el('videoBrightnessValue').textContent,'100%');
 stage.onpointerdown(gesture(100));stage.onpointermove(gesture(101,200));stage.onpointerup(gesture(101,200));assert.equal(el('videoBrightnessValue').textContent,'100%','horizontal swipe does not change brightness');
 stage.onwheel({deltaY:-26,deltaMode:0,preventDefault(){}});assert.equal(el('videoBrightnessValue').textContent,'110%');stage.onwheel({deltaY:26,deltaMode:0,preventDefault(){}});assert.equal(el('videoBrightnessValue').textContent,'100%');
 el('videoBrightnessSlider').oninput({target:{value:'75'}});assert.equal(storage.get('alojo-video-brightness-v1'),'75');assert.equal(stage.style['--video-brightness'],'0.75');
 
 el('videoSettingsBtn').onclick();assert.equal(el('videoSettingsPanel').hidden,false);assert.match(el('videoResolutionInfo').textContent,/1920 × 1080.*\n.*1280 × 720/);assert.match(el('videoTrackSelect').innerHTML,/Español.*Inglés/);
 assert.equal(el('videoAudioDelayValue').textContent,'+60 ms');el('videoAudioDelay').onchange({target:{value:'120'}});assert(playerEvents.includes('delay:120'));assert.equal(storage.get('alojo-video-audio-delay-v1'),'120');el('videoAudioDelayReset').onclick();assert(playerEvents.includes('delay:0'));assert.equal(storage.get('alojo-video-audio-delay-v1'),'0');
 el('videoQualitySelect').onchange({target:{value:'original'}});assert(playerEvents.includes('quality:original'));assert.match(el('videoResolutionInfo').textContent,/máxima disponible/);assert.equal(storage.get('alojo-video-quality-v1'),'original');
 el('videoAspectSelect').onchange({target:{value:'contain'}});assert.equal(el('videoStage').dataset.fit,'contain');assert.equal(storage.get('alojo-video-aspect-v1'),'contain');
 el('videoTrackSelect').onchange({target:{value:'1'}});assert(playerEvents.includes('audio:1'));el('videoStage').onclick();assert.equal(el('videoSettingsPanel').hidden,true);
 el('videoEpisodesBtn').onclick();assert.equal(el('videoEpisodesPanel').hidden,false);assert(el('videoEpisodeList').innerHTML.indexOf('Segundo')<el('videoEpisodeList').innerHTML.indexOf('Tercero'));
 el('videoPlayer').requestFullscreen=async()=>{document.fullscreenElement=el('videoPlayer')};await el('videoFullscreen').onclick();assert.equal(document.fullscreenElement,el('videoPlayer'));
 assert.match(el('videoSeasonSelect').innerHTML,/Temporada 2/);el('videoSeasonSelect').onchange({target:{value:'2'}});assert.match(el('videoEpisodeList').innerHTML,/Cuarto/);assert.doesNotMatch(el('videoEpisodeList').innerHTML,/Segundo/);
 el('videoEpisodeList').onclick({target:{closest:()=>({dataset:{videoEpisode:e4}})}});await until(()=>playerEvents.includes('prepare:'+e4));assert.equal(el('videoIntro').hidden,false);el('videoIntroSkip').onclick();await until(()=>playerEvents.includes('play:'+e4));assert.equal(el('videoIntro').hidden,true);assert.equal(el('videoEpisodesPanel').hidden,true);assert.equal(document.fullscreenElement,el('videoPlayer'));assert(playerEvents.includes('dispose:'+e2));assert.equal(el('videoQualitySelect').value,'original');assert.equal(el('videoStage').dataset.fit,'contain');assert.equal(el('videoBrightnessValue').textContent,'75%');
 el('videoStage').onclick();assert.equal(el('videoChrome').inert,true);el('videoStage').onclick();assert.equal(el('videoChrome').inert,false);
 document.exitFullscreen=async()=>{document.fullscreenElement=null;};history.back();assert.equal(el('videoPlayer').hidden,true);assert.equal(el('appShell').inert,false);assert.equal(el('seriesSeasonSelect').value,'2');assert.match(el('mediaGrid').innerHTML,/Cuarto/);history.back();assert.equal(el('seriesDetail').hidden,true);assert.match(el('mediaGrid').innerHTML,/data-series=/);history.back();assert.equal(el('searchPanel').hidden,false);history.back();assert.equal(el('homePanel').hidden,false);assert.match(el('resumeList').innerHTML,/Serie de ejemplo/);assert.match(el('resumeList').innerHTML,/data-resume-art/);sectionClick('series');
 // Close while a different episode's intro is playing; no late playback and no overlay survives.
 el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-play]'?{dataset:{play:e3}}:null}});
 await until(()=>playerEvents.includes('prepare:'+e3));assert.equal(el('videoIntro').hidden,false);
 el('videoIntroClose').onclick();await new Promise(r=>setTimeout(r,20));assert.equal(el('videoPlayer').hidden,true);assert.equal(el('videoIntro').hidden,true);assert(!playerEvents.includes('play:'+e3));
 // If the intro is unavailable, the actual episode must still play.
 el('videoIntroMedia').play=()=>Promise.reject(Error('Intro not available'));
 el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-play]'?{dataset:{play:e3}}:null}});
 await until(()=>playerEvents.includes('play:'+e3));assert.equal(el('videoIntro').hidden,true);el('videoClose').onclick();
 // A resumed episode must not replay the intro.
 const introCount=playerEvents.filter(v=>v==='intro').length,playCount=playerEvents.filter(v=>v==='play:'+e4).length;el('videoIntroMedia').play=()=>{playerEvents.push('intro');return Promise.resolve()};
 el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-play]'?{dataset:{play:e4}}:null}});
 await until(()=>playerEvents.filter(v=>v==='play:'+e4).length===playCount+1);assert.equal(playerEvents.filter(v=>v==='intro').length,introCount);assert.equal(el('videoIntro').hidden,true);el('videoClose').onclick();
});

test('recent history keeps ten latest unfinished videos and uses cached series art when no still exists',async()=>{
 storage.clear();persisted.clear();extra=false;
 const previousMovies=files[movie];files[movie]=Array.from({length:12},(_,i)=>({id:'RECENT_MOVIE_'+String(i).padStart(5,'0'),name:'Película reciente '+i+'.mp4',mimeType:'video/mp4',size:'1024'}));
 try{
  await boot(books);await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));
  const ns=storage.get(pointer),snap=persisted.get(ns+'snapshot');const ep=snap.sections.series.find(i=>i.id==='SERIES_TEST_EPISODE_002');assert(ep);
  const prefs=Object.fromEntries(snap.sections.movies.map((m,i)=>[m.id,{videoPosition:20,videoDuration:100,videoUpdatedAt:i+1}]));
  prefs[snap.sections.movies[0].id]={videoPosition:100,videoDuration:100,videoUpdatedAt:100};prefs[ep.id]={videoPosition:22,videoDuration:100,videoUpdatedAt:99};persisted.set(ns+'preferences',prefs);
  persisted.set(ns+'series-meta:'+ep.group,{poster:'https://static.tvmaze.com/uploads/images/medium_portrait/1/2.jpg',link:'https://www.tvmaze.com/shows/1'});
  const cachedStart=network.filter(p=>p.startsWith('/drive/v3/')).length;await boot();await until(()=>el('login').hidden&&el('resumeList').innerHTML.includes('Serie de ejemplo'));
  assert.equal((el('resumeList').innerHTML.match(/data-resume="/g)||[]).length,10);assert.match(el('resumeList').innerHTML,/Película reciente 11/);assert.doesNotMatch(el('resumeList').innerHTML,/RECENT_MOVIE_00000/);assert.equal(el('homeResume').hidden,false);await until(()=>{el('homeBtn').onclick();return el('resumeList').innerHTML.includes('https://static.tvmaze.com/uploads/images/medium_portrait/1/2.jpg')});assert.match(el('resumeList').innerHTML,/resume-poster/);assert.equal(network.filter(p=>p.startsWith('/drive/v3/')).length,cachedStart,'cached home should not read Drive for movie stills until reconnected');sectionClick('movies');contextClick('filter','watching');assert.equal(el('mediaHeading').textContent,'Películas en curso');assert.doesNotMatch(el('mediaGrid').innerHTML,/RECENT_MOVIE_00000/);assert.match(el('mediaGrid').innerHTML,/RECENT_MOVIE_00011/);el('mediaReset').onclick();assert.match(el('mediaGrid').innerHTML,/RECENT_MOVIE_00000/);
 }finally{files[movie]=previousMovies;}
});

test('cinematic details resume progress and autoplay respects preference, seasons, end of series and movies',async()=>{
 storage.clear();persisted.clear();extra=false;globalThis.playerEvents=[];
 const e1='AUTO_TEST_EPISODE_001',e2='AUTO_TEST_EPISODE_002',e3='AUTO_TEST_EPISODE_003',m='AUTO_TEST_MOVIE_12345',showFolder='AUTO_TEST_SHOW_123456';
 const oldSeries=files[series],oldMovies=files[movie];dirs.push(folder(showFolder,'Serie de continuidad (2021)',[series]));
 files[series]=[folder(showFolder,'Serie de continuidad (2021)',[series])];files[showFolder]=[
  {id:e1,name:'1x01 Inicio.mkv',mimeType:'video/mkv',size:'1024'},
  {id:e2,name:'1x02 Segundo.mkv',mimeType:'video/mkv',size:'1024'},
  {id:e3,name:'2x01 Final.mkv',mimeType:'video/mkv',size:'1024'}
 ];files[movie]=[{id:m,name:'Película cinematográfica.mp4',mimeType:'video/mp4',size:'1024'}];
 const click=(id,selector,dataset)=>el(id).onclick({target:{closest:sel=>sel===selector?{dataset}:null}});
 const finishIntro=async id=>{await until(()=>playerEvents.includes('prepare:'+id));if(!el('videoIntro').hidden)el('videoIntroSkip').onclick();await until(()=>playerEvents.includes('play:'+id));};
 try{
  await boot(books,true);await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));document.hidden=false;
  const ns=storage.get(pointer);
  sectionClick('series');click('mediaGrid','[data-series]',{series:'Serie de continuidad (2021)'});
  assert.match(el('seriesHero').innerHTML,/feature-stage feature-series/);
  assert.match(el('seriesHero').innerHTML,/seriesAutoNext.*checked/);
  assert.match(el('seriesHero').innerHTML,new RegExp('data-hero-play="'+e1+'"'));
  click('seriesHero','[data-hero-play]',{heroPlay:e1});await finishIntro(e1);
  assert.equal(el('videoAutoNextRow').hidden,false);assert.equal(el('videoAutoNext').checked,true);
  el('videoPlayer').requestFullscreen=async()=>{document.fullscreenElement=el('videoPlayer')};await el('videoFullscreen').onclick();
  const finishOld=globalThis.mockFinish;globalThis.mockPosition(69);assert.equal(el('videoNextPrompt').hidden,true);globalThis.mockPosition(70);assert.equal(el('videoNextPrompt').hidden,false);assert.equal(el('videoNextPromptLabel').textContent,'T1 · E02');
 globalThis.mockPosition(55);assert.equal(el('videoNextPrompt').hidden,true,'seek away from credits hides prompt');globalThis.mockPosition(80);el('videoNextPrompt').onclick();await finishIntro(e2);assert.equal(el('videoNextPrompt').hidden,true,'next episode resets prompt');
  assert.equal(document.fullscreenElement,el('videoPlayer'));assert.equal(persisted.get(ns+'preferences')[e1].videoPosition,100);
  const count=playerEvents.length;finishOld();await new Promise(r=>setTimeout(r,10));assert.equal(playerEvents.length,count,'stale end callback must not switch the active episode');
  // Auto-advance across season boundary.
  globalThis.mockPosition(76);assert.equal(el('videoNextPromptLabel').textContent,'T2 · E01');globalThis.mockFinish();await finishIntro(e3);globalThis.mockPosition(95);assert.equal(el('videoNextPrompt').hidden,true,'no next prompt for last episode');assert.match(el('videoTitle').textContent,/T2 · E01/);
  globalThis.mockFinish();await new Promise(r=>setTimeout(r,10));el('videoAutoNext').onchange({target:{checked:false}});assert.equal(storage.get('alojo-video-next-v1'),'off');
  assert.equal(playerEvents.filter(x=>x==='play:'+e1).length,1);assert.equal(el('videoNext').hidden,true);
  document.exitFullscreen=async()=>{document.fullscreenElement=null};el('videoClose').onclick();assert.match(el('seriesHero').innerHTML,/Volver a ver/);
  // Replaying with auto-next disabled stops even when a following episode exists.
  click('seriesHero','[data-hero-play]',{heroPlay:e1});await until(()=>playerEvents.filter(x=>x==='prepare:'+e1).length===2);el('videoIntroSkip').onclick();await until(()=>playerEvents.filter(x=>x==='play:'+e1).length===2);
  assert.equal(el('videoAutoNext').checked,false);globalThis.mockPosition(85);assert.equal(el('videoNextPrompt').hidden,false,'manual skip works even when autoplay off');globalThis.mockFinish();await new Promise(r=>setTimeout(r,10));assert.equal(playerEvents.filter(x=>x==='play:'+e2).length,1);assert.equal(el('videoNext').hidden,false);el('videoNext').onclick();await until(()=>playerEvents.filter(x=>x==='prepare:'+e2).length===2);el('videoIntroSkip').onclick();await until(()=>playerEvents.filter(x=>x==='play:'+e2).length===2);
  el('videoClose').onclick();assert.match(el('seriesHero').innerHTML,/Reanudar/);assert.match(el('seriesHero').innerHTML,new RegExp('data-hero-play="'+e2+'"'));el('homeBtn').onclick();sectionClick('movies');click('mediaGrid','[data-open]',{open:m});assert.match(el('detailBody').innerHTML,/feature-stage feature-movie/);assert.match(el('detailBody').innerHTML,/Reproducir/);
  click('detailBody','[data-play]',{play:m});await finishIntro(m);assert.equal(el('videoAutoNextRow').hidden,true);globalThis.mockPosition(85);assert.equal(el('videoNextPrompt').hidden,true,'movies never get episode prompt');globalThis.mockPosition(2);el('videoClose').onclick();assert.match(el('detailBody').innerHTML,/Reanudar/);assert.match(el('detailBody').innerHTML,/feature-progress/);assert.match(el('detailBody').innerHTML,/Desde el inicio/);
  const intros=playerEvents.filter(x=>x==='intro').length;click('detailBody','[data-play]',{play:m});await until(()=>playerEvents.filter(x=>x==='play:'+m).length===2);assert.equal(playerEvents.filter(x=>x==='intro').length,intros,'resume skips intro');el('videoClose').onclick();
  click('detailBody','[data-restart]',{restart:m});await until(()=>playerEvents.filter(x=>x==='prepare:'+m).length===3);assert.equal(el('videoIntro').hidden,false);el('videoIntroSkip').onclick();await until(()=>playerEvents.filter(x=>x==='play:'+m).length===3);globalThis.mockFinish();el('videoClose').onclick();assert.match(el('detailBody').innerHTML,/Volver a ver/);
  await boot();await until(()=>el('login').hidden);assert.equal(storage.get('alojo-video-next-v1'),'off');sectionClick('series');click('mediaGrid','[data-series]',{series:'Serie de continuidad (2021)'});assert.doesNotMatch(el('seriesHero').innerHTML,/seriesAutoNext[^>]*checked/);
 }finally{files[series]=oldSeries;files[movie]=oldMovies;delete files[showFolder];}
});

test('open player acquires screen wake lock even on pause, restores it on return, and releases it on exit',async()=>{
 storage.clear();persisted.clear();extra=true;globalThis.playerEvents=[];
 const old=Object.getOwnPropertyDescriptor(navigator,'wakeLock'),locks=[];
 Object.defineProperty(navigator,'wakeLock',{configurable:true,value:{request:async type=>{
  assert.equal(type,'screen');const listeners=[];const sentinel={released:false,addEventListener(name,fn){if(name==='release')listeners.push(fn)},async release(){this.released=true;listeners.forEach(fn=>fn())}};locks.push(sentinel);return sentinel;
 }}});
 try{
  await boot(books,true);await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));document.hidden=false;assert.equal(locks.length,0);
  sectionClick('movies');el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-open]'?{dataset:{open:'MOVIE_TEST_FILE_12345'}}:null}});
  el('detailBody').onclick({target:{closest:sel=>sel==='[data-play]'?{dataset:{play:'MOVIE_TEST_FILE_12345'}}:null}});
  await until(()=>locks.length===1);assert.equal(locks[0].released,false);assert.equal(el('videoIntro').hidden,false);
  el('videoIntroSkip').onclick();await until(()=>playerEvents.includes('play:MOVIE_TEST_FILE_12345'));el('videoPlay').onclick();assert.equal(locks[0].released,false,'paused player must stay awake');
  document.hidden=true;document.dispatchEvent({type:'visibilitychange'});await until(()=>locks[0].released);
  document.hidden=false;document.dispatchEvent({type:'visibilitychange'});await until(()=>locks.length===2);assert.equal(locks[1].released,false);
  el('videoClose').onclick();await until(()=>locks[1].released);assert.equal(el('videoPlayer').hidden,true);
 }finally{if(old)Object.defineProperty(navigator,'wakeLock',old);else delete navigator.wakeLock;extra=false;}
});

test('resume shows connection feedback immediately, verifies access, then plays before an overdue scan',async()=>{
 storage.clear();persisted.clear();extra=false;globalThis.playerEvents=[];
 const m='RESUME_WAIT_MOVIE_12345',ep='RESUME_WAIT_EPISODE_12345',show='RESUME_WAIT_SHOW_12345';
 const oldMovies=files[movie],oldSeries=files[series];dirs.push(folder(show,'Serie de espera (2025)',[series]));
 files[movie]=[{id:m,name:'Película de espera.mp4',mimeType:'video/mp4',size:'1024'}];
 files[series]=[folder(show,'Serie de espera (2025)',[series])];
 files[show]=[{id:ep,name:'1x01 Prueba.mkv',mimeType:'video/x-matroska',size:'1024'}];
 const click=(id,selector,dataset)=>el(id).onclick({target:{closest:sel=>sel===selector?{dataset}:null}});
 const delayedGoogle=()=>{let flow;google.accounts.oauth2.initTokenClient=opts=>{flow=opts;return{requestAccessToken(config){prompts.push(config);authCalls++;}}};return()=>flow;};
 const cachedBoot=async()=>{await boot('',true);await until(()=>el('login').hidden&&!el('reconnectBtn').disabled&&el('homeResume').hidden===false);return delayedGoogle();};
 try{
  await boot(books,true);await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));
  const ns=storage.get(pointer),snap=persisted.get(ns+'snapshot');snap.lastSync=Date.now()-600000;persisted.set(ns+'snapshot',snap);
  persisted.set(ns+'preferences',{[m]:{videoPosition:42,videoDuration:100,videoUpdatedAt:2},[ep]:{videoPosition:30,videoDuration:100,videoUpdatedAt:1}});
  let getFlow=await cachedBoot();
  const start=network.length,authStart=authCalls;
  const fetchDrive=globalThis.fetch;let release;
  const gate=new Promise(r=>{release=r});
  globalThis.fetch=async(raw,...args)=>{if(new URL(raw).pathname==='/drive/v3/files/'+root)await gate;return fetchDrive(raw,...args);};
  click('resumeList','[data-resume]',{resume:m});
  assert.equal(el('videoConnect').open,true,'feedback opens synchronously on the very first tap');
  assert.equal(el('videoConnectStatus').textContent,'Conectando con Google…');
  assert.match(el('videoConnectTitle').textContent,/Película de espera/);
  assert.equal(el('videoPlayer').hidden,true);
  click('resumeList','[data-resume]',{resume:m});assert.equal(authCalls,authStart+1,'no duplicate auth flow');
  const authorized=getFlow().callback({access_token:'NOT_PERSISTED_TOKEN',expires_in:3600});
  await until(()=>el('videoConnectStatus').textContent==='Verificando acceso a tu biblioteca…');
  assert.equal(el('videoConnect').open,true);assert(!playerEvents.includes('prepare:'+m));
  release();await authorized;await until(()=>playerEvents.includes('play:'+m));
  assert.equal(el('videoConnect').open,false);assert.equal(el('videoPlayer').hidden,false);
  assert.equal(el('videoSeek').value,42,'resume keeps the previous position');
  assert(!playerEvents.includes('intro'),'resumed video does not replay intro');
  assert.deepEqual(network.slice(start),['/drive/v3/about','/drive/v3/files/'+root],'overdue scan must not block playback');
  document.hidden=false;document.dispatchEvent({type:'visibilitychange'});assert.deepEqual(network.slice(start),['/drive/v3/about','/drive/v3/files/'+root],'automatic scan stays deferred while playing');
  history.back();assert.equal(el('videoPlayer').hidden,true);assert.equal(el('homePanel').hidden,false);assert.equal(el('videoConnect').open,false);assert.equal(el('backBtn').hidden,true,'connection entry is replaced by player, not stacked');
  document.dispatchEvent({type:'visibilitychange'});await until(()=>network.slice(start).includes('/drive/v3/files')&&!el('addBtn').disabled);

  // Cancellation from the series detail cannot trigger playback when Google responds later.
  getFlow=await cachedBoot();sectionClick('series');click('mediaGrid','[data-series]',{series:'Serie de espera (2025)'});
  assert.match(el('seriesHero').innerHTML,/Reanudar/);click('seriesHero','[data-hero-play]',{heroPlay:ep});
  assert.equal(el('videoConnect').open,true);el('videoConnectCancel').onclick();assert.equal(el('videoConnect').open,false);assert.equal(el('seriesDetail').hidden,false);
  await getFlow().callback({access_token:'NOT_PERSISTED_TOKEN',expires_in:3600});
  assert(!playerEvents.includes('prepare:'+ep),'a late Google response cannot play a cancelled episode');

  // A blocked popup closes the loader and restores the movie detail; retry remains available.
  getFlow=await cachedBoot();sectionClick('movies');click('mediaGrid','[data-open]',{open:m});
  click('detailBody','[data-play]',{play:m});assert.equal(el('videoConnect').open,true);getFlow().error_callback();
  assert.equal(el('videoConnect').open,true);assert.equal(el('videoConnectSpinner').hidden,true);assert.equal(el('videoPlayer').hidden,true);assert.equal(el('detail').open,true);assert.match(el('videoConnectStatus').textContent,/se cerró o fue bloqueada/);
  assert.equal(el('videoConnectCancel').textContent,'Cerrar');el('videoConnectCancel').onclick();assert.equal(el('videoConnect').open,false);
  click('detailBody','[data-play]',{play:m});assert.equal(el('videoConnect').open,true);history.back();assert.equal(el('videoConnect').open,false);assert.equal(el('detail').open,true);
  await getFlow().callback({access_token:'NOT_PERSISTED_TOKEN',expires_in:3600});
  assert.equal(playerEvents.filter(x=>x==='play:'+m).length,1);
 }finally{files[movie]=oldMovies;files[series]=oldSeries;delete files[show];}
});

test('music hierarchy, saved cover fallback, playback after Google reconnect, queue and independent navigation',async()=>{
 storage.clear();persisted.clear();extra=false;globalThis.playerEvents=[];
 const artist='MUSIC_APP_ARTIST_12345',album='MUSIC_APP_ALBUM_123456',secondAlbum='MUSIC_APP_ALBUM_222222',a='MUSIC_APP_TRACK_111111',b='MUSIC_APP_TRACK_222222',c='MUSIC_APP_TRACK_333333',cover='MUSIC_APP_COVER_123456';
 const old=files[music];dirs.push(folder(artist,'Artista demo',[music]),folder(album,'Primer disco',[artist]),folder(secondAlbum,'Segundo disco',[artist]));
 files[music]=[folder(artist,'Artista demo',[music])];files[artist]=[folder(album,'Primer disco',[artist]),folder(secondAlbum,'Segundo disco',[artist])];
 files[album]=[{id:a,name:'01 - Artista demo - Uno.mp3',mimeType:'audio/mpeg',size:'10',modifiedTime:'test1'},{id:b,name:'02 - Artista demo - Dos.mp3',mimeType:'audio/mpeg',size:'10',modifiedTime:'test1'},{id:cover,name:'Portada.jpg',mimeType:'image/jpeg',size:'4',modifiedTime:'test2'}];
 files[secondAlbum]=[{id:c,name:'Otro tema.mp3',mimeType:'audio/mpeg',size:'10'}];
 const click=(id,selector,dataset)=>el(id).onclick({target:{closest:sel=>sel===selector?{dataset}:null}});
 try{
  await boot(books,true);await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));
  const ns=storage.get(pointer);const snap=persisted.get(ns+'snapshot');assert.equal(snap.sections.music.length,3);assert.equal(snap.sections.music.find(t=>t.id===a).musicCover.id,cover);
  persisted.set(ns+'music-cover:'+cover+':test2',new Blob(['fake-cover'],{type:'image/jpeg'}));
  persisted.set(ns+'music-tag:'+b+':test1',{title:'Dos etiquetada',trackNumber:2,artist:'Artista demo',picture:null});
  await boot('',true);await until(()=>el('login').hidden&&!el('reconnectBtn').disabled);
  const originalFetch=globalThis.fetch,rawReads=[];globalThis.fetch=async(raw,opt)=>{const u=new URL(raw);if(u.searchParams.get('alt')==='media'){rawReads.push([u.pathname,opt.headers.Authorization]);return new Response(new Uint8Array(10),{headers:{'content-type':'audio/mpeg'}});}return originalFetch(raw,opt);};
  sectionClick('music');assert.match(el('mediaGrid').innerHTML,/Artista demo.*Primer disco.*Segundo disco/);
  click('mediaGrid','[data-music-artist]',{musicArtist:'artista demo'});assert.match(el('mediaGrid').innerHTML,/Discografía/);
  click('mediaGrid','[data-music-album]',{musicAlbum:'folder:'+album});assert.match(el('mediaGrid').innerHTML,/Reproducir.*Aleatorio/);await until(()=>el('mediaGrid').innerHTML.includes('Dos etiquetada')&&el('mediaGrid').innerHTML.includes('blob:'));
  let authFlow;google.accounts.oauth2.initTokenClient=opts=>{authFlow=opts;return{requestAccessToken(){}}};
  click('mediaGrid','[data-music-track]',{musicTrack:a});assert.equal(el('musicDialog').open,true);assert.equal(el('musicMini').hidden,false);await until(()=>!!authFlow);assert.match(el('musicNowStatus').textContent,/Google/);assert.equal(rawReads.length,0);
  await authFlow.callback({access_token:'NOT_PERSISTED_TOKEN',expires_in:3600});await until(()=>!el('musicAudio').paused);
  assert.equal(el('musicNowTitle').textContent,'Uno');assert(rawReads.every(x=>x[1]==='Bearer NOT_PERSISTED_TOKEN'));
  el('musicAudio').emit('ended');await until(()=>el('musicNowTitle').textContent==='Dos etiquetada'&&!el('musicAudio').paused);
  el('musicNowFavorite').onclick();await until(()=>persisted.get(ns+'preferences')?.[b]?.favorite);
  assert.equal(el('musicQueueCount').textContent,'2 de 2');
  assert.equal((el('musicQueue').innerHTML.match(/data-music-queue=/g)||[]).length,2,'previous songs stay in the queue');
  assert.match(el('musicQueue').innerHTML,new RegExp('data-music-queue="'+a+'" aria-current="false"'));
  assert.match(el('musicQueue').innerHTML,new RegExp('data-music-queue="'+b+'" aria-current="true"'));
  click('musicQueue','[data-music-queue]',{musicQueue:a});await until(()=>el('musicNowTitle').textContent==='Uno'&&!el('musicAudio').paused);
  assert.equal(el('musicQueueCount').textContent,'1 de 2');
  click('musicQueue','[data-music-queue]',{musicQueue:b});await until(()=>el('musicNowTitle').textContent==='Dos etiquetada'&&!el('musicAudio').paused);
  el('musicAudio').currentTime=35;el('musicPrevious').onclick();await until(()=>el('musicNowTitle').textContent==='Uno'&&!el('musicAudio').paused);
  assert.equal(el('musicQueueCount').textContent,'1 de 2');
  el('musicMinimize').onclick();assert.equal(el('musicDialog').open,false);assert.equal(el('musicMini').hidden,false);assert.equal(el('musicAudio').paused,false);
  history.back();assert.match(el('mediaGrid').innerHTML,/Discografía/);history.back();assert.match(el('mediaGrid').innerHTML,/Artistas/);sectionClick('books');assert.equal(el('musicAudio').paused,false,'audio continues while browsing');
  el('musicMiniPlay').onclick();assert.equal(el('musicAudio').paused,true);el('musicStop').onclick();assert.equal(el('musicMini').hidden,true);
 }finally{files[music]=old;delete files[artist];delete files[album];delete files[secondAlbum];}
});

test('film catalog shows matched portrait, cinematic metadata, play and caches the fiche per account',async()=>{
 storage.clear();persisted.clear();extra=false;
 const oldMovies=files[movie],id='FILM_FICHE_TEST_12345';
 files[movie]=[{id,name:'Example Film (2024).mkv',mimeType:'video/x-matroska'}];
 try{
  await boot(books);await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));
  const previousFetch=globalThis.fetch,seed={id:'tt1234567',type:'movie',name:'Example Film',releaseInfo:'2024',poster:'https://images.metahub.space/poster/medium/tt1234567/img'};
  globalThis.fetch=async(raw,opts)=>{const u=new URL(raw);if(u.hostname==='v3-cinemeta.strem.io')return new Response(JSON.stringify(u.pathname.includes('/catalog/')?{metas:[seed]}:{meta:{...seed,background:'https://image.tmdb.org/t/p/original/sample.jpg',description:'Test plot',runtime:'97 min',genres:['Drama'],director:['Test Director'],cast:['Test Actor']}}));return previousFetch(raw,opts);};
  sectionClick('movies');await until(()=>el('mediaGrid').innerHTML.includes(seed.poster));
  assert.match(el('mediaGrid').innerHTML,/movie-poster/);assert.match(el('mediaGrid').innerHTML,/2024 · 97 min/);
  el('mediaGrid').onclick({target:{closest:s=>s==='[data-open]'?{dataset:{open:id}}:null}});
  assert.match(el('detailBody').innerHTML,/Test plot/);assert.match(el('detailBody').innerHTML,/Test Director/);assert.match(el('detailBody').innerHTML,/image\.tmdb\.org/);assert.match(el('detailBody').innerHTML,/Reproducir/);assert.doesNotMatch(el('detailBody').innerHTML,/episode-list|Temporadas/);
  await until(()=>[...persisted.keys()].some(k=>k.includes('movie-meta:v2:'+id)));
  await boot();await until(()=>el('login').hidden);sectionClick('movies');await until(()=>el('mediaGrid').innerHTML.includes(seed.poster));assert.match(el('mediaGrid').innerHTML,/97 min/);
 }finally{files[movie]=oldMovies;}
});

test('private poster file supplies correct independent film art immediately and survives cached start',async()=>{
 storage.clear();persisted.clear();extra=false;
 const oldMovies=files[movie],id='PRIVATE_FILM_TEST_12345',manifest='PRIVATE_MOVIE_MANIFEST_12345',poster='https://image.tmdb.org/t/p/w500/sample.jpg';
 files[movie]=[{id,name:'Independent Short.mkv',mimeType:'video/x-matroska'},{id:manifest,name:'alojo-peliculas.json',mimeType:'application/json',size:'500'}];
 try{
  await boot(books);const original=globalThis.fetch;
  globalThis.fetch=async(raw,opts)=>{const u=new URL(raw);if(u.pathname.endsWith('/'+manifest)&&u.searchParams.get('alt')==='media')return new Response(JSON.stringify({version:1,entries:[{fileId:id,id:'tt1234567',title:'Independent Short',poster,year:2014,genres:['Cortometraje'],summary:'Private synopsis'}]}));return original(raw,opts);};
  await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));sectionClick('movies');
  assert.match(el('mediaGrid').innerHTML,/sample\.jpg/);assert.match(el('mediaGrid').innerHTML,/2014/);assert.equal(el('count-movies').textContent,'1');assert.doesNotMatch(el('mediaGrid').innerHTML,/alojo-peliculas\.json/);
  el('mediaGrid').onclick({target:{closest:s=>s==='[data-open]'?{dataset:{open:id}}:null}});assert.match(el('detailBody').innerHTML,/Private synopsis/);assert.match(el('detailBody').innerHTML,/Reproducir/);assert.match(el('detailBody').innerHTML,/Ficha privada de Drive/);
  await boot();await until(()=>el('login').hidden);sectionClick('movies');assert.match(el('mediaGrid').innerHTML,/sample\.jpg/);
 }finally{files[movie]=oldMovies;}
});

test('movie folders unfold only the selected collection and current level in dropdown and sidebar',async()=>{
 storage.clear();persisted.clear();
 const previous=files[movie],collection='COLLECTION_TEST_1234',saga='NESTED_SAGA_TEST_1234',trilogy='TRILOGY_TEST_12345',other='COLLECTION_OTHER_1234',otherSaga='OTHER_SAGA_TEST_1234',a='NESTED_FILM_TEST_A1234',b='NESTED_FILM_TEST_B1234',c='NESTED_FILM_TEST_C1234',d='OTHER_FILM_TEST_D1234',e='LOOSE_FILM_TEST_E1234';
 const f1=folder(collection,'Colección de prueba',[movie]),f2=folder(saga,'Saga de prueba',[collection]),f3=folder(trilogy,'Trilogía de prueba',[saga]),f4=folder(other,'Otra colección',[movie]),f5=folder(otherSaga,'Otra saga',[other]);dirs.push(f1,f2,f3,f4,f5);
 files[movie]=[f1,f4,{id:e,name:'Película suelta (2020).mp4',mimeType:'video/mp4'}];files[collection]=[f2,{id:c,name:'Otra película (2021).mp4',mimeType:'video/mp4'}];files[saga]=[f3,{id:b,name:'Segunda película (2012).mp4',mimeType:'video/mp4'}];files[trilogy]=[{id:a,name:'Primera película (2011).mp4',mimeType:'video/mp4'}];files[other]=[f5];files[otherSaga]=[{id:d,name:'Película de otra colección (2022).mp4',mimeType:'video/mp4'}];
 try{
  await boot(books,true);await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));sectionClick('movies');
  assert.equal(el('count-movies').textContent,'5');
  assert.match(el('mediaGroup').innerHTML,/Colección de prueba \(3\)/);assert.match(el('mediaGroup').innerHTML,/Otra colección/);assert.match(el('mediaGroup').innerHTML,/Sin carpeta/);
  assert.doesNotMatch(el('mediaGroup').innerHTML,/Saga de prueba|Otra saga|Trilogía/);
  assert.doesNotMatch(el('contextNavigation').innerHTML,/Saga de prueba|Otra saga|Trilogía/);
  assert.equal(el('mediaSubgroupLabel').hidden,true);
  el('mediaGroup').onchange({target:{value:'Colección de prueba'}});
  assert.equal(el('mediaSubgroupLabel').hidden,false);assert.match(el('mediaSubgroup').innerHTML,/Saga de prueba \(2\)/);
  assert.doesNotMatch(el('mediaSubgroup').innerHTML,/Otra saga|Trilogía/);
  assert.match(el('contextNavigation').innerHTML,/Saga de prueba/);assert.doesNotMatch(el('contextNavigation').innerHTML,/Otra saga|Trilogía/);
  assert.match(el('mediaGrid').innerHTML,new RegExp(c));assert.doesNotMatch(el('mediaGrid').innerHTML,new RegExp(d));
  contextClick('group','Colección de prueba / Saga de prueba');
  assert.equal(el('mediaGroup').value,'Colección de prueba');
  assert.match(el('mediaSubgroup').innerHTML,/Trilogía de prueba/);
  assert.match(el('mediaGrid').innerHTML,new RegExp(a));assert.match(el('mediaGrid').innerHTML,new RegExp(b));assert.doesNotMatch(el('mediaGrid').innerHTML,new RegExp(c));
  el('mediaSubgroup').onchange({target:{value:'Colección de prueba / Saga de prueba / Trilogía de prueba'}});
  assert.match(el('mediaGrid').innerHTML,new RegExp(a));assert.doesNotMatch(el('mediaGrid').innerHTML,new RegExp(b));
  el('mediaSubgroup').onchange({target:{value:'Colección de prueba'}});
  assert.match(el('mediaResult').textContent,/3 películas/);
  el('mediaGroup').onchange({target:{value:'Otra colección'}});
  assert.equal(el('mediaSubgroup').value,'Otra colección');assert.match(el('mediaSubgroup').innerHTML,/Otra saga/);assert.doesNotMatch(el('mediaSubgroup').innerHTML,/Saga de prueba/);
  assert.match(el('mediaGrid').innerHTML,new RegExp(d));assert.doesNotMatch(el('mediaGrid').innerHTML,new RegExp(a));
  el('mediaGroup').onchange({target:{value:'Sin carpeta'}});
  assert.equal(el('mediaSubgroupLabel').hidden,true);assert.match(el('mediaGrid').innerHTML,new RegExp(e));
  el('mediaGroup').onchange({target:{value:''}});assert.equal(el('mediaSubgroupLabel').hidden,true);assert.match(el('mediaResult').textContent,/5 películas/);
 }finally{files[movie]=previous;for(const id of [collection,saga,trilogy,other,otherSaga])delete files[id];for(const f of [f1,f2,f3,f4,f5])dirs.splice(dirs.indexOf(f),1);}
});

test('movie search offers selectable posters, leaves prior fiche unchanged on failure and remembers explicit selection',async()=>{
 storage.clear();persisted.clear();extra=false;
 const old=files[movie],id='MOVIE_SEARCH_TEST_12345',poster='https://image.tmdb.org/t/p/w500/second.jpg';
 files[movie]=[{id,name:'Example Hero 2 (2021).mp4',mimeType:'video/mp4',size:'1024'}];
 const seed={id:'tt2000002',type:'movie',name:'Example Hero: The Return',releaseInfo:'2021',poster},first={id:'tt2000001',type:'movie',name:'Example Hero',releaseInfo:'2018',poster:'https://image.tmdb.org/t/p/w500/first.jpg'};
 const setupProvider=()=>{const original=globalThis.fetch;globalThis.fetch=async(raw,opts)=>{const u=new URL(raw);
  if(u.hostname==='v3-cinemeta.strem.io'){
   if(u.pathname.includes('/catalog/'))return new Response(JSON.stringify({metas:decodeURIComponent(u.pathname).endsWith('search=Example Hero.json')?[first,seed]:[]}));
   if(u.pathname.includes('/meta/movie/tt2000002'))return new Response(JSON.stringify({meta:{...seed,description:'The correct sequel.',runtime:'97 min'}}));
   return new Response('{}');
  }return original(raw,opts);
 };};
 const search=async value=>{el('movieLookupInput').value=value;el('movieLookupInput').oninput();await el('movieLookupForm').onsubmit({preventDefault(){}});};
 try{
  await boot(books);setupProvider();await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));sectionClick('movies');
  el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-open]'?{dataset:{open:id}}:null}});
  assert.equal(el('movieLookupPanel').hidden,false);assert.match(el('movieLookupInput').value,/Example Hero 2 \(2021\)/);
  await search('Not found');assert.match(el('movieLookupStatus').textContent,/No encontramos resultados/);
  assert.match(el('detailBody').innerHTML,/Example Hero 2/);
  await search('Example Hero 2 (2021)');
  assert.match(el('movieLookupResults').innerHTML,/tt2000002/);assert.match(el('movieLookupResults').innerHTML,/Example Hero: The Return/);assert.doesNotMatch(el('movieLookupResults').innerHTML,/tt2000001/);assert.match(el('movieLookupTmdb').href,/themoviedb\.org\/search\?query=Example%20Hero%202/);assert.match(el('movieLookupResults').innerHTML,/second\.jpg/);
  assert.doesNotMatch(el('detailBody').innerHTML,/The correct sequel/,'results are not applied until explicit selection');
  await el('movieLookupResults').onclick({target:{closest:sel=>sel==='[data-movie-candidate]'?{dataset:{movieCandidate:'tt2000002'}}:null}});
  assert.equal(el('movieLookupPanel').hidden,true);assert.match(el('detailBody').innerHTML,/Example Hero: The Return/);assert.match(el('detailBody').innerHTML,/The correct sequel/);assert.match(el('mediaGrid').innerHTML,/second\.jpg/);
  await until(()=>[...persisted.entries()].some(([key,v])=>key.includes('movie-meta:v2:'+id)&&v?.manual&&v?.id==='tt2000002'));
  // Reopen while disconnected: the selected fiche must still display.
  await boot();await until(()=>el('login').hidden);sectionClick('movies');await until(()=>el('mediaGrid').innerHTML.includes(poster));assert.match(el('mediaGrid').innerHTML,/Example Hero: The Return/);
 }finally{files[movie]=old;}
});

test('saved manual movie fiche gets Spanish text in background without replacing the original poster',async()=>{
 storage.clear();persisted.clear();extra=false;
 const old=files[movie],id='SPANISH_MOVIE_TEST_12345',imdb='tt2345678',poster='https://image.tmdb.org/t/p/w500/selected.jpg';
 files[movie]=[{id,name:'Example Movie (2021).mp4',mimeType:'video/mp4'}];
 try{
  await boot(books);await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));
  const key=storage.get(pointer)+'movie-meta:v2:'+id+':Example Movie:2021';
  persisted.set(key,{id:imdb,manual:true,title:'Example Movie',originalTitle:'Example Movie',year:2021,summary:'English text.',summaryLanguage:'en',poster,link:'https://www.imdb.com/title/'+imdb+'/'});
  await boot();await until(()=>el('login').hidden);const orig=globalThis.fetch;
  const claim=v=>[{mainsnak:{datavalue:{value:v}}}];
  let complete;const wait=new Promise(r=>complete=r);
  globalThis.fetch=async(raw,opts)=>{const u=new URL(raw);if(u.hostname==='www.wikidata.org'){
    await wait;
    return new Response(JSON.stringify(u.searchParams.get('list')==='search'?{query:{search:[{title:'Q876'}]}}:{entities:{Q876:{id:'Q876',claims:{P345:claim(imdb),P31:claim({id:'Q11424'})},labels:{es:{value:'Película de ejemplo'}},sitelinks:{eswiki:{title:'Película de ejemplo'}}}}}));
   }if(u.hostname==='es.wikipedia.org')return new Response(JSON.stringify({query:{pages:{876:{pageid:876,title:'Película de ejemplo',pageprops:{wikibase_item:'Q876'},extract:'Descripción española.'}}}}));return orig(raw,opts);
  };
  sectionClick('movies');await until(()=>el('mediaGrid').innerHTML.includes(poster));assert.match(el('mediaGrid').innerHTML,/Example Movie/);
  complete();await until(()=>el('mediaGrid').innerHTML.includes('Película de ejemplo'));assert.match(el('mediaGrid').innerHTML,/selected\.jpg/);
  await until(()=>persisted.get(key)?.summaryLanguage==='es');assert.equal(persisted.get(key).manual,true);assert.equal(persisted.get(key).id,imdb);assert.equal(persisted.get(key).poster,poster);
  el('mediaGrid').onclick({target:{closest:s=>s==='[data-open]'?{dataset:{open:id}}:null}});assert.match(el('detailBody').innerHTML,/Descripción española/);
 }finally{files[movie]=old;}
});

test('TMDB connection stays out of saved catalog and manual direct-link search persists official fiche without rebuilding filters',async()=>{
 storage.clear();persisted.clear();extra=false;
 const old=files[movie],id='TMDB_TEST_MOVIE_12345',secret='mockHeader.mockPayloadForTestingNoRealCredential.mockSignature',tokenKey='alojo-mora:tmdb-personal-token:v1';
 files[movie]=[{id,name:'Example Film (2024).mp4',mimeType:'video/mp4'}];
 try{
  await boot(books);const original=globalThis.fetch;
  const body={id:652754,title:'Película de ejemplo',original_title:'Example Film',release_date:'2024-01-01',poster_path:'/official.jpg',overview:'Sinopsis de prueba',original_language:'es'};
  globalThis.fetch=async(raw,opts)=>{const u=new URL(raw);if(u.hostname!=='api.themoviedb.org')return original(raw,opts);assert.equal(opts.headers.Authorization,'Bearer '+secret);assert(!raw.includes(secret));return new Response(JSON.stringify(u.pathname.endsWith('/configuration')?{images:{secure_base_url:'https://image.tmdb.org/t/p/'}}:u.pathname.endsWith('/search/movie')?{results:[]}:body));};
  await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));el('profileBtn').onclick();
  el('tmdbToken').value=secret;el('tmdbRemember').checked=false;await el('tmdbConnect').onclick();
  assert.match(el('tmdbStatus').textContent,/TMDB conectado/);assert.equal(el('tmdbToken').value,'');assert(!storage.has(tokenKey));assert(!JSON.stringify([...storage,...persisted]).includes(secret));
  el('tmdbToken').value=secret;el('tmdbRemember').checked=true;await el('tmdbConnect').onclick();assert.equal(storage.get(tokenKey),secret);assert(!JSON.stringify([...persisted]).includes(secret));history.back();
  sectionClick('movies');let updates=0,markup=el('mediaGroup').innerHTML;
  Object.defineProperty(el('mediaGroup'),'innerHTML',{get:()=>markup,set(v){updates++;markup=v;},configurable:true});
  el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-open]'?{dataset:{open:id}}:null}});
  el('movieLookupInput').value='https://www.themoviedb.org/movie/652754-z';el('movieLookupInput').oninput();await el('movieLookupForm').onsubmit({preventDefault(){}});
  assert.match(el('movieLookupResults').innerHTML,/tmdb:652754/);assert.match(el('movieLookupResults').innerHTML,/official.jpg/);
  await el('movieLookupResults').onclick({target:{closest:sel=>sel==='[data-movie-candidate]'?{dataset:{movieCandidate:'tmdb:652754'}}:null}});
  assert.match(el('detailBody').innerHTML,/Película de ejemplo/);assert.match(el('mediaGrid').innerHTML,/official.jpg/);assert.equal(updates,0,'unchanged selector markup is not reassigned');
  await until(()=>[...persisted].some(([k,v])=>k.includes('movie-meta:v2:'+id)&&v?.source==='tmdb'));assert(!JSON.stringify([...persisted]).includes(secret));
  history.back();el('profileBtn').onclick();el('tmdbDisconnect').onclick();assert(!storage.has(tokenKey));assert.match(el('tmdbStatus').textContent,/desconectado/);assert([...persisted].some(([k,v])=>k.includes('movie-meta:v2:'+id)&&v?.source==='tmdb'));
 }finally{files[movie]=old;storage.clear();persisted.clear();}
});

test('cinema detail loads logo, trailer, cast and alternative cover; books choose local fiche without changing Drive',async()=>{
 storage.clear();persisted.clear();extra=false;
 const old=files[movie],id='CINEMA_TEST_MOVIE_12345',book='BOOK_TEST_FILE_12345',secret='mockHeader.mockPayloadForTestingNoRealCredential.mockSignature',booksSecret='AIza'+'b'.repeat(35);
 files[movie]=[{id,name:'Example Film (2024).mp4',mimeType:'video/mp4'}];
 try{
  await boot(books);const original=globalThis.fetch;
  const data={id:123,title:'Película de ejemplo',original_title:'Example Film',release_date:'2024-01-01',original_language:'es',poster_path:'/main.jpg',backdrop_path:'/background.jpg',overview:'Sinopsis de prueba',images:{posters:[{file_path:'/alt.jpg',iso_639_1:'en'}],logos:[{file_path:'/logo.png',iso_639_1:'es'}]},videos:{results:[{site:'YouTube',key:'abcdefghijk',official:true,type:'Trailer',iso_639_1:'es'}]},credits:{cast:[{name:'Persona de prueba',character:'Personaje',profile_path:'/portrait.jpg'}]},recommendations:{results:[{id:999,title:'Película que no tengo',poster_path:'/unowned.jpg'}]}};
  globalThis.fetch=async(raw,opts)=>{const u=new URL(raw);
   if(u.hostname==='api.themoviedb.org'){assert.equal(opts.headers.Authorization,'Bearer '+secret);return new Response(JSON.stringify(u.pathname.endsWith('/configuration')?{images:{secure_base_url:'https://image.tmdb.org/t/p/'}}:u.pathname.endsWith('/search/movie')?{results:[data]}:data));}
   if(u.hostname==='www.googleapis.com'&&u.pathname.startsWith('/books/')){assert.equal(u.searchParams.get('key'),booksSecret);return new Response(JSON.stringify({items:[{id:'BOOK_ID',volumeInfo:{title:'Edición española de prueba',authors:['Autor de prueba'],description:'Resumen de prueba',publisher:'Editorial de prueba',publishedDate:'2020',language:'es',imageLinks:{thumbnail:'https://books.google.com/books/content?id=BOOK_ID'}}}]}));}
   if(u.hostname==='openlibrary.org')return new Response(JSON.stringify({docs:[]}));
   return original(raw,opts);
  };
  await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));el('profileBtn').onclick();
  el('tmdbToken').value=secret;await el('tmdbConnect').onclick();
  el('booksApiKey').value=booksSecret;el('booksRemember').checked=false;await el('booksConnect').onclick();assert.match(el('booksStatus').textContent,/conectado/);assert(!JSON.stringify([...storage,...persisted]).includes(booksSecret));history.back();
  sectionClick('movies');await until(()=>el('mediaGrid').innerHTML.includes('main.jpg'));
  el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-open]'?{dataset:{open:id}}:null}});
  await until(()=>el('detailBody').innerHTML.includes('logo.png'));
  assert.match(el('detailBody').innerHTML,/data-trailer="abcdefghijk"/);assert.doesNotMatch(el('detailBody').innerHTML,/Descubrir en TMDB|Película que no tengo|youtube\.com\/watch/);
  assert.equal(el('trailerFrame').innerHTML,'');
  el('detailBody').onclick({target:{closest:sel=>sel==='[data-trailer]'?{dataset:{trailer:'abcdefghijk'}}:null}});
  assert.equal(el('trailerDialog').open,true);assert.match(el('trailerFrame').innerHTML,/youtube-nocookie\.com\/embed\/abcdefghijk/);
  assert.match(el('trailerFrame').innerHTML,/referrerpolicy="strict-origin-when-cross-origin"/);
  history.back();assert.equal(el('trailerDialog').open,false);assert.equal(el('trailerFrame').innerHTML,'');assert.equal(el('detail').open,true);
  el('detailBody').onclick({target:{closest:sel=>sel==='[data-trailer]'?{dataset:{trailer:'https://evil.test'}}:null}});
  assert.equal(el('trailerDialog').open,false);assert.match(el('detailBody').innerHTML,/Persona de prueba/);assert.match(el('detailBody').innerHTML,/alt\.jpg/);
  el('detailBody').onclick({target:{closest:sel=>sel==='[data-cine-poster]'?{dataset:{cinePoster:'https://image.tmdb.org/t/p/w500/alt.jpg'}}:null}});
  await until(()=>[...persisted].some(([k,v])=>k.includes('movie-meta:v2:'+id)&&v?.posterChosen));
  assert.match(el('mediaGrid').innerHTML,/alt\.jpg/);assert.equal(files[movie][0].name,'Example Film (2024).mp4');
  history.back();sectionClick('books');el('grid').onclick({target:{closest:sel=>sel==='[data-open]'?{dataset:{open:book}}:null}});
  el('detailBody').onclick({target:{closest:sel=>sel==='[data-book-lookup]'?{dataset:{bookLookup:book}}:null}});
  assert.equal(el('bookLookupPanel').hidden,false);el('bookLookupInput').value='Edición de prueba';el('bookLookupAuthor').value='Autor de prueba';await el('bookLookupForm').onsubmit({preventDefault(){}});
  assert.match(el('bookLookupResults').innerHTML,/Edición española de prueba/);await el('bookLookupResults').onclick({target:{closest:sel=>sel==='[data-book-candidate]'?{dataset:{bookCandidate:'gb:BOOK_ID'}}:null}});
  assert.equal(el('bookLookupPanel').hidden,true);assert.match(el('detailBody').innerHTML,/Edición española de prueba/);assert.match(el('detailBody').innerHTML,/Editorial de prueba/);assert.match(el('grid').innerHTML,/Edición española de prueba/);assert.equal(files[books][0].name,'Libro de prueba.pdf');
  assert(!JSON.stringify([...persisted]).includes(booksSecret));assert(!JSON.stringify([...persisted]).includes(secret));assert([...persisted].some(([k,v])=>k.includes('book:'+book)&&v?.manual));
 }finally{files[movie]=old;storage.clear();persisted.clear();}
});

test('verified reader sees published private film metadata, never re-queries providers and must reauthorize snapshot',async()=>{
 storage.clear();persisted.clear();extra=false;
 const old=files[movie],dir=dirs.find(x=>x.id===movie),id='SHARED_MOVIE_TEST_12345',manifest='SHARED_MASTER_TEST_12345',modifiedTime='2026-12-24T12:00:00.000Z';
 const raw=JSON.stringify({version:1,section:'movies',folderId:movie,entries:[{fileId:id,modifiedTime,metadata:{id:'tmdb:42',tmdbId:'42',source:'tmdb',title:'Ficha compartida',poster:'https://image.tmdb.org/t/p/w500/owner.jpg',summary:'Sinopsis del propietario'},reviewStatus:'ready'}]});
 files[movie]=[{id,name:'New Film.mp4',mimeType:'video/mp4',modifiedTime,size:'100'},{id:manifest,name:'alojo-catalogo-v1.json',mimeType:'application/json',size:String(new TextEncoder().encode(raw).length)}];
 Object.assign(dir,{ownedByMe:false,capabilities:{canEdit:false}});
 try{
  await boot(movie);
  const original=globalThis.fetch;let providers=0;
  globalThis.fetch=async(p,opts)=>{const u=new URL(p);if(u.pathname.endsWith('/'+root))return new Response('{}',{status:403});if(u.pathname.endsWith('/'+manifest)&&u.searchParams.get('alt')==='media')return new Response(raw);if(u.hostname!=='www.googleapis.com'){providers++;return new Response('{}');}return original(p,opts);};
  await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));sectionClick('movies');
  assert.match(el('mediaGrid').innerHTML,/Ficha compartida/);assert.match(el('mediaGrid').innerHTML,/owner\.jpg/);
  el('mediaGrid').onclick({target:{closest:s=>s==='[data-open]'?{dataset:{open:id}}:null}});assert.match(el('detailBody').innerHTML,/Sinopsis del propietario/);
  assert.equal(providers,0);assert.equal(el('count-books').textContent,'0');
  el('profileBtn').onclick();assert.equal(el('masterSettings').hidden,true);
  const snapshot=persisted.get(storage.get(pointer)+'snapshot');assert.equal(snapshot.requiresReauth,true);assert(!JSON.stringify(snapshot).includes('Ficha compartida'));
  await boot();await until(()=>!el('loginBtn').disabled);assert.equal(el('appShell').hidden,true);
 }finally{files[movie]=old;delete dir.ownedByMe;delete dir.capabilities;storage.clear();persisted.clear();}
});

test('owner can export an existing book fiche without exporting preferences or requesting write access',async()=>{
 storage.clear();persisted.clear();extra=false;
 const old=files[books],dir=dirs.find(x=>x.id===books),id='BOOK_TEST_FILE_12345',modifiedTime='2026-12-24T10:00:00.000Z',oldAccount=account;
 account='MASTER_OWNER_TEST';
 files[books]=[{id,name:'Libro de prueba.pdf',mimeType:'application/pdf',size:'500',modifiedTime}];
 Object.assign(dir,{ownedByMe:true,capabilities:{canEdit:true}});
 const ns='user:'+account+':'+books+':';
 persisted.set(ns+'book:'+id+':'+modifiedTime,{title:'Mi ficha guardada',author:'Autor de prueba',manual:true,cover:'https://covers.openlibrary.org/b/id/123-M.jpg',token:'DO_NOT_EXPORT'});
 persisted.set(ns+'preferences',{[id]:{favorite:true}});
 let archive=new Map(),saved;
 const oldTimer=globalThis.setTimeout;
 try{
  await boot(books);await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));
  el('profileBtn').onclick();assert.equal(el('masterSettings').hidden,false);el('masterFolder').value='0';
  window.JSZip=class{file(name,v){archive.set(name,v);}async generateAsync(){return new Blob(['fake zip']);}};
  document.createElement=()=>({click(){saved=this.download;}});
  globalThis.setTimeout=(fn,ms,...args)=>{const t=oldTimer(fn,ms,...args);if(ms===30000)t.unref?.();return t;};
  await el('masterExport').onclick();assert.equal(saved,'alojo-catalogo-books.zip');
  const raw=archive.get('alojo-catalogo-v1.json');assert(raw);const d=JSON.parse(raw);assert.equal(d.section,'books');assert.equal(d.folderId,books);assert.equal(d.entries[0].metadata.title,'Mi ficha guardada');assert(!raw.includes('favorite'));assert(!raw.includes('DO_NOT_EXPORT'));
  assert.match(el('masterStatus').textContent,/1 fichas exportadas/);assert(!network.some(x=>x.includes('upload')));
 }finally{globalThis.setTimeout=oldTimer;files[books]=old;delete dir.ownedByMe;delete dir.capabilities;account=oldAccount;storage.clear();persisted.clear();}
});

test('master access shows a reason when offline or unverified and updates an open management dialog after a fresh shared-drive scan',async()=>{
 storage.clear();persisted.clear();extra=false;
 const dir=dirs.find(x=>x.id===books);
 const original={ownedByMe:dir.ownedByMe,capabilities:dir.capabilities,driveId:dir.driveId};
 try{
  delete dir.ownedByMe;delete dir.capabilities;delete dir.driveId;
  await boot(books);await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer)&&!el('addBtn').disabled);
  el('profileBtn').onclick();assert.equal(el('masterSettings').hidden,true);assert.equal(el('masterAccess').hidden,false);assert.match(el('masterAccessStatus').textContent,/propiedad no confirmada/);
  history.back();
  await boot();await until(()=>el('login').hidden&&!el('reconnectBtn').disabled);
  el('profileBtn').onclick();assert.equal(el('masterAccess').hidden,false);assert.match(el('masterAccessStatus').textContent,/Catálogo guardado/);
  // The account is a contributor to an actual shared drive, not an ordinary reader.
  Object.assign(dir,{driveId:'SHARED_DRIVE_TEST_1234',capabilities:{canEdit:true,canAddChildren:true}});
  el('masterVerify').onclick();
  await until(()=>el('connectionText').textContent==='Conectado a Google Drive');
  el('profileBtn').onclick();
  await until(()=>!el('masterSettings').hidden&&!el('masterExport').disabled);
  assert.equal(el('masterAccess').hidden,true);assert.match(el('masterFolder').innerHTML,/Libros/);
  // A future downgrade must disable exporting after the next verification.
  history.back();dir.capabilities={canEdit:false,canAddChildren:false};
  el('addBtn').onclick();el('profileBtn').onclick();
  await until(()=>!el('addBtn').disabled&&el('masterSettings').hidden);
  assert.equal(el('masterAccess').hidden,false);assert.match(el('masterAccessStatus').textContent,/Libros: lector/);assert.equal(el('masterExport').disabled,true);
 }finally{
  for(const [k,v] of Object.entries(original))if(v===undefined)delete dir[k];else dir[k]=v;
  storage.clear();persisted.clear();
 }
});

test('Google Picker script and iframe are allowed by the production CSP without wildcard origins',async()=>{
 const html=await readFile(new URL('./index.html',import.meta.url),'utf8');
 const csp=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
 const policy=Object.fromEntries(csp.split(';').map(d=>{const [name,...sources]=d.trim().split(/\s+/);return [name,sources]}));
 assert(policy['script-src'].includes('https://apis.google.com'));
 assert(policy['frame-src'].includes('https://docs.google.com'));
 assert(policy['frame-src'].includes('https://apis.google.com'));
 assert(!policy['script-src'].includes('*')&&!policy['script-src'].includes("'unsafe-inline'")&&!policy['script-src'].includes("'unsafe-eval'"));
 assert(!policy['frame-src'].includes('*'));
 assert.match(html,/name="referrer" content="strict-origin"/);
});
test('administrator activates limited publishing, recovers Picker denial and selects the exact folder',async()=>{
 storage.clear();persisted.clear();extra=false;
 const dir=dirs.find(x=>x.id===books),old=files[books],oldAccount=account,id='BOOK_TEST_FILE_12345',modifiedTime='2026-12-24T10:00:00.000Z',generatedId='GENERATED_MANIFEST_TEST_12345',scope='https://www.googleapis.com/auth/drive.file';
 account='AUTO_OWNER_TEST';Object.assign(dir,{ownedByMe:true,capabilities:{canEdit:true,canAddChildren:true}});
 files[books]=[{id,name:'Libro de prueba.pdf',mimeType:'application/pdf',size:'500',modifiedTime,parents:[books]}];
 persisted.set('user:'+account+':'+books+':book:'+id+':'+modifiedTime,{title:'Mi ficha automática',author:'Autor de prueba',manual:true});
 const originalConfirm=globalThis.confirm,originalNow=Date.now;let generated=null,raw='',writes=0,requested=[],folderGranted=false,callback=null;
 try{
  await boot(books);await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer)&&!el('addBtn').disabled);
  document.hidden=false;globalThis.confirm=()=>true;
  const originalFetch=globalThis.fetch;
  globalThis.google.accounts.oauth2.initTokenClient=opts=>({requestAccessToken(){requested.push(opts);return opts.callback({access_token:'PUBLISH_TOKEN_TEST_NOT_PERSISTED',scope,expires_in:3600});}});
  globalThis.fetch=async(url,opts={})=>{
   const u=new URL(url),verb=opts.method||'GET',isWriter=opts.headers?.Authorization==='Bearer PUBLISH_TOKEN_TEST_NOT_PERSISTED';
   if(u.pathname.endsWith('/about')&&isWriter)return new Response(JSON.stringify({user:{permissionId:account}}));
   if(u.pathname.endsWith('/files/'+books)&&isWriter)return folderGranted?new Response(JSON.stringify(dir)):new Response('{}',{status:403});
   if(u.pathname==='/upload/drive/v3/files'&&verb==='POST'){
    assert(isWriter);assert.equal(u.searchParams.get('uploadType'),'multipart');writes++;
    const text=await opts.body.text(),start=text.indexOf('\r\n\r\n'),boundary=opts.body.type.split('boundary=')[1],mdEnd=text.indexOf('\r\n--'+boundary,start+4),dataStart=text.indexOf('\r\n\r\n',mdEnd)+4,end=text.lastIndexOf('\r\n--'+boundary);
    const m=JSON.parse(text.slice(start+4,mdEnd));raw=text.slice(dataStart,end);assert.equal(m.name,'alojo-catalogo-v1.json');assert.deepEqual(m.parents,[books]);
    generated={...m,id:generatedId,size:String(new TextEncoder().encode(raw).length),isAppAuthorized:true,capabilities:{canEdit:true}};
    return new Response(JSON.stringify(generated));
   }
   if(generated&&u.pathname==='/upload/drive/v3/files/'+generatedId&&verb==='PATCH'){
    assert(isWriter);writes++;raw=await opts.body.text();generated.size=String(new TextEncoder().encode(raw).length);return new Response(JSON.stringify(generated));
   }
   if(generated&&u.pathname.endsWith('/files/'+generatedId)&&isWriter&&!u.searchParams.get('alt'))return new Response(JSON.stringify(generated));
   if(generated&&u.pathname.endsWith('/files/'+generatedId)&&u.searchParams.get('alt')==='media')return new Response(raw);
   if(generated&&u.pathname.endsWith('/files')&&u.searchParams.get('q')?.includes(books))return new Response(JSON.stringify({files:[...files[books],generated]}));
   return originalFetch(url,opts);
  };
  el('profileBtn').onclick();el('masterFolder').value='0';await el('masterAuto').onclick();
  assert.equal(requested.length,1);assert.equal(requested[0].scope,scope);assert.equal(requested[0].include_granted_scopes,false);
  assert.equal(writes,0);assert.match(el('masterAutoStatus').textContent,/Drive aún no autorizó/);
  el('masterPickerProject').value='1234567890';el('masterPickerKey').value='AIza'+'a'.repeat(35);
  // Provider load failure must be visible and retryable, without losing settings.
  window.gapi={load(name,opts){assert.equal(name,'picker');opts.onerror();}};
  await el('masterPicker').onclick();
  assert.match(el('masterAutoStatus').textContent,/no se pudo cargar/);assert(!el('masterPicker').disabled);
  let views=[],features=[],maxItems=0;
  class DocsView{setIncludeFolders(v){assert(v);return this;}setSelectFolderEnabled(v){assert(v);return this;}setMimeTypes(v){assert.equal(v,'application/vnd.google-apps.folder');return this;}setMode(){return this;}setEnableDrives(){assert(!this.target);this.shared=true;return this;}setFileIds(v){assert.equal(v,books);this.target=v;return this;}setQuery(v){assert.equal(v,'Libros');this.query=v;return this;}}
  class PickerBuilder{
   constructor(){views=[];features=[];maxItems=0;}addView(view){views.push(view);return this;}enableFeature(v){features.push(v);return this;}setMaxItems(v){maxItems=v;return this;}setSelectableMimeTypes(v){assert.equal(v,'application/vnd.google-apps.folder');return this;}setLocale(v){assert.equal(v,'es');return this;}setOAuthToken(token){assert.equal(token,'PUBLISH_TOKEN_TEST_NOT_PERSISTED');return this;}
   setDeveloperKey(){return this;}setAppId(){return this;}setOrigin(origin){assert.equal(origin,location.origin);return this;}setTitle(){return this;}
   setCallback(fn){callback=fn;return this;}build(){return {setVisible(v){if(v)assert.equal(el('manage').open,false,'native modal must not cover Picker');}};}
  }
  window.gapi.load=(name,opts)=>{assert.equal(name,'picker');google.picker={DocsView,PickerBuilder,ViewId:{FOLDERS:'folders'},DocsViewMode:{LIST:'list'},Feature:{MULTISELECT_ENABLED:'multiselectEnabled'},Action:{CANCEL:'cancel',PICKED:'picked',ERROR:'error'}};opts.callback();};
  await el('masterPicker').onclick();assert.match(el('masterAutoStatus').textContent,/Confirma la carpeta/);
  assert.equal(views.length,1);assert.equal(views[0].target,books);assert.deepEqual(features,['multiselectEnabled']);assert.equal(maxItems,1);
  assert(el('masterPickerManual').disabled);
  await callback({action:'cancel'});assert.match(el('masterAutoStatus').textContent,/cancelada/);assert(el('manage').open);
  await el('masterPickerManual').onclick();assert.equal(views.length,2);assert.equal(views[0].query,'Libros');assert.equal(views[1].shared,true);assert(views.every(v=>!v.target));await callback({action:'error'});assert.match(el('masterAutoStatus').textContent,/informó un error/);
  await el('masterPicker').onclick();await callback({action:'picked',docs:[{id:root}]});
  assert.match(el('masterAutoStatus').textContent,/exactamente/);assert.equal(writes,0);
  await el('masterPicker').onclick();await callback({action:'picked',docs:[{id:books},{id:root}]});assert.match(el('masterAutoStatus').textContent,/exactamente/);assert.equal(writes,0);
  await el('masterPicker').onclick();await callback({action:'picked',docs:[{id:books}]});
  assert.match(el('masterAutoStatus').textContent,/Drive no confirmó la escritura/);assert.equal(writes,0);
  folderGranted=true;
  await el('masterPicker').onclick();await callback({action:'picked',docs:[{id:books}]});
  assert.equal(writes,1);assert.equal(JSON.parse(raw).entries[0].metadata.title,'Mi ficha automática');
  assert.match(el('masterAutoStatus').textContent,/Catálogo publicado/);
  await el('masterAuto').onclick();assert.equal(writes,1);assert.match(el('masterAutoStatus').textContent,/Catálogo al día/);
  // No click or extra OAuth consent: the regular timer sees the new file,
  // restores its existing fiche and then publishes an updated master.
  const second='BOOK_TEST_SECOND_12345';
  files[books].push({id:second,name:'Segundo libro.pdf',mimeType:'application/pdf',size:'600',modifiedTime,parents:[books]});
  persisted.set('user:'+account+':'+books+':book:'+second+':'+modifiedTime,{title:'Segunda ficha automática',manual:true});
  Date.now=()=>originalNow()+6*60*1000;
  sessionScheduler();await until(()=>el('count-books').textContent==='2'&&!el('addBtn').disabled);
  sessionScheduler();await until(()=>writes===2&&el('masterAutoStatus').textContent.includes('2 fichas'));
  assert.equal(requested.length,1);assert.equal(JSON.parse(raw).entries.length,2);
  assert(!JSON.stringify([...persisted,...storage]).includes('PUBLISH_TOKEN_TEST_NOT_PERSISTED'));
  await el('masterAutoStop').onclick();assert.match(el('masterAutoStatus').textContent,/pausada/);
 }finally{
  globalThis.confirm=originalConfirm;Date.now=originalNow;files[books]=old;delete dir.ownedByMe;delete dir.capabilities;account=oldAccount;storage.clear();persisted.clear();
 }
});
