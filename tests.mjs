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

import {musicGroups,trackInfo,readMusicTags,fetchMusicBlob,createMusicPlayer,MAX_AUDIO_BYTES} from './music.js';
import * as musicDecoder from 'mediabunny';

test('music scan keeps artist/album hierarchy and selects named front cover, never indexing images as songs',async()=>{
 const artistId='MUSIC_ARTIST_TEST_123',albumId='MUSIC_ALBUM_TEST_123',discId='MUSIC_DISC_TEST_1234';
 const trackA='MUSIC_TRACK_TEST_AAAA',trackB='MUSIC_TRACK_TEST_BBBB',front='MUSIC_COVER_TEST_1234';
 const children={
  [exampleMusic]:[pretendFolder(artistId,'Artista')],
  [artistId]:[pretendFolder(albumId,'Álbum')],
  [albumId]:[{id:'MUSIC_BACK_TEST_1234',name:'Contraportada.jpg',mimeType:'image/jpeg',size:'2200'},{id:front,name:'Portada.jpg',mimeType:'image/jpeg',size:'1400',modifiedTime:'v2'},{id:trackA,name:'02 - Artista - Segunda.mp3',mimeType:'audio/mpeg',size:'800'},pretendFolder(discId,'CD 2')],
  [discId]:[{id:trackB,name:'01 - Tercera.mp3',mimeType:'audio/mpeg',size:'900'}]
 };
 const rows=await scanFolder(exampleMusic,async(path,p)=>path.startsWith('files/')?{mimeType:FOLDER_MIME}:{files:children[p.q.match(/'([^']+)'/)[1]]||[]},()=>{},'music');
 assert.equal(rows.length,2);assert(rows.every(t=>t.musicAlbumFolder===albumId&&t.musicCover.id===front));const lib=musicGroups(rows);
 assert.equal(lib.artistList.length,1);assert.equal(lib.albumList.length,1);assert.deepEqual(lib.albumList[0].tracks.map(t=>t.id),[trackA,trackB]);assert.equal(lib.albumList[0].tracks[0].title,'Segunda');assert.equal(lib.albumList[0].tracks[1].disc,2);
 const tags=musicGroups(rows,t=>t.id===trackB?{title:'Título en ID3',artist:'Invitado',trackNumber:3,discNumber:2}:null);
 assert.equal(tags.tracks.get(trackB).title,'Título en ID3');assert.equal(tags.tracks.get(trackB).trackArtist,'Invitado');assert.equal(tags.albumList[0].artist,'Artista');
 assert.equal(trackInfo({id:trackA,kind:'music',fileName:'Byron Jay - Título.mp3',folder:'Disco'}).artist,'Byron Jay');
});
test('real MP3 embedded ID3 metadata and front picture parse from blob and bounded Drive ranges',async()=>{
 const {readFile}=await import('node:fs/promises'),bytes=new Uint8Array(await readFile(new URL('./test-fixtures/music-id3.mp3',import.meta.url))),id='MUSIC_TAGS_TEST_12345',blob=new Blob([bytes],{type:'audio/mpeg'});
 const tags=await readMusicTags({item:{id},blob,decoderModule:musicDecoder});
 assert.equal(tags.title,'Pista de prueba');assert.equal(tags.album,'Disco de prueba');assert.equal(tags.artist,'Artista de prueba');assert.equal(tags.trackNumber,2);assert.equal(tags.genre,'Rock');assert.equal(tags.year,2026);assert.equal(tags.picture.type,'image/jpeg');assert(tags.picture.size>0);
 // The real authenticated range source also works with the demuxer's metadata requests.
 const savedFetch=globalThis.fetch;let requested=0;
 try{globalThis.fetch=async(url,opt)=>{assert(!String(url).includes('private-test'));assert.equal(opt.headers.Authorization,'Bearer private-test');const [a,b]=opt.headers.Range.slice(6).split('-').map(Number);requested+=b-a+1;return new Response(bytes.slice(a,b+1),{status:206,headers:{'content-range':'bytes '+a+'-'+b+'/'+bytes.length}});};
  const result=await readMusicTags({item:{id,size:bytes.length},getToken:()=> 'private-test',decoderModule:musicDecoder});assert.equal(result.title,tags.title);assert.equal(result.picture.size,tags.picture.size);assert(requested<=8*1024*1024);
 }finally{globalThis.fetch=savedFetch;}
});
test('music download is private, typed, bounded and rejects out-of-limit tracks',async()=>{
 let called=0;const item={id:'MUSIC_DOWNLOAD_TEST_123',format:'MP3',size:3};
 const blob=await fetchMusicBlob({item,getToken:()=> 'secret-token',fetcher:async(url,opt)=>{called++;assert(!url.includes('secret-token'));assert.equal(opt.headers.Authorization,'Bearer secret-token');assert.equal(opt.credentials,'omit');return new Response(new Uint8Array([1,2,3]));}});
 assert.equal(blob.type,'audio/mpeg');assert.equal(blob.size,3);assert.equal(called,1);
 await assert.rejects(fetchMusicBlob({item:{...item,size:MAX_AUDIO_BYTES+1},getToken:()=> 'secret-token',fetcher:()=>{throw Error('should not fetch')}}),/96 MB/);
});
test('audio player auto-next, prefetch, shuffle, no duplicate playback, repeat and cancellation',async()=>{
 const events=new Map(),audio={paused:true,currentTime:0,duration:120,src:'',addEventListener(n,fn){events.set(n,fn)},pause(){this.paused=true;events.get('pause')?.()},async play(){this.paused=false;events.get('playing')?.()},load(){this.currentTime=0;},removeAttribute(){this.src=''},emit(n){events.get(n)?.()}};
 const items=['TRACK_FIRST_EXAMPLE','TRACK_SECOND_EXAMPLE','TRACK_THIRD_EXAMPLE'].map(id=>({id,size:1024})),loaded=[],revoked=[];
 let seq=0;const p=createMusicPlayer({audio,load:async(item,opts)=>{loaded.push([item.id,opts.preload]);return new Blob(['example']);},canPreload:()=>true,createUrl:()=> 'blob:test'+(++seq),revokeUrl:u=>revoked.push(u),random:()=>0});
 const wait=async fn=>{for(let i=0;i<40&&!fn();i++)await new Promise(r=>setTimeout(r,2));assert(fn());};
 p.start(items,items[0].id);await wait(()=>p.snapshot().playing&&loaded.some(x=>x[0]===items[1].id&&x[1]));
 audio.emit('ended');await wait(()=>p.snapshot().playing&&p.snapshot().current.id===items[1].id);
 assert.equal(loaded.filter(x=>x[0]===items[1].id).length,1,'preloaded next song is reused');
 p.seek(20);assert.equal(audio.currentTime,20);p.previous();await wait(()=>p.snapshot().playing&&p.snapshot().current.id===items[0].id);assert.equal(loaded.filter(x=>x[0]===items[0].id).length,1,'previous uses memory, not a second Drive request');p.previous();assert.equal(audio.currentTime,0);
 p.toggleShuffle();assert.equal(p.snapshot().shuffle,true);assert.equal(new Set(p.snapshot().queue.map(x=>x.id)).size,3);
 p.choose(items[2].id);await wait(()=>p.snapshot().playing&&p.snapshot().current.id===items[2].id);
 p.cycleRepeat();p.cycleRepeat();assert.equal(p.snapshot().repeat,'one');audio.currentTime=119;audio.emit('ended');await wait(()=>audio.currentTime===0&&p.snapshot().playing);
 p.stop();assert.equal(p.snapshot().current,null);assert(revoked.length>=3);
 let resolve;const pending=createMusicPlayer({audio,load:()=>new Promise(r=>{resolve=r}),createUrl:()=>{throw Error('cancelled load must not reach audio');}});
 pending.start(items);await wait(()=>typeof resolve==='function');pending.suspend();resolve(new Blob(['test']));await new Promise(r=>setTimeout(r,5));assert.equal(pending.snapshot().playing,false);assert.equal(pending.snapshot().loading,false);
});

test('PWA CSP permits local blob audio and media sources without permitting external media origins',async()=>{
 const {readFile}=await import('node:fs/promises'),html=await readFile(new URL('./index.html',import.meta.url),'utf8');
 const policy=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];assert(policy);
 const directives=new Map(policy.split(';').map(d=>d.trim().split(/\s+/)).filter(([k])=>k).map(([k,...v])=>[k,v]));
 assert.deepEqual(directives.get('frame-src'),['https://accounts.google.com','https://apis.google.com','https://docs.google.com','https://www.youtube-nocookie.com']);assert.deepEqual(directives.get('media-src'),["'self'",'blob:']);assert.deepEqual(directives.get('object-src'),["'none'"]);assert(!directives.get('script-src').includes('blob:'));
});

test('WAV and mislabeled WAP are indexed and valid PCM WAVE is served as audio/wav',async()=>{
 // Generate a genuine 0.25 second PCM mono WAV with a 440 Hz tone.
 const sampleRate=16000,count=sampleRate/4,bytes=Buffer.alloc(44+count*2);
 bytes.write('RIFF',0);bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
 bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(sampleRate,24);bytes.writeUInt32LE(sampleRate*2,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);
 bytes.write('data',36);bytes.writeUInt32LE(count*2,40);
 for(let i=0;i<count;i++)bytes.writeInt16LE(Math.round(1000*Math.sin(2*Math.PI*440*i/sampleRate)),44+i*2);
 for(const extension of ['wav','WAV','wave','wap']){
  const f={id:'TEST_WAVE_AUDIO_ID_123',name:'Tema.'+extension,mimeType:'application/octet-stream',size:bytes.length};
  assert.equal(mediaFormat(f,'music'),extension.toUpperCase());
  const item={...f,format:extension.toUpperCase()};
  const blob=await fetchMusicBlob({item,getToken:()=> 'test-token',fetcher:()=>new Response(bytes)});
  assert.equal(blob.type,'audio/wav');assert.equal(blob.size,bytes.length);
  const input=new musicDecoder.Input({source:new musicDecoder.BlobSource(blob),formats:musicDecoder.ALL_FORMATS});
  try{const track=await input.getPrimaryAudioTrack();assert(track);assert.equal(await track.getSampleRate(),sampleRate);assert(Math.abs(await input.computeDuration()-0.25)<0.001);}finally{input.dispose();}
 }
 const item={id:'TEST_WAVE_AUDIO_ID_123',format:'WAP',size:4};
 await assert.rejects(fetchMusicBlob({item,getToken:()=> 'test-token',fetcher:()=>new Response('fake')}),/cabecera WAV/);
 const mislabeled=await fetchMusicBlob({item:{...item,format:'MP3',size:bytes.length},getToken:()=> 'test-token',fetcher:()=>new Response(bytes)});
 assert.equal(mislabeled.type,'audio/wav');
});


test('music primes only the selected album first track, reuses it, and discards memory on stop or lost authorization',async()=>{
 const handlers=new Map(),audio={paused:true,currentTime:0,duration:40,addEventListener(n,fn){handlers.set(n,fn)},pause(){this.paused=true;handlers.get('pause')?.()},async play(){this.paused=false;handlers.get('playing')?.()},load(){this.currentTime=0},removeAttribute(){this.src=''}};
 let connected=true,loads=[],urls=0;const items=[{id:'TRACK_EXAMPLE_PRIME_01',size:1024,modifiedTime:'v1'},{id:'TRACK_EXAMPLE_PRIME_02',size:1024,modifiedTime:'v1'}];
 const player=createMusicPlayer({audio,load:async(item,o)=>{loads.push([item.id,o.preload]);return new Blob([new Uint8Array(1024)])},canPreload:()=>connected,createUrl:()=> 'blob:prime-'+ ++urls,revokeUrl:()=>{}});
 const wait=async fn=>{for(let i=0;i<80&&!fn();i++)await new Promise(r=>setTimeout(r,2));assert(fn());};
 player.prime(items[0]);player.prime(items[0]);await wait(()=>loads.length===1);
 assert.deepEqual(loads,[[items[0].id,true]]);assert.equal(player.snapshot().current,null);
 player.start(items);await wait(()=>player.snapshot().playing&&loads.some(x=>x[0]===items[1].id));assert.equal(loads.filter(x=>x[0]===items[0].id).length,1);
 player.next();await wait(()=>player.snapshot().playing&&player.snapshot().index===1);assert.equal(loads.filter(x=>x[0]===items[1].id).length,1);
 player.choose(items[0].id);await wait(()=>player.snapshot().playing&&player.snapshot().index===0);assert.equal(loads.filter(x=>x[0]===items[0].id).length,1);
 connected=false;player.choose(items[1].id);await wait(()=>player.snapshot().playing&&player.snapshot().index===1);assert.equal(loads.filter(x=>x[0]===items[1].id).length,2,'no cached playback when authorization is unavailable');
 player.stop();connected=true;player.start(items);await wait(()=>player.snapshot().playing);assert.equal(loads.filter(x=>x[0]===items[0].id).length,2,'stopping clears private audio memory');
 player.stop();
});

test('private progressive audio worker validates the requesting tab and forwards ranges without buffering the whole track',async()=>{
 const {readFile}=await import('node:fs/promises'),{runInNewContext}=await import('node:vm');
 const scope='https://example.test/alojo/',handlers=new Map(),calls=[];
 const size=4096,id='DEMO_TRACK_FILE_12345',key='0'.repeat(32),token='private-test-token',expiry=Date.now()+100000;
 let bodyController;
 const fetcher=async(url,opt)=>{
  calls.push({url,opt});const range=opt.headers.Range;
  const [start,end]=range?range.slice(6).split('-').map(Number):[0,size-1];
  const data=new ReadableStream({start(controller){bodyController=controller;controller.enqueue(new Uint8Array([1,2]));}});
  return new Response(data,{status:range?206:200,headers:{'content-length':String(end-start+1),...(range?{'content-range':'bytes '+start+'-'+end+'/'+size}:{})}});
 };
 const source=await readFile(new URL('./sw.js',import.meta.url),'utf8');
 runInNewContext(source,{self:{registration:{scope},addEventListener(n,fn){handlers.set(n,fn)}},Response,Headers,AbortController,AbortSignal,URL,fetch:fetcher});
 const client={id:'tab-one',type:'window',url:scope};
 let ack;
 handlers.get('message')({source:client,data:{type:'alojo-audio-open-v1',key,id,size,mime:'audio/mpeg',token,expiry},ports:[{postMessage(x){ack=x}}]});
 assert.equal(ack.ok,true);
 const request=(clientId='tab-one',range='bytes=0-1023',destination='audio')=>new Promise(resolve=>handlers.get('fetch')({clientId,request:{url:scope+'__alojo_audio/'+key,method:'GET',destination,headers:new Headers(range?{range}:{}),signal:new AbortController().signal},respondWith:resolve}));
 assert.equal((await request('tab-two')).status,403);assert.equal((await request('tab-one','bytes=0-10','')).status,403);assert.equal(calls.length,0);
 assert.equal((await request('tab-one','bytes=9999-')).status,416);
 const response=await request();assert.equal(response.status,206);assert.equal(response.headers.get('content-range'),'bytes 0-1023/4096');assert.equal(response.headers.get('content-type'),'audio/mpeg');assert.equal(response.headers.get('cache-control'),'no-store');
 assert.equal(calls[0].opt.headers.Authorization,'Bearer '+token);assert.equal(calls[0].opt.headers.Range,'bytes=0-1023');assert(!calls[0].url.includes(token));
 // Response is available while the upstream stream is still open, rather than after Blob completion.
 const reader=response.body.getReader();assert.deepEqual([...((await reader.read()).value)],[1,2]);bodyController.close();await reader.read();
 handlers.get('message')({source:{...client,id:'tab-two'},data:{type:'alojo-audio-close-v1',key}});assert.equal((await request()).status,206);bodyController.close();
 handlers.get('message')({source:client,data:{type:'alojo-audio-close-v1',key}});
 assert.equal((await request()).status,403);assert.equal(calls[0].opt.signal.aborted,true);
});

test('progressive audio lease only uses a random local URL and revokes when canceled or unsupported',async()=>{
 const {openMusicStream}=await import('./music.js');
 const item={id:'PRIVATE_DEMO_FILE_1234',format:'MP3',size:4096},ctrl=new AbortController(),messages=[],key='a'.repeat(32);
 const worker={postMessage(d,ports){messages.push(d);if(ports)ports[0].postMessage({ok:true});}};
 const options={item,token:'secret-demo-token',expiry:Date.now()+10000,signal:ctrl.signal,worker,base:'https://demo.test/alojo/index.html',newKey:()=>key};
 const lease=await openMusicStream(options);assert.equal(lease.url,'https://demo.test/alojo/__alojo_audio/'+key);assert(!lease.url.includes(item.id)&&!lease.url.includes(options.token));ctrl.abort();assert.equal(messages.at(-1).type,'alojo-audio-close-v1');
 const unsupported=await openMusicStream({...options,signal:new AbortController().signal,item:{...item,format:'FLAC'}});assert.equal(unsupported,null);
 const deadWorker={postMessage(d){messages.push(d)}};const timeout=await openMusicStream({...options,signal:new AbortController().signal,worker:deadWorker,ackTimeout:5});assert.equal(timeout,null);assert.equal(messages.at(-1).type,'alojo-audio-close-v1');
});

test('music uses progressive URL without full-file download and recovers automatically via Blob if streaming fails',async()=>{
 const events=new Map(),audio={paused:true,currentTime:0,duration:120,src:'',addEventListener(n,fn){events.set(n,fn)},pause(){this.paused=true;events.get('pause')?.()},async play(){this.paused=false;events.get('playing')?.()},load(){this.currentTime=0;},removeAttribute(){this.src=''},emit(n){events.get(n)?.()}};
 let opens=0,closes=0,loads=0;const item={id:'PROGRESSIVE_TRACK_TEST',size:1024,format:'MP3'};
 const p=createMusicPlayer({audio,load:async()=>{loads++;return new Blob(['test']);},openStream:async()=>{opens++;return {url:'https://demo.test/__alojo_audio/test',close(){closes++;}}},createUrl:()=> 'blob:compatible',revokeUrl:()=>{}});
 const wait=async fn=>{for(let i=0;i<50&&!fn();i++)await new Promise(r=>setTimeout(r,2));assert(fn());};
 p.start([item]);await wait(()=>p.snapshot().playing);
 assert.equal(p.snapshot().streaming,true);assert.equal(loads,0,'stream starts before any full-file load');assert.equal(opens,1);
 audio.currentTime=45;audio.emit('error');await wait(()=>p.snapshot().playing&&!p.snapshot().streaming);assert.equal(closes,1);assert.equal(loads,1);assert.equal(audio.currentTime,45);assert.equal(audio.src,'blob:compatible');p.stop();
});

test('app disables zoom gestures and shell selection but preserves editable text and media controls',async()=>{
 const {readFile}=await import('node:fs/promises'),html=await readFile(new URL('./index.html',import.meta.url),'utf8'),css=await readFile(new URL('./style.css',import.meta.url),'utf8');
 assert.match(html,/maximum-scale=1, user-scalable=no/);
 assert.match(css,/body,body \*\{[^}]*user-select:none/);assert.match(css,/\[contenteditable=true\][^}]*user-select:text/);assert.match(css,/input\[type=range\]\{touch-action:none\}/);
});

