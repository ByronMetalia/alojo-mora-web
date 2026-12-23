import {test} from 'node:test';
import assert from 'node:assert/strict';
import {folderId,scanFolder,previewCount,matchScore,safeCover,FOLDER_MIME} from './library.js';
test('validating folder links',()=>{assert.equal(folderId('https://drive.google.com/drive/folders/EXAMPLE_FOLDER_1234'),'EXAMPLE_FOLDER_1234');assert.equal(folderId('https://example.com/folders/EXAMPLE_FOLDER_1234'),'');assert.equal(folderId('https://drive.google.com/file/d/EXAMPLE_FOLDER_1234'),'')});
test('preview is always restricted to at most four pages',()=>{for(let i=0;i<1000;i++)assert(previewCount(i)<=4);assert.equal(previewCount(2),2);assert.equal(previewCount(500),4)});
test('scan traverses all subfolders and pagination, ignores unsupported files',async()=>{const r=await scanFolder('EXAMPLE_FOLDER_1234',async(path,p)=>{if(path.startsWith('files/'))return{mimeType:FOLDER_MIME};if(p.q.includes('EXAMPLE_FOLDER_1234'))return p.pageToken?{files:[{id:'TEST_FILE_ID_5678',name:'Second.epub',mimeType:'application/epub+zip'}]}:{nextPageToken:'next',files:[{id:'SUB_FOLDER_ID_1234',name:'Author Example',mimeType:FOLDER_MIME},{id:'IGNORE_THIS_1234',name:'not book.txt',mimeType:'text/plain'}]};return{files:[{id:'TEST_FILE_ID_1234',name:'Example.pdf',mimeType:'application/pdf',modifiedTime:'change'}]}});assert.equal(r.length,2);assert.equal(r.find(b=>b.format==='PDF').author,'Author Example')});
test('reject weak catalog matches and unknown image host',()=>{assert(matchScore({title:'A long book title',author:'Author One'},{title:'A long book title',author:'Author One'})>.9);assert.equal(matchScore({title:'A long book title',author:'Author One'},{title:'Another story',author:'Other'}),-1);assert.equal(safeCover('https://untrusted.example/x'),'')});

import {scanCollection,mediaFormat,safeDriveThumbnail} from './library.js';
const exampleRoot='MEDIA_EXAMPLE_ROOT_123',exampleBook='BOOKS_EXAMPLE_ID_123',exampleMovie='MOVIES_EXAMPLE_ID_123',exampleSeries='SERIES_EXAMPLE_ID_123',exampleMusic='MUSIC_EXAMPLE_ID_123',exampleUnrelated='IGNORE_EXAMPLE_ID_123';
const pretendFolder=(id,name,parents=[])=>({id,name,parents,mimeType:FOLDER_MIME});
const folders=[pretendFolder(exampleRoot,'Media'),pretendFolder(exampleBook,'Libros',[exampleRoot]),pretendFolder(exampleMovie,'Películas',[exampleRoot]),pretendFolder(exampleSeries,'Series',[exampleRoot]),pretendFolder(exampleMusic,'Música',[exampleRoot]),pretendFolder(exampleUnrelated,'Personal',[exampleRoot])];
const mediaFixture={
 [exampleRoot]:folders.slice(1),[exampleBook]:[{id:'BOOK_EXAMPLE_FILE_123',name:'Prueba.pdf',mimeType:'application/pdf'}],
 [exampleMovie]:[{id:'MOVIE_EXAMPLE_FILE_123',name:'Prueba.mp4',mimeType:'video/mp4'},{id:'IGNORE_EXAMPLE_FILE_123',name:'ignore.mp3',mimeType:'audio/mp3'}],
 [exampleSeries]:[{id:'SERIES_EXAMPLE_FILE_123',name:'Episodio.mkv',mimeType:'application/octet-stream'}],
 [exampleMusic]:[{id:'MUSIC_EXAMPLE_FILE_123',name:'Canción.flac',mimeType:'audio/flac'}]
};
const fakeDrive=(allowMedia=true)=>async(path,p)=>{if(path.startsWith('files/')){const id=path.slice(6);if(!allowMedia&&id===exampleRoot)throw Error('No access');return folders.find(f=>f.id===id);}const id=p.q.match(/'([^']+)'/)[1];assert.notEqual(id,exampleUnrelated,'never read unrelated folders');return {files:mediaFixture[id]||[]};};
test('Media scans all four recognized child folders and ignores unrelated content',async()=>{const r=await scanCollection(exampleRoot,fakeDrive());assert.equal(r.id,exampleRoot);assert.deepEqual(Object.values(r.sections).map(x=>x.length),[1,1,1,1]);assert.equal(r.sections.movies[0].format,'MP4');assert.equal(r.sections.series[0].title,'Episodio');assert.equal(r.sections.music[0].format,'FLAC')});
test('existing Libros link upgrades to Media, guest with one shared section stays confined',async()=>{const owner=await scanCollection(exampleBook,fakeDrive());assert.equal(owner.id,exampleRoot);const guest=await scanCollection(exampleMovie,fakeDrive(false));assert.equal(guest.id,exampleMovie);assert.deepEqual(Object.values(guest.sections).map(x=>x.length),[0,1,0,0]);});
test('new media appears on rescanning and unsupported files are not included',async()=>{const files=mediaFixture[exampleMusic];try{files.push({id:'EXTRA_EXAMPLE_AUDIO_123',name:'Otro.wav',mimeType:'audio/wav'});const r=await scanCollection(exampleRoot,fakeDrive());assert.equal(r.sections.music.length,2);assert.equal(mediaFormat({name:'not.mp3',mimeType:'audio/mp3'},'series'),'');assert.equal(safeDriveThumbnail('https://bad.example/x'),'');}finally{files.pop()}});

