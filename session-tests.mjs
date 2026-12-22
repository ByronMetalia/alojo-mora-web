import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
// Simulate the DOM, IndexedDB, Google token callback and Drive. No real account or files.
const root='MEDIA_TEST_FOLDER_12345',books='BOOKS_TEST_FOLDER_12345',movie='MOVIES_TEST_FOLDER_12345',series='SERIES_TEST_FOLDER_12345',music='MUSIC_TEST_FOLDER_12345';
const folder=(id,name,parents=[])=>({id,name,parents,mimeType:'application/vnd.google-apps.folder'}),dirs=[folder(root,'Media'),folder(books,'Libros',[root]),folder(movie,'Películas',[root]),folder(series,'Series',[root]),folder(music,'Música',[root])];
const files={[root]:dirs.slice(1),[books]:[{id:'BOOK_TEST_FILE_12345',name:'Libro de prueba.pdf',mimeType:'application/pdf'}],[movie]:[],[series]:[],[music]:[]};
const persisted=new Map(),storage=new Map();let network=[],prompts=[],extra=false,account='TEST_USER_1234',authCalls=0,run=0,nodes;
const pointer='alojo-remembered-catalog-v2';
function el(id){if(!nodes.has(id))nodes.set(id,{id,value:'',textContent:'',innerHTML:'',hidden:['appShell','videoPlayer','videoEpisodesPanel','videoEpisodeBackdrop','videoSettingsPanel','videoSettingsBackdrop','videoIntro'].includes(id),open:false,checked:id==='rememberDevice',dataset:{},classList:{toggle(){},add(){},remove(){}},querySelectorAll(){return []},setAttribute(){},removeAttribute(){},addEventListener(){},replaceChildren(){this.innerHTML=''},showModal(){this.open=true},close(){this.open=false}});return nodes.get(id)}
function fakeDB(){return {transaction(){const tx={};tx.objectStore=()=>({get:k=>{const req={};queueMicrotask(()=>{req.result=structuredClone(persisted.get(k));req.onsuccess?.()});return req},put:(v,k)=>{persisted.set(k,structuredClone(v));queueMicrotask(()=>tx.oncomplete?.())},openCursor:()=>{const req={},keys=[...persisted.keys()];let i=0;function next(){queueMicrotask(()=>{const k=keys[i++];req.result=k===undefined?null:{key:k,delete(){persisted.delete(k)},continue:next};req.onsuccess?.();if(!req.result)tx.oncomplete?.()})}next();return req}});return tx}}}
async function boot(chosen='',mockPlayer=false){
 nodes=new Map();globalThis.document={hidden:true,fullscreenElement:null,getElementById:el,querySelector:el,querySelectorAll(){return []},addEventListener(){}};globalThis.window={addEventListener(){},google:null};globalThis.location=new URL('https://test.example/'+(chosen?'#folder='+chosen:''));globalThis.history={replaceState(){}};globalThis.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};globalThis.indexedDB={open(){const req={};queueMicrotask(()=>{req.result=fakeDB();req.onsuccess?.()});return req}};globalThis.isSecureContext=false;
 globalThis.google=window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:opts=>({requestAccessToken:config=>{prompts.push(config);authCalls++;return opts.callback({access_token:'NOT_PERSISTED_TOKEN',expires_in:3600})}})}}};
 globalThis.fetch=async raw=>{const u=new URL(raw);network.push(u.pathname);let body={};if(u.pathname.endsWith('/about'))body={user:{permissionId:account,emailAddress:'owner@example.test'}};else if(u.pathname.endsWith('/files')){const id=u.searchParams.get('q').match(/'([^']+)'/)[1];body={files:[...(files[id]||[]),...(extra&&id===movie?[{id:'MOVIE_TEST_FILE_12345',name:'Película de prueba.mp4',mimeType:'video/mp4'}]:[])]}}else if(u.pathname.includes('/drive/v3/files/'))body=dirs.find(x=>x.id===u.pathname.split('/').pop())||{};return new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}})};
 const interval=globalThis.setInterval;globalThis.setInterval=()=>0;try{
 if(mockPlayer){
   Object.assign(el('videoIntroMedia'),{play(){globalThis.playerEvents.push('intro');return Promise.resolve()},pause(){globalThis.playerEvents.push('intro-stop')},load(){}});
   const code=await readFile(new URL('./app.js',import.meta.url),'utf8');const fake=`
   export {normalizeQuality,normalizeAspect} from '${new URL('./video-player.js',import.meta.url).href}';
   export function primeAudioContext(ctx){globalThis.playerEvents.push('prime');return ctx||{close:async()=>{},state:'running'};}
   export async function createEpisodeThumbnail(){return null;}
   export async function createVideoPlayer(opts){globalThis.playerEvents.push('prepare:'+opts.item.id);let playing=false;const update=()=>opts.onUpdate({duration:100,position:2,playing,loading:false});const showQuality=mode=>{const current=mode==='original'?{width:1920,height:1080}:mode==='480'?{width:854,height:480}:mode==='1080'?{width:1920,height:1080}:{width:1280,height:720};opts.onQuality({mode,original:{width:1920,height:1080},current});};showQuality(opts.quality);opts.onTracks([{index:0,label:'Español',supported:true},{index:1,label:'Inglés',supported:true}],0);update();return {get duration(){return 100},get position(){return 2},get playing(){return playing},setVolume(){},play(){globalThis.playerEvents.push('play:'+opts.item.id);playing=true;update()},pause(){playing=false;update()},dispose(){globalThis.playerEvents.push('dispose:'+opts.item.id)},seek(){},selectQuality(mode){globalThis.playerEvents.push('quality:'+mode);showQuality(mode);update()},selectAudio(index){globalThis.playerEvents.push('audio:'+index)}};}
   `;const url='data:text/javascript;base64,'+Buffer.from(fake).toString('base64');
   const resolved=code.replace("'./video-player.js?v=20261222-player4'","'"+url+"'").replace("'./config.js'","'"+new URL('./config.js',import.meta.url).href+"'").replace("'./library.js'","'"+new URL('./library.js',import.meta.url).href+"'").replace("'./series-metadata.js?v=20261222-series3'","'"+new URL('./series-metadata.js',import.meta.url).href+"'");
   await import('data:text/javascript;base64,'+Buffer.from(resolved).toString('base64'));
 }else await import('./app.js?session-test='+run++);
 }finally{globalThis.setInterval=interval;}
}
async function until(fn){for(let i=0;i<130;i++){if(fn())return;await new Promise(r=>setTimeout(r,5))}throw Error('Timed out: '+el('loginStatus').textContent+' / '+el('toast').textContent)}
const sectionClick=k=>el('mediaTabs').onclick({target:{closest:()=>({dataset:{section:k}})}});
test('remembered catalog opens without Google or scan; reconnect uses account hint, fresh cache; explicit update and forget work',async()=>{
 await boot(books);await el('loginBtn').onclick();await until(()=>el('login').hidden===true&&storage.has(pointer));assert.equal(el('count-books').textContent,'1');assert.equal(prompts[0].prompt,'select_account');assert(!JSON.stringify([...storage,...persisted]).includes('NOT_PERSISTED_TOKEN'));assert.equal(persisted.get(storage.get(pointer)+'snapshot').root,root);
 const savedNetwork=network.length;await boot();await until(()=>el('login').hidden===true&&el('count-books').textContent==='1'&&!el('reconnectBtn').disabled);assert.equal(network.length,savedNetwork,'cached start must make no Drive requests');assert.equal(authCalls,1,'no Google popup at cached startup');assert.equal(el('reconnectBanner').hidden,false);assert.match(el('grid').innerHTML,/Libro de prueba/);
 await el('reconnectBtn').onclick();await until(()=>el('reconnectBanner').hidden===true&&!el('addBtn').disabled);assert.equal(prompts.at(-1).prompt,'');assert.equal(prompts.at(-1).login_hint,'owner@example.test');assert.deepEqual(network.slice(savedNetwork),['/drive/v3/about','/drive/v3/files/'+root],'fresh catalog should not be rescanned when reconnecting');
 extra=true;await el('addBtn').onclick();await until(()=>el('count-movies').textContent==='1'&&!el('addBtn').disabled);sectionClick('movies');assert.match(el('mediaGrid').innerHTML,/Película de prueba/);el('disconnectBtn').onclick();await until(()=>!storage.has(pointer)&&persisted.size===0);assert.equal(el('appShell').hidden,true);await boot();assert.equal(el('appShell').hidden,true,'sign-out must not restore old catalog');
});