import {movieIdentity,fetchMovieMetadata,safeMovieImage,safeMovieLink} from './movie-metadata.js';
test('movie names remove release tags but retain legitimate titles and explicit years',()=>{
 assert.deepEqual(movieIdentity('Example.Film.2024.1080p.WEB-DL.x264.mkv'),{name:'Example Film',year:2024,alternate:'Example Film 2024',imdb:''});
 assert.equal(movieIdentity('[Audio Latino] Ejemplo (2023).mp4.mp4').name,'Ejemplo');
 assert.equal(movieIdentity('1917.mkv').name,'1917');
 assert.equal(movieIdentity('Wonder Woman 1984.mp4').alternate,'Wonder Woman 1984');
 assert.equal(safeMovieImage('https://evil.example/cover.jpg'),'');
 assert.equal(safeMovieImage('https://user:secret@images.metahub.space/x'),'');
 assert.equal(safeMovieLink('https://www.imdb.com/title/tt1234567/'),'https://www.imdb.com/title/tt1234567/');
});
const movieJSON=body=>new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}});
test('film search requires exact movie title/year, returns poster and richer metadata; no private credentials',async()=>{
 const seed={id:'tt1234567',name:'Example Film',type:'movie',releaseInfo:'2024',poster:'https://images.metahub.space/poster/medium/tt1234567/img'};
 const fetcher=async(raw,opts)=>{assert.equal(opts.credentials,'omit');assert.equal(opts.headers,undefined);const u=new URL(raw);
  if(u.pathname.includes('/catalog/'))return movieJSON({metas:[seed,{...seed,id:'tt1234568',releaseInfo:'2012'},{...seed,id:'tt1234569',name:'Another Example Film'}]});
  if(u.pathname.includes('/meta/'))return movieJSON({meta:{...seed,background:'https://image.tmdb.org/t/p/original/test.jpg',description:'Example synopsis.',genres:['Action','Drama'],runtime:'110 min',director:['Example Director'],cast:['Example Actor'],imdbRating:'7.5'}});
  return movieJSON({});
 };
 const res=await fetchMovieMetadata('Example Film (2024).1080p.mkv',{fetcher});assert.equal(res.id,seed.id);assert.equal(res.runtime,110);assert.deepEqual(res.genres,['Acción','Drama']);assert.equal(res.rating,7.5);assert.equal(res.poster,seed.poster);assert.equal(res.cast[0],'Example Actor');assert.equal(res.summaryLanguage,'en');
 assert.equal(await fetchMovieMetadata('Example Film (1999).mp4',{fetcher}),null);
 assert.equal(await fetchMovieMetadata('Example Film.mp4',{fetcher}),null);
});
test('Spanish movie title resolves through Wikidata IMDb and Spanish plot; explicit IMDb fixes a match',async()=>{
 const id='tt7654321',seed={id,type:'movie',name:'Example Movie',releaseInfo:'2020',description:'English synopsis.'};
 const fetcher=async raw=>{const u=new URL(raw);
  if(u.pathname.includes('/catalog/'))return movieJSON({metas:[]});
  if(u.pathname.includes('/meta/'))return movieJSON({meta:seed});
  if(u.hostname==='www.wikidata.org')return movieJSON({entities:{Q123:{claims:{P345:[{mainsnak:{datavalue:{value:id}}}],P31:[{mainsnak:{datavalue:{value:{id:'Q11424'}}}}],P577:[{mainsnak:{datavalue:{value:{time:'+2020-01-01T00:00:00Z'}}}}]},labels:{es:{value:'Película de ejemplo'}}}}});
  if(u.searchParams.get('list')==='search')return movieJSON({query:{search:[{pageid:123}]}});
  if(u.searchParams.has('exintro'))return movieJSON({query:{pages:{123:{pageid:123,title:'Película de ejemplo (película de 2020)',pageprops:{wikibase_item:'Q123'},extract:'Película de 2020.'}}}});
  return movieJSON({query:{pages:{123:{extract:'Introducción.\n== Sinopsis ==\nUna historia de ejemplo.\n== Reparto ==\nEjemplo'}}}});
 };
 const m=await fetchMovieMetadata('Película de ejemplo (2020).mkv',{fetcher});assert.equal(m.id,id);assert.equal(m.title,'Película de ejemplo');assert.equal(m.summary,'Una historia de ejemplo.');assert.equal(m.summaryLanguage,'es');assert.equal(m.originalTitle,'Example Movie');assert.match(m.poster,/tt7654321/);
 assert.equal((await fetchMovieMetadata('unknown',{override:'https://www.imdb.com/title/tt7654321/',fetcher})).id,id);
});