import {episodeInfo,groupEpisodes} from './library.js';
import {driveRangeSource,CHUNK_SIZE} from './video-player.js';
test('series preserve actual episode numbers, seasons, omitted episodes and repeated extensions',()=>{
 const item=(fileName,folder='Serie de ejemplo Completa')=>({fileName,folder,group:folder.split(' / ')[0]});
 const entries=[item('1x10 Décimo.mkv'),item('1x02 Segundo.mkv.mkv'),item('S02E01 Estreno.mp4'),item('1x03 Tercero.mkv')];
 const [group]=groupEpisodes(entries);assert.equal(group.title,'Serie de ejemplo');assert.deepEqual([...group.seasons.keys()],[1,2]);assert.deepEqual(group.seasons.get(1).map(e=>e.episode),[2,3,10]);assert.equal(group.seasons.get(1)[0].title,'Segundo');assert.equal(episodeInfo(item('Episodio 8.mkv','Serie / Temporada 3')).season,3);
});
test('authenticated Drive ranges are bounded, exact, and never expose tokens in URLs',async()=>{
 const size=CHUNK_SIZE+23,requests=[];const source=driveRangeSource({id:'EXAMPLE_VIDEO_FILE_1234',size,getToken:()=> 'test-token',fetcher:async(url,options)=>{requests.push([url,options.headers]);const [start,end]=options.headers.Range.slice(6).split('-').map(Number);return new Response(new Uint8Array(end-start+1),{status:206,headers:{'content-range':'bytes '+start+'-'+end+'/'+size}})}});
 const data=await new Response(source.read(0,size)).arrayBuffer();assert.equal(data.byteLength,size);assert.equal(requests.length,2);assert.equal(requests[0][1].Range,'bytes=0-'+(CHUNK_SIZE-1));assert.equal(requests[0][1].Authorization,'Bearer test-token');assert(!requests[0][0].includes('test-token'));source.dispose();
});
test('rejects Drive full-file responses to partial requests',async()=>{
 const source=driveRangeSource({id:'EXAMPLE_VIDEO_FILE_1234',size:100,getToken:()=> 'test-token',fetcher:async()=>new Response(new Uint8Array(100),{status:200})});
 await assert.rejects(()=>new Response(source.read(0,10)).arrayBuffer(),/fragmento solicitado/);source.dispose();
});
test('temporary rate limit is retried without changing authorization or byte range',async()=>{
 const waits=[],requests=[];const source=driveRangeSource({id:'EXAMPLE_VIDEO_FILE_1234',size:8,getToken:()=> 'ephemeral',retryWait:async(ms)=>waits.push(ms),fetcher:async(_url,{headers})=>{requests.push(headers);return requests.length===1?new Response(null,{status:429}):new Response(new Uint8Array(8),{status:206,headers:{'content-range':'bytes 0-7/8'}});}});
 assert.equal((await new Response(source.read(0,8)).arrayBuffer()).byteLength,8);assert.equal(waits.length,1);assert.deepEqual(requests[0],requests[1]);source.dispose();
});
test('thumbnail source has a strict byte and request budget and never retries',async()=>{
 let calls=0;const source=driveRangeSource({id:'EXAMPLE_VIDEO_FILE_1234',size:100,maxBytes:8,maxRequests:1,getToken:()=> 'test',fetcher:async()=>{calls++;return new Response(new Uint8Array(4),{status:206});}});
 await new Response(source.read(0,4)).arrayBuffer();await assert.rejects(()=>new Response(source.read(4,8)).arrayBuffer(),/Límite de solicitudes/);await assert.rejects(()=>new Response(source.read(8,12)).arrayBuffer(),/Límite de datos/);assert.equal(calls,1);source.dispose();
});