test('one episode tap starts playback, overlay list switches episodes and fullscreen stays on the same player',async()=>{
 storage.clear();persisted.clear();globalThis.playerEvents=[];
 const e2='SERIES_TEST_EPISODE_002',e3='SERIES_TEST_EPISODE_003',e4='SERIES_TEST_EPISODE_004',showFolder='SHOW_TEST_FOLDER_123456';
 dirs.push(folder(showFolder,'Serie de ejemplo (2004) Completa',[series]));
 files[series]=[folder(showFolder,'Serie de ejemplo (2004) Completa',[series])];files[showFolder]=[{id:e4,name:'2x01 Cuarto.mkv',mimeType:'application/octet-stream',size:'1024'},{id:e3,name:'1x03 Tercero.mkv',mimeType:'application/octet-stream',size:'1024'},{id:e2,name:'1x02 Segundo.mkv',mimeType:'application/octet-stream',size:'1024'}];
 await boot(books,true);await el('loginBtn').onclick();await until(()=>el('login').hidden&&storage.has(pointer));sectionClick('series');
 assert.equal(el('count-series').textContent,'1','three episodes count as one series');assert.match(el('mediaGrid').innerHTML,/data-series=/);assert.match(el('mediaResult').textContent,/1 serie · 3 episodios/);assert.doesNotMatch(el('mediaGrid').innerHTML,/Segundo/);
 el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-series]'?{dataset:{series:'Serie de ejemplo (2004) Completa'}}:null}});
 assert.equal(el('seriesDetail').hidden,false);assert.match(el('seriesSeasonSelect').innerHTML,/Temporada 1.*Temporada 2/);assert.match(el('mediaGrid').innerHTML,/Segundo/);assert.match(el('mediaGrid').innerHTML,/data-episode-thumb/);assert.doesNotMatch(el('mediaGrid').innerHTML,/Cuarto/);
 el('seriesSeasonSelect').onchange({target:{value:'2'}});assert.match(el('mediaGrid').innerHTML,/Cuarto/);assert.doesNotMatch(el('mediaGrid').innerHTML,/Segundo/);el('seriesSeasonSelect').onchange({target:{value:'1'}});
 
 el('mediaGrid').onclick({target:{closest:sel=>sel==='[data-play]'?{dataset:{play:e2}}:null}});
 await until(()=>playerEvents.includes('prepare:'+e2));assert.equal(el('videoIntro').hidden,false);assert.deepEqual(playerEvents.slice(0,3),['prime','intro','prepare:'+e2]);assert(!playerEvents.includes('play:'+e2),'episode waits for the intro');el('videoIntroMedia').onended();await until(()=>playerEvents.includes('play:'+e2));assert.equal(el('videoIntro').hidden,true);assert.equal(el('videoPlayer').hidden,false);
 el('videoSettingsBtn').onclick();assert.equal(el('videoSettingsPanel').hidden,false);assert.match(el('videoResolutionInfo').textContent,/1920 × 1080.*\n.*1280 × 720/);assert.match(el('videoTrackSelect').innerHTML,/Español.*Inglés/);
 el('videoQualitySelect').onchange({target:{value:'original'}});assert(playerEvents.includes('quality:original'));assert.match(el('videoResolutionInfo').textContent,/máxima disponible/);assert.equal(storage.get('alojo-video-quality-v1'),'original');
 el('videoAspectSelect').onchange({target:{value:'contain'}});assert.equal(el('videoStage').dataset.fit,'contain');assert.equal(storage.get('alojo-video-aspect-v1'),'contain');
 el('videoTrackSelect').onchange({target:{value:'1'}});assert(playerEvents.includes('audio:1'));el('videoStage').onclick();assert.equal(el('videoSettingsPanel').hidden,true);
 el('videoEpisodesBtn').onclick();assert.equal(el('videoEpisodesPanel').hidden,false);assert(el('videoEpisodeList').innerHTML.indexOf('Segundo')<el('videoEpisodeList').innerHTML.indexOf('Tercero'));
 el('videoPlayer').requestFullscreen=async()=>{document.fullscreenElement=el('videoPlayer')};await el('videoFullscreen').onclick();assert.equal(document.fullscreenElement,el('videoPlayer'));
 assert.match(el('videoSeasonSelect').innerHTML,/Temporada 2/);el('videoSeasonSelect').onchange({target:{value:'2'}});assert.match(el('videoEpisodeList').innerHTML,/Cuarto/);assert.doesNotMatch(el('videoEpisodeList').innerHTML,/Segundo/);
 el('videoEpisodeList').onclick({target:{closest:()=>({dataset:{videoEpisode:e4}})}});await until(()=>playerEvents.includes('prepare:'+e4));assert.equal(el('videoIntro').hidden,false);el('videoIntroSkip').onclick();await until(()=>playerEvents.includes('play:'+e4));assert.equal(el('videoIntro').hidden,true);assert.equal(el('videoEpisodesPanel').hidden,true);assert.equal(document.fullscreenElement,el('videoPlayer'));assert(playerEvents.includes('dispose:'+e2));assert.equal(el('videoQualitySelect').value,'original');assert.equal(el('videoStage').dataset.fit,'contain');
 el('videoStage').onclick();assert.equal(el('videoChrome').inert,true);el('videoStage').onclick();assert.equal(el('videoChrome').inert,false);
 document.exitFullscreen=async()=>{document.fullscreenElement=null;};el('videoClose').onclick();assert.equal(el('videoPlayer').hidden,true);assert.equal(el('appShell').inert,false);assert.equal(el('seriesSeasonSelect').value,'2');assert.match(el('mediaGrid').innerHTML,/Cuarto/);el('seriesBack').onclick();assert.equal(el('seriesDetail').hidden,true);assert.match(el('mediaGrid').innerHTML,/data-series=/);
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