test('English Wikipedia is an independent poster source for films without Spanish or Cinemeta results',async()=>{
 const imdb='tt8765432',poster='https://upload.wikimedia.org/wikipedia/en/9/99/fictional-cover.jpg';
 const fetcher=async raw=>{const u=new URL(raw);
  if(u.hostname==='v3-cinemeta.strem.io'||u.hostname==='es.wikipedia.org')return movieJSON({});
  if(u.hostname==='www.wikidata.org')return movieJSON({entities:{Q987:{claims:{P345:[{mainsnak:{datavalue:{value:imdb}}}],P31:[{mainsnak:{datavalue:{value:{id:'Q11424'}}}}],P577:[{mainsnak:{datavalue:{value:{time:'+2019-01-01T00:00:00Z'}}}}]},labels:{en:{value:'Indie Film'}}}}});
  if(u.searchParams.get('list')==='search')return movieJSON({query:{search:[{pageid:987}]}});
  if(u.searchParams.has('exintro'))return movieJSON({query:{pages:{987:{pageid:987,title:'Indie Film (2019 film)',pageprops:{wikibase_item:'Q987'},thumbnail:{source:poster},extract:'An independent film.'}}}});
  return movieJSON({query:{pages:{987:{extract:'Introduction.\n== Plot ==\nAn example plot.\n== Cast ==\nExample'}}}});
 };
 const m=await fetchMovieMetadata('Indie Film (2019).mp4',{fetcher});assert.equal(m.id,imdb);assert.equal(m.poster,poster);assert.equal(m.summaryLanguage,'en');assert.equal(m.summary,'An example plot.');assert.match(m.wiki,/en\.wikipedia\.org/);assert.match(m.posterAlternates[0],/images\.metahub\.space/);
 assert.equal(await fetchMovieMetadata('Indie Film (2001).mp4',{fetcher}),null);
});
test('direct Wikidata search gets a Commons film poster when neither Wikipedia has an article',async()=>{
 const imdb='tt9876543',poster='https://upload.wikimedia.org/wikipedia/commons/thumb/1/12/example.jpg/600px-example.jpg';
 const fetcher=async raw=>{const u=new URL(raw);
  if(u.hostname==='commons.wikimedia.org')return movieJSON({query:{pages:{1:{imageinfo:[{thumburl:poster}]}}}});
  if(u.hostname!=='www.wikidata.org')return movieJSON({});
  if(u.searchParams.get('action')==='wbsearchentities')return movieJSON({search:[{id:'Q77'}]});
  return movieJSON({entities:{Q77:{claims:{P345:[{mainsnak:{datavalue:{value:imdb}}}],P31:[{mainsnak:{datavalue:{value:{id:'Q11424'}}}}],P577:[{mainsnak:{datavalue:{value:{time:'+2006-01-01T00:00:00Z'}}}}],P3383:[{mainsnak:{datavalue:{value:'Example.jpg'}}}]},labels:{en:{value:'Example Short'}}}}});
 };
 const m=await fetchMovieMetadata('Example Short (2006).mkv',{fetcher});assert.equal(m.poster,poster);assert.equal(m.id,imdb);assert.equal(m.year,2006);
});
test('private movie records attach only to local matching videos, never become catalog entries',async()=>{
 const {localMovieMetadata}=await import('./movie-metadata.js');
 const filmId='MOVIE_PRIVATE_TEST_001',manifestId='MOVIE_MANIFEST_TEST_01',other='OTHER_VIDEO_TEST_001',record={fileId:filmId,id:'tt1234567',title:'Private film',year:2014,poster:'https://image.tmdb.org/t/p/w500/test.jpg',posterAlternates:['https://evil.test/a','https://pics.filmaffinity.com/valid.jpg'],summary:'Test synopsis'};
 const calls=[];
 const list=await scanFolder(exampleMovie,async(path,p)=>{calls.push([path,p]);if(path==='files/'+exampleMovie)return {mimeType:FOLDER_MIME};if(path==='files/'+manifestId)return {version:1,entries:[record,{...record,fileId:'UNRELATED_TEST_FILE_ID'}]};return {files:[{id:filmId,name:'Rename.mkv',mimeType:'video/mp4'},{id:other,name:'Other.mp4',mimeType:'video/mp4'},{id:manifestId,name:'alojo-peliculas.json',mimeType:'application/json',size:'500'}]};},()=>{},'movies');
 assert.equal(list.length,2);const m=localMovieMetadata(list.find(i=>i.id===filmId).movieOverride);assert.equal(m.title,record.title);assert.deepEqual(m.posterAlternates,['https://pics.filmaffinity.com/valid.jpg']);assert.equal(list.find(i=>i.id===other).movieOverride,undefined);assert.equal(calls.find(([p])=>p==='files/'+manifestId)[1].alt,'media');assert.equal(localMovieMetadata({...record,poster:'https://evil.test/a'}),null);
});