import {seriesIdentity,exactShowMatches,safeSeriesImage,fetchSeriesMetadata} from './series-metadata.js';
test('series names normalize folder suffixes and years, reject similar but wrong metadata',()=>{
 assert.deepEqual(seriesIdentity('Serie de ejemplo (2004) Completa'),{name:'Serie de ejemplo',year:2004});
 assert.deepEqual(exactShowMatches([{show:{name:'Serie de ejemplo',premiered:'2011-01-01'}},{show:{name:'Serie de ejemplo',premiered:'2004-01-01'}}],'Serie de ejemplo',2004).map(x=>x.premiered),['2004-01-01']);
 assert.equal(safeSeriesImage('https://example.com/private.jpg'),'');
});
test('localized show names resolve by public Wikipedia and Wikidata IMDb identity, no Drive credentials',async()=>{
 const urls=[],fakeShow={id:987,name:'Example television',premiered:'2004-03-03',image:{medium:'https://static.tvmaze.com/uploads/images/medium_portrait/sample.jpg'},url:'https://www.tvmaze.com/shows/987/example-television',summary:'<p>English synopsis</p>'};
 const result=await fetchSeriesMetadata('Serie de ejemplo (2004) Completa',{fetcher:async(raw,options)=>{const u=new URL(raw);urls.push(u.href);assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');assert.equal(options.headers,undefined);let b;
  if(u.hostname==='api.tvmaze.com'&&u.pathname==='/search/shows')b=[];
  else if(u.hostname==='es.wikipedia.org'&&u.searchParams.get('list')==='search')b={query:{search:[{pageid:123,title:'Example television',snippet:'<span>Serie de ejemplo</span> en Hispanoamérica'}]}};
  else if(u.hostname==='es.wikipedia.org')b={query:{pages:{123:{pageid:123,title:'Example television',pageprops:{wikibase_item:'Q123'},extract:'Example television, conocida como Serie de ejemplo, es una serie australiana.'}}}};
  else if(u.hostname==='www.wikidata.org')b={entities:{Q123:{claims:{P345:[{mainsnak:{datavalue:{value:'tt1234567'}}}]},labels:{es:{value:'Example television'}}}}};
  else if(u.pathname==='/lookup/shows'){assert.equal(u.searchParams.get('imdb'),'tt1234567');b=fakeShow;}
  else if(u.pathname==='/shows/987/images')b=[{type:'background',resolutions:{original:{url:'https://static.tvmaze.com/uploads/images/original_untouched/sample.jpg'}}}];
  else throw Error('Unexpected '+u.href);return Response.json(b);
 }});
 assert.equal(result.id,987);assert.equal(result.summaryLanguage,'es');assert.equal(result.poster,fakeShow.image.medium);assert.equal(result.backdrop,'https://static.tvmaze.com/uploads/images/original_untouched/sample.jpg');assert.equal(urls.length,6);
});
test('no guessed show cover when exact title or year does not match',async()=>{
 const result=await fetchSeriesMetadata('Serie de ejemplo (2004)',{fetcher:async(raw)=>{const u=new URL(raw);return Response.json(u.hostname==='api.tvmaze.com'?[{show:{id:8,name:'Serie de ejemplo',premiered:'2010-01-01'}}]:{query:{search:[]}});}});
 assert.equal(result,null);
});