import {movieFolderGroups,movieInFolder} from './library.js';
test('movie collections include descendants and preserve distinct subfolder filters',()=>{
 const items=[{folder:'Colección / 2. Saga / Secuelas'},{folder:'Colección / 2. Saga / Secuelas'},{folder:'Colección / 2. Saga'},{folder:'Colección / 10. Otra'},{folder:'Colección extra / 2. Saga'},{folder:'',group:'Sin carpeta'}];
 const groups=movieFolderGroups(items);
 assert.deepEqual(groups.filter(g=>g.path==='Colección'||g.path.startsWith('Colección /')).map(g=>[g.path,g.count]),[['Colección',4],['Colección / 2. Saga',3],['Colección / 2. Saga / Secuelas',2],['Colección / 10. Otra',1]]);
 assert.equal(items.filter(x=>movieInFolder(x,'Colección')).length,4);
 assert.equal(items.filter(x=>movieInFolder(x,'Colección / 2. Saga / Secuelas')).length,2);
 assert.equal(items.filter(x=>movieInFolder(x,'Sin carpeta')).length,1);
 assert.equal(items.filter(x=>movieInFolder(x,'')).length,items.length);
});

import {movieFolderNavigation} from './library.js';
test('collection cascade shows one branch, supports leaf siblings, parent and stale path recovery',()=>{
 const items=[{folder:'Saga A / Parte 1 / Trilogía / I'},{folder:'Saga A / Parte 1 / Trilogía / II'},{folder:'Saga A / Parte 1'},{folder:'Saga A / Parte 2'},{folder:'Saga B / Parte 1'},{folder:'',group:'Sin carpeta'}];
 const labels=entries=>entries.map(g=>g.label);
 let nav=movieFolderNavigation(items);
 assert.deepEqual(labels(nav.roots),['Saga A','Saga B','Sin carpeta']);assert.equal(nav.selected,null);assert.deepEqual(nav.children,[]);
 nav=movieFolderNavigation(items,'Saga A');assert.equal(nav.root.label,'Saga A');assert.deepEqual(labels(nav.children),['Parte 1','Parte 2']);assert.equal(nav.back,null);
 nav=movieFolderNavigation(items,'Saga A / Parte 1 / Trilogía / I');assert.equal(nav.selected.label,'I');assert.equal(nav.branch.label,'Trilogía');assert.deepEqual(labels(nav.children),['I','II']);assert.equal(nav.back.path,'Saga A / Parte 1');
 nav=movieFolderNavigation(items,'Saga A / Parte 1 / Eliminada');assert.equal(nav.selected.path,'Saga A / Parte 1');assert.deepEqual(labels(nav.children),['Trilogía']);
 nav=movieFolderNavigation(items,'Sin carpeta');assert.equal(nav.root.label,'Sin carpeta');assert.deepEqual(nav.children,[]);
 nav=movieFolderNavigation(items,'Eliminada / Nada');assert.equal(nav.selected,null);assert.deepEqual(nav.children,[]);
});

import {searchMovieCandidates,selectMovieCandidate} from './movie-metadata.js';
test('manual movie lookup finds numbered sequels without weakening automatic matching',async()=>{
 const movies=[{id:'tt1000001',type:'movie',name:'Example Hero',releaseInfo:'2018',poster:'https://image.tmdb.org/t/p/w500/first.jpg'},{id:'tt1000002',type:'movie',name:'Example Hero: The Return',releaseInfo:'2021',poster:'https://image.tmdb.org/t/p/w500/second.jpg'},{id:'tt1000003',type:'movie',name:'Example Hero: The Finale',releaseInfo:'2024',poster:'https://image.tmdb.org/t/p/w500/third.jpg'}],calls=[];
 const fetcher=async(raw,opts)=>{
  assert.equal(opts.credentials,'omit');assert.equal(opts.headers,undefined);const u=new URL(raw);calls.push(decodeURIComponent(u.pathname));
  if(u.pathname.includes('/catalog/'))return movieJSON({metas:decodeURIComponent(u.pathname).endsWith('search=Example Hero.json')?[...movies,{id:'tt1000004',type:'series',name:'Example Hero series',releaseInfo:'2021'}]:[]});
  if(u.pathname.includes('/meta/'))return movieJSON({meta:{...movies[1],description:'Correct sequel synopsis',runtime:'100 min'}});
  return movieJSON({});
 };
 const options=await searchMovieCandidates('Example Hero 2 (2021)',{fetcher});
 assert.equal(options.length,1);assert.equal(options[0].id,'tt1000002');assert.equal(options[0].poster,movies[1].poster);
 assert(calls.includes('/catalog/movie/top/search=Example Hero 2.json'));assert(calls.includes('/catalog/movie/top/search=Example Hero.json'));
 assert.equal(await fetchMovieMetadata('Example Hero 2 (2021).mp4',{fetcher}),null,'automatic matches are still strict');
 const chosen=await selectMovieCandidate(options[0],{fetcher});assert.equal(chosen.title,movies[1].name);assert.equal(chosen.summary,'Correct sequel synopsis');assert.equal(chosen.runtime,100);
 const explicit=await searchMovieCandidates('https://www.imdb.com/title/tt1000002/',{fetcher});assert.equal(explicit.length,1);assert.equal(explicit[0].id,'tt1000002');
 const before=calls.length;assert.deepEqual(await searchMovieCandidates('https://drive.google.com/file/d/PRIVATE_ID_1234',{fetcher}),[]);assert.equal(calls.length,before);
 const withoutDetails=await selectMovieCandidate(options[0],{fetcher:async()=>movieJSON({})});assert.equal(withoutDetails.title,movies[1].name);assert.equal(withoutDetails.poster,movies[1].poster);
 const ctrl=new AbortController();ctrl.abort();assert.equal(await selectMovieCandidate(options[0],{fetcher,signal:ctrl.signal}),null);
});