import {qualityDimensions,normalizeQuality,normalizeAspect,audioLanguage,labelAudioTracks} from './video-player.js';
test('quality caps dimensions, respects aspect ratio and never upscales a smaller original',()=>{
 assert.deepEqual(qualityDimensions(1920,1080,'480'),{width:853,height:480});
 assert.deepEqual(qualityDimensions(1920,1080,'720'),{width:1280,height:720});
 assert.deepEqual(qualityDimensions(3840,2160,'1080'),{width:1920,height:1080});
 assert.deepEqual(qualityDimensions(3840,2160,'original'),{width:3840,height:2160});
 assert.deepEqual(qualityDimensions(640,480,'1080'),{width:640,height:480});
 assert.deepEqual(qualityDimensions(1440,1080,'720'),{width:960,height:720});
 assert.deepEqual(qualityDimensions(1080,1920,'720'),{width:720,height:1280});
 assert.deepEqual(qualityDimensions(2560,1080,'1080'),{width:1920,height:810});
 assert.equal(normalizeQuality('4k'),'720');assert.equal(normalizeAspect('bad'),'cover');
 for(const mode of ['contain','cover','fill','scale-down'])assert.equal(normalizeAspect(mode),mode);
});
test('MKV audio languages translate cleanly, respect metadata and do not invent unknown languages',()=>{
 assert.equal(audioLanguage('spa','Track 1').label,'Español');
 assert.equal(audioLanguage('eng').label,'Inglés');
 assert.equal(audioLanguage('jpn').label,'Japonés');
 assert.equal(audioLanguage('und','English').label,'Inglés');
 assert.equal(audioLanguage('und','Audio principal').label,'');
 assert.equal(audioLanguage('und','English / Spanish').label,'');
 assert.equal(audioLanguage('spa','English').label,'Español');
 const tracks=labelAudioTracks([{index:0,language:'spa',supported:true},{index:1,language:'es',supported:true},{index:2,language:'eng',supported:false},{index:3,language:'und'}]);
 assert.deepEqual(tracks.map(t=>t.label),['Español (1)','Español (2)','Inglés','Audio 4']);assert.equal(tracks[2].supported,false);
});

import {normalizeBrightness,brightnessFromSwipe,brightnessAfterMovement,createScreenKeeper} from './player-comfort.js';
test('brightness gestures raise/lower displayed pixels, clamp limits and preserve original default',()=>{
 assert.equal(normalizeBrightness(''),100);assert.equal(normalizeBrightness('invalid'),100);
 assert.equal(normalizeBrightness(200),150);assert.equal(normalizeBrightness(0),20);
 assert.equal(brightnessFromSwipe(100,-130,400),150);assert.equal(brightnessFromSwipe(100,130,400),50);
 assert.equal(brightnessFromSwipe(100,10000,300),20);assert.equal(brightnessFromSwipe(20,-10000,300),150);
 assert.equal(brightnessFromSwipe(70,0,400),70);
});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function screenSentinel(){
 const listeners=new Set();
 return {released:false,releases:0,addEventListener(name,fn){if(name==='release')listeners.add(fn);},async release(){this.releases++;this.released=true;for(const fn of listeners)fn();}};
}
test('screen lock is held only for visible open player, reacquires after background and releases on close',async()=>{
 let visible=true,requests=0;const locks=[],timers=new Map();let id=0;
 const keeper=createScreenKeeper({request:async()=>{requests++;const lock=screenSentinel();locks.push(lock);return lock;},visible:()=>visible,schedule:fn=>{timers.set(++id,fn);return id;},cancel:i=>timers.delete(i)});
 keeper.refresh();await settle();assert.equal(requests,0);
 keeper.setActive(true);await settle();assert.equal(keeper.active,true);assert.equal(requests,1);
 keeper.setActive(true);keeper.refresh();await settle();assert.equal(requests,1,'switching episodes retains the same lock');
 visible=false;keeper.refresh();await settle();assert.equal(keeper.active,false);assert.equal(locks[0].releases,1);assert.equal(timers.size,0);
 visible=true;keeper.refresh();await settle();assert.equal(keeper.active,true);assert.equal(requests,2);
 // If the OS revokes the lock while still visible, retry with a bounded delay.
 await locks[1].release();assert.equal(keeper.active,false);assert.equal(timers.size,1);
 const [key,fn]=timers.entries().next().value;timers.delete(key);fn();await settle();assert.equal(requests,3);assert.equal(keeper.active,true);
 keeper.setActive(false);await settle();assert.equal(keeper.active,false);assert.equal(locks[2].releases,1);assert.equal(timers.size,0);
});
test('late wake lock requests are released after closing and denied requests can retry without leaking',async()=>{
 let resolveRequest;const pending=new Promise(resolve=>resolveRequest=resolve),lock=screenSentinel();
 const keeper=createScreenKeeper({request:()=>pending});
 keeper.setActive(true);await settle();keeper.setActive(false);resolveRequest(lock);await settle();assert.equal(lock.releases,1);assert.equal(keeper.active,false);
 let attempts=0,retry;const second=createScreenKeeper({request:async()=>{if(++attempts===1)throw Error('Denied');return screenSentinel();},schedule:fn=>{retry=fn;return 1;},cancel:()=>{retry=null;}});
 second.setActive(true);await settle();assert.equal(second.active,false);assert.equal(typeof retry,'function');const run=retry;retry=null;run();await settle();assert.equal(second.active,true);assert.equal(attempts,2);second.setActive(false);await settle();assert.equal(second.active,false);
});

import {audioPresentationTime,audioSchedule,takeDueFrame,createVideoPlayer,normalizeAudioDelay,createAudioRenderClock,audioMaySchedule} from './video-player.js';
test('video uses the audible clock, with a bounded latency fallback',()=>{
 const ctx={state:'running',currentTime:12,baseLatency:.02,outputLatency:.18,getOutputTimestamp:()=>({contextTime:11.75,performanceTime:1000})};
 assert(Math.abs(audioPresentationTime(ctx,1050)-11.8)<1e-9);
 assert(Math.abs(audioPresentationTime(ctx,3000)-11.8)<1e-9,'stale timestamp falls back to known latency');
 ctx.getOutputTimestamp=()=>({contextTime:20,performanceTime:1000});
 assert(Math.abs(audioPresentationTime(ctx,1050)-11.8)<1e-9,'invalid future timestamp falls back to reported latency');
 ctx.state='suspended';assert.equal(audioPresentationTime(ctx,1050),12);
});
test('audio keeps the original media timestamp after seeking or late delivery, including long movies',()=>{
 const b={timestamp:3600.25,buffer:{duration:.5}};
 const s=audioSchedule(b,3600.4,10,9.8);
 assert(Math.abs(s.when-10)<1e-9);assert(Math.abs(s.offset-.15)<1e-9);assert.equal(s.late,0);
 const delayed=audioSchedule(b,3600.4,10,10.2);
 assert(Math.abs(delayed.when-10.212)<1e-9);assert(Math.abs(delayed.offset-.362)<1e-9);
 assert(Math.abs(delayed.end-3600.75)<1e-9);
 assert.equal(audioSchedule(b,3600.4,10,11).valid,false,'expired audio cannot extend playable coverage');
});
test('frame presentation discards obsolete frames and preserves future frames',()=>{
 const queue=[0,.04,.08,.12,.16].map(timestamp=>({timestamp,duration:.04}));
 assert.equal(takeDueFrame(queue,.095).timestamp,.08);
 assert.deepEqual(queue.map(f=>f.timestamp),[.12,.16]);
 assert.equal(takeDueFrame(queue,.1),null);assert.equal(takeDueFrame(queue,.16).timestamp,.16);
 assert.equal(queue.length,0);
});
test('actual playback loop uses audible time, draws only latest due frame, and re-buffers both streams on starvation',async()=>{
 let render=10,rafId=0;const callbacks=new Map(),drawn=[],starts=[],stopped=[],status=[],errors=[];
 const previousRAF=globalThis.requestAnimationFrame,previousCancel=globalThis.cancelAnimationFrame;
 globalThis.requestAnimationFrame=fn=>{callbacks.set(++rafId,fn);return rafId;};
 globalThis.cancelAnimationFrame=id=>callbacks.delete(id);
 const advance=async time=>{render=time;const batch=[...callbacks.values()];callbacks.clear();batch.forEach(fn=>fn());await settle();};
 const ctx={state:'running',outputLatency:.2,get currentTime(){return render},getOutputTimestamp(){return {contextTime:render-.201,performanceTime:performance.now()-1}},createGain:()=>({gain:{value:1},connect(){},disconnect(){}}),destination:{},createBufferSource(){return {connect(){},disconnect(){},start(when,offset){starts.push({when,offset})},stop(){stopped.push(1)}}}};
 const track={async getCodec(){return 'test'},async canDecode(){return true},async getLanguageCode(){return 'spa'},async getName(){return ''},async getDisplayWidth(){return 640},async getDisplayHeight(){return 480}};
 let resolvePending;
 const decoderModule={
  ALL_FORMATS:[],CustomSource:class{},Input:class{async getPrimaryVideoTrack(){return track}async getAudioTracks(){return [track]}async getFirstTimestamp(){return 0}async getDurationFromMetadata(){return 20}dispose(){}},
  VideoSampleSink:class{samples(){let i=0;return {next:async()=>{if(i<4){const timestamp=i++*.04;return {value:{timestamp,duration:.04,drawWithFit(){drawn.push(timestamp)},close(){}},done:false};}return new Promise(resolve=>{resolvePending=resolve})},return:async()=>{resolvePending?.({done:true});return {done:true}}}}},
  AudioBufferSink:class{async *buffers(){for(let i=0;i<200;i++)yield {timestamp:i*.1,duration:.1,buffer:{duration:.1}}}}
 };
 let player;
 try{
  player=await createVideoPlayer({decoderModule,item:{id:'TEST_VIDEO_FILE_1234',size:1024},canvas:{width:640,height:480,getContext:()=>({drawImage(f){drawn.push(f.timestamp)}})},getToken:()=>'',audioContext:ctx,onStatus:s=>status.push(s),onUpdate(){},onError:s=>errors.push(s),onTracks(){}});
  await player.play();await settle();
  assert.deepEqual(drawn,[0]);assert(Math.abs(starts[0].when-10.31)<1e-8,'default delays audio by 60ms');
  assert(starts.at(-1).when<10.8,'audio cannot be pre-scheduled seconds ahead');
  await advance(10.54);
  assert.deepEqual(drawn,[0,.08],'skips obsolete .04 frame while anticipating next display paint');
  assert(Math.abs(player.position-.09)<.002);
  await advance(11.2);
  assert(status.some(s=>s.includes('Sincronizando audio y vídeo')));
  assert(stopped.length>0,'audio scheduled ahead is stopped when video stalls');
  assert(player.position<.2,'resume from last shared buffered point, not ahead of the picture');
  assert.equal(errors.length,0);
 }finally{player?.dispose();globalThis.requestAnimationFrame=previousRAF;globalThis.cancelAnimationFrame=previousCancel;}
});