import {tmdbMovieId} from './movie-metadata.js';
test('manual search checks independent sources even when Cinemeta finds a homonym from the wrong year',async()=>{
 const old={id:'tt1000011',type:'movie',name:'Night Spy',releaseInfo:'1977',poster:'https://image.tmdb.org/t/p/w500/old.jpg'};
 const imdb='tt1000012',poster='https://upload.wikimedia.org/wikipedia/en/1/12/new-poster.jpg',claim=v=>[{mainsnak:{datavalue:{value:v}}}],entity={id:'Q412',claims:{P345:claim(imdb),P4947:claim('123456'),P31:claim({id:'Q11424'}),P577:claim({time:'+2021-07-01T00:00:00Z'})},labels:{en:{value:'Night Spy'},es:{value:'Espía nocturna'}},descriptions:{en:{value:'2021 film'}}};
 const calls=[];
 const fetcher=async(raw,opts)=>{
  assert.equal(opts.credentials,'omit');assert.equal(opts.headers,undefined);const u=new URL(raw);calls.push(u);
  if(u.pathname.includes('/catalog/'))return movieJSON({metas:[old]});
  if(u.hostname==='www.wikidata.org'&&u.searchParams.get('action')==='wbgetentities')return movieJSON({entities:{Q412:entity}});
  if(u.hostname==='www.wikidata.org'&&u.searchParams.get('action')==='wbsearchentities')return movieJSON({search:[{id:'Q412'}]});
  if(u.hostname==='en.wikipedia.org'&&u.searchParams.get('list')==='search')return movieJSON({query:{search:[{pageid:412}]}});
  if(u.hostname==='en.wikipedia.org'&&u.searchParams.has('exintro'))return movieJSON({query:{pages:{412:{pageid:412,title:'Night Spy (2021 film)',pageprops:{wikibase_item:'Q412'},extract:'Example synopsis.',thumbnail:{source:poster}}}}});
  if(u.pathname.includes('/meta/'))return movieJSON({meta:{id:imdb,type:'movie',name:'Night Spy',releaseInfo:'2022',runtime:'120 min',description:'New synopsis.'}});
  return movieJSON({});
 };
 for(const query of ['The Night Spy (2021)','La Espía nocturna 2021']){
  const results=await searchMovieCandidates(query,{fetcher});
  assert.equal(results.length,1);assert.equal(results[0].id,imdb);assert.equal(results[0].year,2021);assert.equal(results[0].poster,poster);assert(results[0].sources.includes('Wikidata'));
  const selected=await selectMovieCandidate(results[0],{fetcher});
  assert.equal(selected.year,2021,'a later release year from detail provider must not overwrite the chosen year');assert.equal(selected.runtime,120);assert.equal(selected.poster,poster);assert.equal(selected.tmdbId,'123456');
 }
 assert(calls.some(u=>u.hostname==='es.wikipedia.org'));assert(calls.some(u=>u.hostname==='en.wikipedia.org'));assert(calls.some(u=>u.searchParams.get('language')==='es'));
 assert.deepEqual(await searchMovieCandidates('Night Spy (1999)',{fetcher}),[]);
});
test('TMDB link and IMDb ID resolve by Wikidata exact external identifiers, even when Cinemeta is unavailable',async()=>{
 const id='tt2233445',tmdb='543210',poster='https://upload.wikimedia.org/wikipedia/en/a/a1/sample-poster.jpg',claim=v=>[{mainsnak:{datavalue:{value:v}}}];
 const entity={id:'Q77',claims:{P345:claim(id),P4947:claim(tmdb),P31:claim({id:'Q11424'}),P577:claim({time:'+2021-06-01T00:00:00Z'})},labels:{es:{value:'Película de ejemplo'},en:{value:'Example Movie'}},sitelinks:{enwiki:{title:'Example Movie (2021 film)'}}};
 const calls=[];
 const fetcher=async(raw,opts)=>{const u=new URL(raw);calls.push(u);assert.equal(opts.credentials,'omit');assert.equal(opts.headers,undefined);
  if(u.hostname==='www.wikidata.org'&&u.searchParams.get('list')==='search')return movieJSON({query:{search:[{title:'Q77'}]}});
  if(u.hostname==='www.wikidata.org'&&u.searchParams.get('action')==='wbgetentities')return movieJSON({entities:{Q77:entity}});
  if(u.hostname==='en.wikipedia.org'&&u.searchParams.has('titles'))return movieJSON({query:{pages:{77:{pageid:77,title:'Example Movie (2021 film)',pageprops:{wikibase_item:'Q77'},extract:'Example movie introduction.',thumbnail:{source:poster}}}}});
  return movieJSON({});
 };
 for(const input of ['https://www.themoviedb.org/movie/543210-example-movie?language=es-MX','tmdb:543210',id]){
  const found=await searchMovieCandidates(input,{fetcher});assert.equal(found.length,1);assert.equal(found[0].id,id);assert.equal(found[0].tmdbId,tmdb);assert.equal(found[0].year,2021);assert.equal(found[0].poster,poster);assert.equal(found[0].summary,'Example movie introduction.');
 }
 assert(calls.some(u=>u.searchParams.get('srsearch')==='haswbstatement:P4947=543210'));assert(calls.some(u=>u.searchParams.get('srsearch')==='haswbstatement:P345='+id));
 const before=calls.length;assert.deepEqual(await searchMovieCandidates('https://evil.test/movie/543210',{fetcher}),[]);assert.equal(calls.length,before);
 assert.equal(tmdbMovieId('https://www.themoviedb.org/tv/543210'),'');assert.equal(tmdbMovieId('https://www.themoviedb.org.evil.test/movie/543210'),'');
 assert.deepEqual(await searchMovieCandidates('tmdb:111111',{fetcher}),[],'must verify the actual external ID in the entity, not simply trust a search hit');
});

import {localizeMovieMetadata,needsMovieSpanish} from './movie-metadata.js';
test('Spanish refresh changes only text by verified IMDb ID and keeps manual artwork, year and original title',async()=>{
 const id='tt1234567',m={id,title:'Example Movie',originalTitle:'Example Movie',year:2021,poster:'https://image.tmdb.org/t/p/w500/selected.jpg',posterAlternates:['https://image.tmdb.org/t/p/w500/alt.jpg'],summary:'English synopsis',summaryLanguage:'en',manual:true,link:'https://www.imdb.com/title/'+id+'/'};
 const claim=v=>[{mainsnak:{datavalue:{value:v}}}],entity={id:'Q765',claims:{P345:claim(id),P31:claim({id:'Q11424'})},labels:{es:{value:'Película de ejemplo'},en:{value:'Example Movie'}},sitelinks:{eswiki:{title:'Película de ejemplo'}}};
 const calls=[],fetcher=async(raw,opts)=>{const u=new URL(raw);calls.push(u);assert.equal(opts.credentials,'omit');
  if(u.hostname==='www.wikidata.org'&&u.searchParams.get('list')==='search'){assert.equal(u.searchParams.get('srsearch'),'haswbstatement:P345='+id);return movieJSON({query:{search:[{title:'Q765'}]}});}
  if(u.hostname==='www.wikidata.org')return movieJSON({entities:{Q765:entity}});
  if(u.hostname==='es.wikipedia.org')return movieJSON({query:{pages:{765:{pageid:765,title:'Película de ejemplo',pageprops:{wikibase_item:'Q765'},extract:'Sinopsis en español.',thumbnail:{source:'https://image.tmdb.org/t/p/w500/unselected.jpg'}}}}});
  assert.fail('unexpected provider');
 };
 const updated=await localizeMovieMetadata(m,{fetcher});assert.equal(updated.title,'Película de ejemplo');assert.equal(updated.summary,'Sinopsis en español.');assert.equal(updated.titleLanguage,'es');assert.equal(updated.summaryLanguage,'es');assert.equal(updated.wiki,'https://es.wikipedia.org/?curid=765');assert.deepEqual([updated.id,updated.originalTitle,updated.year,updated.poster,updated.posterAlternates,updated.manual],[m.id,m.originalTitle,m.year,m.poster,m.posterAlternates,true]);assert(!needsMovieSpanish(updated));
 const n=calls.length;assert.equal(await localizeMovieMetadata(updated,{fetcher}),updated);assert.equal(calls.length,n);
 const missing=await localizeMovieMetadata(m,{fetcher:async()=>movieJSON({})});assert.equal(missing.title,m.title);assert.equal(missing.summary,m.summary);assert(!needsMovieSpanish(missing));assert(needsMovieSpanish(missing,missing.spanishCheckedAt+86400000));
 const wrong=await localizeMovieMetadata(m,{fetcher:async raw=>new URL(raw).searchParams.get('list')==='search'?movieJSON({query:{search:[{title:'Q765'}]}}):movieJSON({entities:{Q765:{...entity,claims:{...entity.claims,P345:claim('tt5555555')}}}})});assert.equal(wrong.title,m.title);assert.equal(wrong.summary,m.summary);
 const privateRecord={...m,private:true};assert.equal(await localizeMovieMetadata(privateRecord,{fetcher}),privateRecord);
});
test('Spanish candidate text is not overwritten by a later English result for the same IMDb identity',async()=>{
 const id='tt2345678',entity={id:'Q876',claims:{P345:[{mainsnak:{datavalue:{value:id}}}],P31:[{mainsnak:{datavalue:{value:{id:'Q11424'}}}}],P577:[{mainsnak:{datavalue:{value:{time:'+2021-01-01T00:00:00Z'}}}}]},labels:{es:{value:'Título de ejemplo'},en:{value:'Example Movie'}}};
 const fetcher=async raw=>{const u=new URL(raw);if(u.pathname.includes('/catalog/'))return movieJSON({metas:[{id,name:'Example Movie',type:'movie',releaseInfo:'2021'}]});
  if(u.pathname.includes('/meta/'))return movieJSON({meta:{id,name:'Example Movie',type:'movie',releaseInfo:'2021',description:'English text'}});
  if(u.hostname==='www.wikidata.org'){if(u.searchParams.get('action')==='wbgetentities')return movieJSON({entities:{Q876:entity}});return movieJSON({});}
  const spanish=u.hostname==='es.wikipedia.org';
  if(u.searchParams.get('list')==='search')return movieJSON({query:{search:[{pageid:876}]}});
  return movieJSON({query:{pages:{876:{pageid:876,title:spanish?'Título de ejemplo':'Example Movie',pageprops:{wikibase_item:'Q876'},extract:spanish?'Descripción española.':'English text.'}}}});
 };
 const found=await searchMovieCandidates('Example Movie (2021)',{fetcher});assert.equal(found.length,1);assert.equal(found[0].title,'Título de ejemplo');assert.equal(found[0].summary,'Descripción española.');
 const selected=await selectMovieCandidate(found[0],{fetcher});assert.equal(selected.title,'Título de ejemplo');assert.equal(selected.originalTitle,'Example Movie');assert.equal(selected.summaryLanguage,'es');
});