test('audio calibration defaults to a small delay and supports precise signed correction',()=>{
 assert.equal(normalizeAudioDelay(''),60);assert.equal(normalizeAudioDelay('0'),0);
 assert.equal(normalizeAudioDelay(123),120);assert.equal(normalizeAudioDelay(-129),-130);
 assert.equal(normalizeAudioDelay(1000),500);assert.equal(normalizeAudioDelay(-1000),-500);
 const buffer={timestamp:5,buffer:{duration:.1}};
 assert(Math.abs(audioSchedule(buffer,5,10+.12,9).when-10.12)<1e-10);
});
test('continuous brightness reverses immediately after reaching either extreme',()=>{
 let level=100;
 level=brightnessAfterMovement(level,-1000,400);assert.equal(level,150);
 level=brightnessAfterMovement(level,26,400);assert.equal(level,140);
 level=brightnessAfterMovement(level,1000,400);assert.equal(level,20);
 level=brightnessAfterMovement(level,-26,400);assert.equal(level,30);
});


test('render clock holds its rate for three hours even when output estimates drift progressively',()=>{
 let time=10,drift=0;
 const ctx={state:'running',outputLatency:.2,get currentTime(){return time},getOutputTimestamp(){return{contextTime:time-.2-drift,performanceTime:1000}}};
 const clock=createAudioRenderClock(ctx,1000);
 const start=clock.now();
 for(let seconds=1;seconds<=10800;seconds+=13){
  time=10+seconds;drift=seconds*.003;
  assert(Math.abs(clock.now()-start-seconds)<1e-8,'never accumulate drift from estimated output time');
 }
 assert.equal(audioMaySchedule(3,2.9,1,.2,0),false,'sound must not run past the visible image');
 assert.equal(audioMaySchedule(1.2,1.1,1,.2,.06),true);
});
test('real playback loop keeps video and audio on the same media timeline for 120 simulated seconds',async()=>{
 let render=10,rafId=0,drawn=null,created=0,closed=0,lastScheduled=0,player;
 const callbacks=new Map(),errors=[],statuses=[],reports=[];
 const previousRAF=globalThis.requestAnimationFrame,previousCancel=globalThis.cancelAnimationFrame;
 globalThis.requestAnimationFrame=fn=>{callbacks.set(++rafId,fn);return rafId;};globalThis.cancelAnimationFrame=id=>callbacks.delete(id);
 // An Android-like timestamp estimate falls progressively behind the actual
 // render clock by 0.7%: the OLD implementation would be almost 1s late here.
 const ctx={state:'running',outputLatency:.2,get currentTime(){return render},getOutputTimestamp(){return{contextTime:render-.201-(render-10)*.007,performanceTime:performance.now()-1}},
  createGain:()=>({gain:{value:1},connect(){},disconnect(){}}),destination:{},
  createBufferSource(){return {connect(){},disconnect(){},start(when){lastScheduled=when;},stop(){}}}};
 const track={async getCodec(){return 'test'},async canDecode(){return true},async getLanguageCode(){return 'spa'},async getName(){return ''},async getDisplayWidth(){return 640},async getDisplayHeight(){return 480}};
 const decoderModule={ALL_FORMATS:[],CustomSource:class{},Input:class{async getPrimaryVideoTrack(){return track}async getAudioTracks(){return [track]}async getFirstTimestamp(){return 0}async getDurationFromMetadata(){return 180}dispose(){}},
  VideoSampleSink:class{async *samples(start){for(let i=Math.floor(start*25);i<4500;i++){const timestamp=i/25;created++;let released=false;yield {timestamp,duration:.04,drawWithFit(){assert(!released);drawn=timestamp;},close(){assert(!released,'close each frame once');released=true;closed++;}};}}},
  AudioBufferSink:class{async *buffers(start){for(let i=Math.floor(start*10);i<1800;i++)yield {timestamp:i/10,duration:.1,buffer:{duration:.1}}}}
 };
 try{
  player=await createVideoPlayer({decoderModule,item:{id:'TEST_VIDEO_FILE_LONG_1234',size:1024},canvas:{width:640,height:480,getContext:()=>({})},getToken:()=>'',audioContext:ctx,onStatus:s=>statuses.push(s),onUpdate:d=>{if(d.sync)reports.push(d.sync)},onError:s=>errors.push(s),onTracks(){}});
  await player.play();await settle();
  // Drive animation with a synthetic render clock, no real-time sleep.
  for(let i=1;i<=3012;i++){
   render=10+i*.04;const batch=[...callbacks.values()];callbacks.clear();batch.forEach(fn=>fn());await settle();
   const expected=Math.max(0,render-10.45);
   assert(Math.abs(player.position-expected)<.005,'clock never follows drifting output estimates');
   assert(Math.abs(drawn-expected)<.065,'displayed frame remains within a frame of the common clock');
   assert(lastScheduled-render<.6,'no seconds of detached audio scheduled ahead');
  }
  assert.equal(errors.length,0);assert(!statuses.some(s=>s.includes('Sincronizando')));assert(reports.length>0);
 }finally{player?.dispose();await settle();globalThis.requestAnimationFrame=previousRAF;globalThis.cancelAnimationFrame=previousCancel;}
 assert.equal(created,closed,'all native video frames released on pause/dispose');
});