test('movie-indexed anime OVA resolves exact TMDB or IMDb and start year; excludes retired ID and ordinary series',async()=>{
 const imdb='tt1286785',tmdb='652754',retired='65973',title='Dragon Ball Z Side Story: Plan to Eradicate the Saiyans';
 const claim=(value,rank='normal')=>({rank,mainsnak:{datavalue:{value}}});
 // Reproduce the public entity's classification, two TMDB claims, and P580-only year.
 const ova={id:'Q105094936',labels:{en:{value:title}},descriptions:{en:{value:'Japanese OVA series'}},claims:{P31:[claim({id:'Q113687694'})],P345:[claim(imdb)],P4947:[claim(retired,'deprecated'),claim(tmdb)],P580:[claim({time:'+1993-07-23T00:00:00Z'})]}};
 const provider=entity=>async raw=>{const u=new URL(raw);if(u.hostname!=='www.wikidata.org')return movieJSON({});
  if(u.searchParams.get('list')==='search')return movieJSON({query:{search:[{title:entity.id}]}});
  if(u.searchParams.get('action')==='wbsearchentities')return movieJSON({search:[{id:entity.id}]});
  return movieJSON({entities:{[entity.id]:entity}});
 };
 for(const input of ['https://www.themoviedb.org/movie/652754-z','tmdb:652754',imdb,title+' (1993)']){
  const found=await searchMovieCandidates(input,{fetcher:provider(ova)});assert.equal(found.length,1,input);assert.equal(found[0].id,imdb);assert.equal(found[0].tmdbId,tmdb);assert.equal(found[0].year,1993);assert.equal(found[0].title,title);
  const selected=await selectMovieCandidate(found[0],{fetcher:provider(ova)});assert.equal(selected.id,imdb);assert.equal(selected.tmdbId,tmdb);
 }
 assert.deepEqual(await searchMovieCandidates('tmdb:'+retired,{fetcher:provider(ova)}),[]);
 assert.deepEqual(await searchMovieCandidates(title+' (2010)',{fetcher:provider(ova)}),[]);
 const series={...ova,descriptions:{en:{value:'Japanese television series'}},claims:{...ova.claims,P31:[claim({id:'Q5398426'})]}};
 assert.deepEqual(await searchMovieCandidates('tmdb:'+tmdb,{fetcher:provider(series)}),[]);
 const noMovieID={...ova,claims:{...ova.claims,P4947:[claim(retired,'deprecated')]}};
 assert.deepEqual(await searchMovieCandidates(imdb,{fetcher:provider(noMovieID)}),[]);
});

import {createTmdbClient,validTmdbToken,isTmdbMovie} from './tmdb.js';
const tmdbTestToken='syntheticHeader.syntheticPayloadForTestOnly.syntheticSignature';
test('official TMDB lookup resolves exact movie URL without IMDb and returns Spanish and safe official artwork',async()=>{
 const calls=[];
 const client=createTmdbClient(tmdbTestToken,{fetcher:async(raw,opts)=>{
  const u=new URL(raw);calls.push(u.pathname);assert.equal(u.origin,'https://api.themoviedb.org');assert.equal(opts.headers.Authorization,'Bearer '+tmdbTestToken);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.referrerPolicy,'no-referrer');assert(!raw.includes(tmdbTestToken));
  if(u.pathname==='/3/configuration')return movieJSON({images:{secure_base_url:'https://image.tmdb.org/t/p/'}});
  assert.equal(u.pathname,'/3/movie/652754');assert.equal(u.searchParams.get('language'),'es-MX');
  return movieJSON({id:652754,title:'Example OVA',original_title:'Example OVA',release_date:'1993-07-23',poster_path:'/english.jpg',backdrop_path:'/backdrop.jpg',translations:{translations:[{iso_639_1:'es',iso_3166_1:'MX',data:{title:'Especial de prueba'}},{iso_639_1:'es',iso_3166_1:'ES',data:{overview:'Sinopsis en español'}}]},images:{posters:[{iso_639_1:'es',file_path:'/posterEs.jpg'},{iso_639_1:'en',file_path:'https://untrusted.example/x.jpg'}]},genres:[{name:'Animación'}],runtime:48});
 }});
 assert.equal(await client.check(),true);const [m]=await client.searchMovies('https://www.themoviedb.org/movie/652754-z');assert(isTmdbMovie(m));assert(m.details);assert.equal(m.title,'Especial de prueba');assert.equal(m.summary,'Sinopsis en español');assert.equal(m.summaryLanguage,'es');assert.equal(m.year,1993);assert.equal(m.poster,'https://image.tmdb.org/t/p/w500/posterEs.jpg');assert.equal(m.imdbId,'');assert.deepEqual(m.posterAlternates,['https://image.tmdb.org/t/p/w500/english.jpg']);assert.deepEqual(calls,['/3/configuration','/3/movie/652754']);
 assert.deepEqual(await client.searchMovies('https://drive.google.com/file/d/PRIVATE_FILE'),[]);assert.equal(calls.length,2);
});
test('TMDB search enforces year and exact automatic match; TV supports direct link',async()=>{
 const m=(id,title,release_date)=>({id,title,original_title:title,release_date});
 const client=createTmdbClient(tmdbTestToken,{fetcher:async raw=>{const u=new URL(raw);if(u.pathname==='/3/search/movie')return movieJSON({results:[m(1,'Black Widow','1977-01-01'),m(2,'Black Widow','2021-07-01'),m(3,'Black Widow Returns','2021-01-01')]});if(u.pathname==='/3/tv/123')return movieJSON({id:123,name:'Serie de prueba',original_name:'Example Show',first_air_date:'2020-01-01',poster_path:'/show.jpg',original_language:'es'});throw Error('Unexpected route');}});
 const auto=await client.searchMovies('Black Widow (2021)');assert.deepEqual(auto.map(x=>x.tmdbId),['2']);
 const manual=await client.searchMovies('Black Widow (2021)',{manual:true});assert.deepEqual(manual.map(x=>x.tmdbId),['2','3']);
 const tv=await client.series('https://www.themoviedb.org/tv/123-show');assert.equal(tv.title,'Serie de prueba');assert.equal(tv.source,'tmdb');assert.equal(tv.poster,'https://image.tmdb.org/t/p/w500/show.jpg');
});
test('TMDB refuses malformed tokens and handles authentication and rate limits safely',async()=>{
 assert.equal(validTmdbToken('short-api-key'),'');assert.throws(()=>createTmdbClient('short-api-key'));
 const unauthorized=createTmdbClient(tmdbTestToken,{fetcher:async()=>new Response(null,{status:401})});
 await assert.rejects(unauthorized.check(),/TMDB rechazó/);
 let calls=0;const limited=createTmdbClient(tmdbTestToken,{fetcher:async()=>{calls++;return new Response(null,{status:429})}});
 await assert.rejects(limited.check(),/limitó/);await assert.rejects(limited.check(),/limitando/);assert.equal(calls,1);
});

import {cinemaExtras} from './tmdb.js';
import {createBookClient,validBooksKey,isbnOf,bookReviewDue,mergeAutomaticBook} from './book-metadata.js';
test('cinema extras use safe official logos, Spanish trailers, portraits and match exact season and episodes',async()=>{
 const data={id:123,vote_average:8.2,poster_path:'/poster.jpg',backdrop_path:'/backdrop.jpg',images:{posters:[{file_path:'/alternative.jpg',iso_639_1:'es'}],logos:[{file_path:'/english.png',iso_639_1:'en'},{file_path:'/spanish.svg',iso_639_1:'es'},{file_path:'https://evil.test/logo.svg',iso_639_1:'es'}]},videos:{results:[{site:'YouTube',key:'abcdefghijk',official:true,type:'Trailer',iso_639_1:'en'},{site:'YouTube',key:'ABCDEFGHIJK',official:true,type:'Trailer',iso_639_1:'es'},{site:'Other',key:'12345678901',official:true,type:'Trailer',iso_639_1:'es'}]},credits:{cast:[{name:'Actor',character:'Personaje',profile_path:'/cast.jpg'}]},recommendations:{results:[{id:321,title:'Otra película',poster_path:'/other.jpg',release_date:'2021-01-01'},{id:999,title:'No adulto',adult:true}]},belongs_to_collection:{id:22,name:'Saga'}};
 const extra=cinemaExtras(data,'movie');assert.equal(extra.logo,'https://image.tmdb.org/t/p/original/spanish.svg');assert.equal(extra.trailer.key,'ABCDEFGHIJK');assert.equal(extra.cast[0].photo,'https://image.tmdb.org/t/p/w185/cast.jpg');assert.equal(extra.related.length,1);assert.equal(extra.collectionName,'Saga');assert.equal(extra.rating,8.2);
 const urls=[];const client=createTmdbClient(tmdbTestToken,{fetcher:async raw=>{const u=new URL(raw);urls.push(u.pathname);return movieJSON(u.pathname.includes('/season/')?{season_number:2,episodes:[{season_number:2,episode_number:3,name:'Capítulo de prueba',overview:'Resumen',still_path:'/still.jpg',runtime:24},{season_number:1,episode_number:4,name:'Otra temporada'}]}:data)}});
 assert.equal((await client.extras('movie',123)).id,'123');const season=await client.season(123,2);assert.deepEqual(season.episodes.map(x=>x.number),[3]);assert.equal(season.episodes[0].still,'https://image.tmdb.org/t/p/w500/still.jpg');assert.equal(await client.season(123,1),null);assert.deepEqual(urls,['/3/movie/123','/3/tv/123/season/2','/3/tv/123/season/1']);
});
test('book bibliography searches by correct ISBN, restricts key to Google Books and returns edition data',async()=>{
 const key='AIza'+ 'a'.repeat(35),isbn='9780140328721';assert.equal(validBooksKey(key),key);assert.equal(isbnOf(isbn),isbn);assert.equal(isbnOf('9780140328720'),'');
 const seen=[];const client=createBookClient(key,{fetcher:async(raw,opts)=>{const u=new URL(raw);seen.push(u.hostname);if(u.hostname==='www.googleapis.com'){assert.equal(u.searchParams.get('key'),key);assert.equal(u.searchParams.get('q'),'isbn:'+isbn);assert.equal(opts.referrerPolicy,'strict-origin-when-cross-origin');return movieJSON({items:[{id:'BOOK_TEST',volumeInfo:{title:'Example book',authors:['Author'],description:'A book',industryIdentifiers:[{identifier:isbn}],imageLinks:{thumbnail:'http://books.google.com/books/content?id=BOOK_TEST'},publishedDate:'1999',publisher:'Example Press',language:'es',pageCount:100}}]});}
 assert.equal(u.hostname,'openlibrary.org');assert(!raw.includes(key));return movieJSON({docs:[]});}});
 const found=await client.search(isbn);assert.equal(found.length,1);assert.equal(found[0].publisher,'Example Press');assert.equal(found[0].pages,100);assert.equal(found[0].isbn[0],isbn);assert.equal(found[0].cover,'https://books.google.com/books/content?id=BOOK_TEST');assert(!JSON.stringify(found).includes(key));assert.deepEqual(seen.sort(),['openlibrary.org','www.googleapis.com']);assert.deepEqual(await client.search('https://drive.google.com/file/d/private'),[]);
});

test('bibliography reviews do not repeat finished or unmatched books; preserve existing cover and fields',()=>{
 const now=2000000000;
 assert.equal(bookReviewDue(undefined,true,now),true);
 assert.equal(bookReviewDue({manual:true},true,now),false);
 const checked={reviewVersion:2,reviewWithKey:true,reviewRetryAt:0};
 assert.equal(bookReviewDue(checked,true,now),false);
 assert.equal(bookReviewDue({...checked,reviewWithKey:false},true,now),true);
 assert.equal(bookReviewDue({...checked,reviewRetryAt:now+1},true,now),false);
 assert.equal(bookReviewDue({...checked,reviewRetryAt:now-1},true,now),true);
 const initial={cover:'https://books.google.com/books/content?id=old',description:'Mi descripción',author:'Autor existente'};
 const merged=mergeAutomaticBook(initial,{cover:'https://books.google.com/books/content?id=new',coverBlob:new Blob(),description:'Nueva descripción',author:'Autor nuevo',publisher:'Editorial',genres:['Historia']});
 assert.equal(merged.cover,initial.cover);assert.equal(merged.coverBlob,undefined);assert.equal(merged.description,initial.description);assert.equal(merged.author,initial.author);assert.equal(merged.publisher,'Editorial');assert.deepEqual(merged.genres,['Historia']);
});