import {readFile} from 'node:fs/promises';
import * as mb from 'mediabunny';
import {remuxAvcAac,nativeMime,bufferedRange} from './native-player.js';
test('native MIME is restricted to AVC/AAC and buffered seeking checks the actual range',()=>{
 assert.equal(nativeMime('avc1.640028','mp4a.40.2'),'video/mp4; codecs="avc1.640028, mp4a.40.2"');
 assert.equal(nativeMime('hev1.1','mp4a.40.2'),'');assert.equal(nativeMime('avc1.640028','ac-3'),'');
 const ranges={length:2,start:i=>[0,20][i],end:i=>[6,26][i]};
 assert.deepEqual(bufferedRange(ranges,23),{start:20,end:26});assert.equal(bufferedRange(ranges,14),null);
});
test('real MKV AVC/AAC packets remux into native fragmented MP4 without re-encoding, including seek',async()=>{
 const bytes=await readFile(new URL('./test-fixtures/avc-aac.mkv',import.meta.url));
 const input=new mb.Input({source:new mb.BlobSource(new Blob([bytes])),formats:mb.ALL_FORMATS});
 try{
  const video=await input.getPrimaryVideoTrack(),audio=await input.getPrimaryAudioTrack(),first=await input.getFirstTimestamp([video,audio]);
  for(const startAt of [0,3.4]){
   const chunks=[];await remuxAvcAac({mb,video,audio,first,startAt,signal:new AbortController().signal,onBytes:data=>chunks.push(data)});
   assert(chunks.length>=4);assert.equal(Buffer.from(chunks[0]).toString('ascii',4,8),'ftyp');assert.equal(Buffer.from(chunks[1]).toString('ascii',4,8),'moov');
   const remuxed=new mb.Input({source:new mb.BlobSource(new Blob(chunks)),formats:mb.ALL_FORMATS});
   try{
    const v=await remuxed.getPrimaryVideoTrack(),a=await remuxed.getPrimaryAudioTrack();assert.equal(await v.getCodec(),'avc');assert.equal(await a.getCodec(),'aac');
    const sourceVs=new mb.EncodedPacketSink(video),sourceAs=new mb.EncodedPacketSink(audio);
    const key=await sourceVs.getKeyPacket(first+startAt,{verifyKeyPackets:true})||await sourceVs.getFirstPacket({verifyKeyPackets:true});
    const ap=await sourceAs.getPacket(key.timestamp)||await sourceAs.getFirstPacket();
    const outV=new mb.EncodedPacketSink(v),outA=new mb.EncodedPacketSink(a);
    assert.deepEqual((await outV.getFirstPacket()).data,key.data);
    assert.deepEqual((await outA.getFirstPacket()).data,ap.data);
    // Remux must keep the timebase across the entire remaining segment.
    for(const [before,after] of [[sourceVs.packets(key),outV.packets()],[sourceAs.packets(ap),outA.packets()]]){
     let initial=null,count=0;for await(const packet of before){const next=await after.next();assert(!next.done);const difference=next.value.timestamp-(packet.timestamp-first);if(initial===null)initial=difference;assert(Math.abs(initial-difference)<.003,'no cumulative timestamp drift during remux');assert.deepEqual(next.value.data,packet.data);count++;}
     assert(count>10);assert((await after.next()).done);
    }
   }finally{remuxed.dispose();}
  }
 }finally{input.dispose();}
});

import {createNativeController} from './native-player.js';
test('native session appends real fragments, starts at requested time and revokes old blob URLs when seeking',async()=>{
 const bytes=await readFile(new URL('./test-fixtures/avc-aac.mkv',import.meta.url));
 const input=new mb.Input({source:new mb.BlobSource(new Blob([bytes])),formats:mb.ALL_FORMATS});
 const originalMS=globalThis.MediaSource,createURL=URL.createObjectURL,revokeURL=URL.revokeObjectURL;
 const urls=new Map(),revoked=[],appended=[],updates=[],failures=[];let uid=0,controller;
 const empty={length:0,start(){return 0},end(){return 0}};
 class BufferMock extends EventTarget{
  buffered=empty;updating=false;
  appendBuffer(data){const box=Buffer.from(data).toString('ascii',4,8);appended.push(box);this.updating=true;queueMicrotask(()=>{if(box==='mdat')this.buffered={length:1,start(){return 0},end(){return 6.1}};this.updating=false;this.dispatchEvent(new Event('updateend'));});}
  remove(){this.dispatchEvent(new Event('updateend'));}
 }
 class MediaSourceMock extends EventTarget{
  readyState='closed';duration=0;addSourceBuffer(){this.sb=new BufferMock();return this.sb;}
  endOfStream(){this.readyState='ended';}
 }
 class MediaMock extends EventTarget{
  currentTime=0;volume=1;paused=true;error=null;
  set src(url){this.ms=urls.get(url);const ms=this.ms;queueMicrotask(()=>{ms.readyState='open';ms.dispatchEvent(new Event('sourceopen'));});}
  get buffered(){return this.ms?.sb?.buffered||empty;}
  async play(){this.paused=false;if(this.buffered.length)this.dispatchEvent(new Event('playing'));}
  pause(){this.paused=true;this.dispatchEvent(new Event('pause'));}
  removeAttribute(){this.ms=null;}load(){}
 }
 globalThis.MediaSource=MediaSourceMock;URL.createObjectURL=ms=>{const url='blob:local-test-'+(++uid);urls.set(url,ms);return url;};
 URL.revokeObjectURL=url=>{revoked.push(url);urls.delete(url);};
 try{
  const video=await input.getPrimaryVideoTrack(),audio=await input.getPrimaryAudioTrack(),first=await input.getFirstTimestamp([video,audio]),media=new MediaMock();
  controller=createNativeController({mb,video,tracks:[{track:audio,index:0,codec:'aac',nativeSupported:true,mime:'video/mp4',supported:true}],selected:0,media,first,duration:6,startAt:2.3,mime:'video/mp4',onUpdate:d=>updates.push(d),onStatus(){},onEnded(){},onFailure:e=>failures.push(e)});
  controller.play();for(let i=0;i<200&&!updates.some(d=>d.playing&&!d.loading);i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(failures.length,0);assert.equal(controller.position,2.3);assert(updates.some(d=>d.playing&&!d.loading));assert(appended.includes('moof')&&appended.includes('mdat'));
  controller.pause();assert.equal(controller.playing,false);controller.seek(3.5);assert.equal(controller.position,3.5);assert.equal(uid,1,'buffered seek keeps same stream');
  controller.dispose();assert.equal(urls.size,0);assert.equal(revoked.length,1);
 }finally{controller?.dispose();input.dispose();globalThis.MediaSource=originalMS;URL.createObjectURL=createURL;URL.revokeObjectURL=revokeURL;}
});
