import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createVideoPlayer,driveRangeSource,CHUNK_SIZE,videoReadAheadBytes,videoPauseAheadBytes,videoRecoveryAheadBytes} from './video-player.js';
import {nativeBufferTarget,nativePauseBufferTarget,nativeRefillTarget} from './native-player.js';
import {createRecoveringPlayer,PlaybackNetworkError} from './video-recovery.js';
const id='VIDEO_RECOVERY_TEST_12345',token=()=> 'synthetic';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,limit=1000){const end=Date.now()+limit;while(!fn()){if(Date.now()>end)throw Error('Timed out');await pause(2);}}
test('header timeout cancels hung request and retries same authorized range',async()=>{
 const calls=[],source=driveRangeSource({id,size:8,getToken:token,headerTimeoutMs:10,idleTimeoutMs:10,retryWait:async()=>{},fetcher:async(_url,opts)=>{
  calls.push(opts);if(calls.length===1)return new Promise(()=>{});return new Response(Uint8Array.of(1,2,3,4,5,6,7,8),{status:206,headers:{'content-range':'bytes 0-7/8'}});
 }});
 try{assert.deepEqual([...new Uint8Array(await new Response(source.read(0,8)).arrayBuffer())],[1,2,3,4,5,6,7,8]);assert.equal(calls.length,2);assert.equal(calls[0].headers.Range,calls[1].headers.Range);assert(calls[0].signal.aborted);}
 finally{source.dispose();}
});
test('body inactivity and incomplete fragments retry without duplicate or partial bytes',async()=>{
 let calls=0;const ranges=[],progress=[];
 const source=driveRangeSource({id,size:8,getToken:token,headerTimeoutMs:20,idleTimeoutMs:10,retryWait:async()=>{},onNetworkProgress:p=>progress.push(p.bytes),fetcher:async(_url,opts)=>{
  calls++;ranges.push(opts.headers.Range);
  if(calls===1)return new Response(new ReadableStream({start(c){c.enqueue(Uint8Array.of(9,9));}}),{status:206});
  if(calls===2)return new Response(Uint8Array.of(3,3),{status:206});
  return new Response(Uint8Array.of(1,2,3,4,5,6,7,8),{status:206});
 }});
 try{assert.deepEqual([...new Uint8Array(await new Response(source.read(0,8)).arrayBuffer())],[1,2,3,4,5,6,7,8]);assert.deepEqual(ranges,['bytes=0-7','bytes=0-7','bytes=0-7']);assert.equal(progress.at(-1),8);}
 finally{source.dispose();}
});
test('permanent access denial and cancellation do not retry',async()=>{
 let calls=0,unauthorized=0;
 const source=driveRangeSource({id,size:8,getToken:token,retryWait:async()=>{},onUnauthorized:()=>unauthorized++,fetcher:async()=>{calls++;return new Response('{}',{status:401});}});
 try{await assert.rejects(new Response(source.read(0,8)).arrayBuffer(),/permiso/);assert.equal(calls,1);assert.equal(unauthorized,1);}finally{source.dispose();}
 const ctrl=new AbortController();calls=0;
 const hanging=driveRangeSource({id,size:8,getToken:token,signal:ctrl.signal,headerTimeoutMs:10000,fetcher:async()=>{calls++;return new Promise(()=>{});}});
 const pending=new Response(hanging.read(0,8)).arrayBuffer();await until(()=>calls===1);ctrl.abort();await assert.rejects(pending);assert.equal(calls,1);hanging.dispose();
});
test('transport uses smaller byte ranges on slow transfers and grows again when healthy',async()=>{
 let clock=0;const ranges=[],size=CHUNK_SIZE*2+25;
 const source=driveRangeSource({id,size,getToken:token,now:()=>clock,fetcher:async(_url,o)=>{
  const [a,b]=o.headers.Range.slice(6).split('-').map(Number);ranges.push([a,b]);clock+=ranges.length===1?5000:100;
  return new Response(new Uint8Array(b-a+1),{status:206,headers:{'content-range':'bytes '+a+'-'+b+'/'+size}});
 }});
 try{assert.equal((await new Response(source.read(0,size)).arrayBuffer()).byteLength,size);assert.equal(ranges[0][1]+1,CHUNK_SIZE);assert.equal(ranges[1][1]-ranges[1][0]+1,CHUNK_SIZE/2);assert.equal(ranges[2][0],ranges[1][1]+1);assert(ranges.every((r,i)=>i===0||r[0]===ranges[i-1][1]+1));}finally{source.dispose();}
});
test('compatible playback preloads a bounded contiguous byte reserve and consumes it without another Drive request',async()=>{
 const C=CHUNK_SIZE,size=C*30,target=C*3,calls=[];
 const source=driveRangeSource({id,size,getToken:token,fetcher:async(_url,o)=>{
  const [a,b]=o.headers.Range.slice(6).split('-').map(Number);calls.push([a,b]);assert.equal(o.headers.Authorization,'Bearer synthetic');
  return new Response(new Uint8Array(b-a+1).fill(Math.floor(a/C)%251),{status:206,headers:{'content-range':'bytes '+a+'-'+b+'/'+size}});
 }});
 try{
  source.enableReadAhead(target);
  const start=new Uint8Array(await new Response(source.read(0,C*2)).arrayBuffer());assert.equal(start.length,C*2);assert.equal(start[0],0);assert.equal(start[C],1);
  await until(()=>source.readAheadBytes===target);
  assert.equal(calls.length,5);assert.equal(calls.at(-1)[1],C*5-1);
  const oldCalls=calls.filter(([a])=>a===C*2).length;
  const next=new Uint8Array(await new Response(source.read(C*2,C*2+C/2)).arrayBuffer());
  assert.equal(next.length,C/2);assert(next.every(x=>x===2));assert.equal(calls.filter(([a])=>a===C*2).length,oldCalls);
  await until(()=>source.readAheadBytes===target);assert(calls.every(([a,b])=>a>=0&&b<size));
  source.stopReadAhead();assert.equal(source.readAheadBytes,0);const n=calls.length;await pause(10);assert.equal(calls.length,n);
 }finally{source.dispose();}
});
test('a manual pause extends the reserve without decoder reads; resume preserves and consumes it',async()=>{
 const C=CHUNK_SIZE,size=C*30,calls=[];
 const source=driveRangeSource({id,size,getToken:token,fetcher:async(_url,o)=>{
  const [a,b]=o.headers.Range.slice(6).split('-').map(Number);calls.push([a,b]);
  return new Response(new Uint8Array(b-a+1).fill(Math.floor(a/C)%251),{status:206,headers:{'content-range':'bytes '+a+'-'+b+'/'+size}});
 }});
 try{
  source.enableReadAhead(C*2);await new Response(source.read(0,C*2)).arrayBuffer();
  await until(()=>source.readAheadBytes===C*2);
  source.holdReadAhead(C*6);await until(()=>source.readAheadBytes===C*6,3000);
  assert.equal(source.readAheadState.holding,true);assert.equal(source.readAheadState.target,C*6);
  const count=calls.length;await pause(15);assert.equal(calls.length,count);
  source.enableReadAhead(C*2);assert.equal(source.readAheadBytes,C*6);
  await new Response(source.read(C,C*1.5)).arrayBuffer();assert.equal(source.readAheadBytes,C*6);
  const before=calls.filter(x=>x[0]===C*2).length;
  const next=new Uint8Array(await new Response(source.read(C*2,C*3)).arrayBuffer());
  assert(next.every(x=>x===2));assert.equal(calls.filter(x=>x[0]===C*2).length,before);assert(source.readAheadBytes>=C*5);
  source.stopReadAhead();assert.equal(source.readAheadBytes,0);const n=calls.length;await pause(15);assert.equal(calls.length,n);
 }finally{source.dispose();}
});
test('player pause fills the compressed reserve while its position stays fixed and resumes without resetting it',async()=>{
 const C=CHUNK_SIZE,size=C*30,previousFetch=globalThis.fetch,previousRAF=globalThis.requestAnimationFrame,previousCancel=globalThis.cancelAnimationFrame;
 let source,player,plays=0,last;const errors=[],calls=[];
 globalThis.requestAnimationFrame=()=>1;globalThis.cancelAnimationFrame=()=>{};
 globalThis.fetch=async(_url,o)=>{
  const [a,b]=o.headers.Range.slice(6).split('-').map(Number);calls.push(a);await pause(3);
  return new Response(new Uint8Array(b-a+1),{status:206,headers:{'content-range':'bytes '+a+'-'+b+'/'+size}});
 };
 const track={async getCodec(){return 'test'},async canDecode(){return true},async getDisplayWidth(){return 640},async getDisplayHeight(){return 360}};
 const decoderModule={ALL_FORMATS:[],CustomSource:class{constructor(s){source=s;}},Input:class{async getPrimaryVideoTrack(){return track;}async getAudioTracks(){return [];}async getFirstTimestamp(){return 0;}async getDurationFromMetadata(){return 240;}dispose(){}},
  VideoSampleSink:class{async *samples(timestamp){const run=plays++;await new Response(source.read(run?2*C:0,run?3*C:2*C)).arrayBuffer();for(let i=0;i<60;i++)yield {timestamp:timestamp+i*.04,duration:.04,drawWithFit(){},close(){}};}}};
 try{
  player=await createVideoPlayer({item:{id,size},decoderModule,canvas:{width:640,height:360,getContext:()=>({})},getToken:token,onUpdate:d=>last=d,onStatus(){},onError:e=>errors.push(e),onTracks(){}});
  await player.play();await until(()=>last.playing);
  player.pause();const position=player.position;assert.equal(last.playing,false);assert(last.buffer.paused);
  await until(()=>last.buffer.loaded>=last.buffer.target&&last.buffer.target>0,5000);
  assert.equal(player.position,position);const reserve=last.buffer.loaded;
  assert(reserve>videoReadAheadBytes(size,240));
  const before=calls.filter(a=>a===2*C).length;
  await player.play();await until(()=>last.playing);
  assert.equal(calls.filter(a=>a===2*C).length,before);assert(last.buffer.loaded>=reserve-C);
  player.pause({preload:false});assert.equal(source.readAheadBytes,0);assert.equal(errors.length,0);
 }finally{player?.dispose();globalThis.fetch=previousFetch;globalThis.requestAnimationFrame=previousRAF;globalThis.cancelAnimationFrame=previousCancel;}
});
test('pause can begin after one read and reports the remaining bytes at EOF',async()=>{
 const C=CHUNK_SIZE,size=C*2+123,calls=[];
 const source=driveRangeSource({id,size,getToken:token,fetcher:async(_url,o)=>{
  const [a,b]=o.headers.Range.slice(6).split('-').map(Number);calls.push([a,b]);
  return new Response(new Uint8Array(b-a+1),{status:206,headers:{'content-range':'bytes '+a+'-'+b+'/'+size}});
 }});
 try{
  source.enableReadAhead(C*2);await new Response(source.read(0,C)).arrayBuffer();
  assert.equal(source.readAheadBytes,0);
  source.holdReadAhead(C*6);
  await until(()=>source.readAheadBytes===size-C);assert.equal(source.readAheadState.target,size-C);assert.equal(calls.at(-1)[1],size-1);
 }finally{source.dispose();}
});
test('read-ahead stops explicitly and on discontinuous seeks, and a failed speculative request is retried only on demand',async()=>{
 const C=CHUNK_SIZE,size=C*20,calls=[];let held=true,fail=true;
 const source=driveRangeSource({id,size,getToken:token,retryWait:async()=>{},fetcher:async(_url,o)=>{
  const [a,b]=o.headers.Range.slice(6).split('-').map(Number);calls.push({a,b,signal:o.signal});
  if(a===C*2&&held)return new Promise(()=>{});
  if(a===C*12&&fail){fail=false;return new Response('{}',{status:503});}
  return new Response(new Uint8Array(b-a+1).fill(Math.floor(a/C)),{status:206,headers:{'content-range':'bytes '+a+'-'+b+'/'+size}});
 }});
 try{
  source.enableReadAhead(C*2);await new Response(source.read(0,C*2)).arrayBuffer();await until(()=>calls.some(x=>x.a===C*2));
  const stale=calls.find(x=>x.a===C*2);
  // This seek must cancel the speculative request, even when fetch ignores abort.
  held=false;const sought=new Uint8Array(await new Response(source.read(C*10,C*12)).arrayBuffer());assert.equal(sought[0],10);assert(stale.signal.aborted);
  await until(()=>calls.some(x=>x.a===C*12));await pause(15);
  assert.equal(calls.filter(x=>x.a===C*12).length,1,'no blind retry of speculative data');
  const actual=new Uint8Array(await new Response(source.read(C*12,C*13)).arrayBuffer());assert.equal(actual[0],12);assert.equal(calls.filter(x=>x.a===C*12).length,2);
  source.stopReadAhead();assert.equal(source.readAheadBytes,0);
 }finally{source.dispose();}
});
test('thumbnail budgets and adaptive native/compatible reserves stay bounded',async()=>{
 const C=CHUNK_SIZE;let calls=0;
 const source=driveRangeSource({id,size:C*10,getToken:token,maxBytes:C*2,maxRequests:2,fetcher:async(_url,o)=>{
  calls++;const [a,b]=o.headers.Range.slice(6).split('-').map(Number);return new Response(new Uint8Array(b-a+1),{status:206});
 }});
 try{source.enableReadAhead(C*4);await new Response(source.read(0,C*2)).arrayBuffer();await pause(10);assert.equal(calls,2);assert.equal(source.readAheadBytes,0);}finally{source.dispose();}
 assert.equal(videoReadAheadBytes(C*100,100),12*1024*1024);
 assert.equal(videoReadAheadBytes(1000,100),3*1024*1024);
 assert.equal(videoPauseAheadBytes(C*100,100),48*1024*1024);assert.equal(videoRecoveryAheadBytes(C*100,100,true),24*1024*1024);assert.equal(nativePauseBufferTarget(100000),60);assert.equal(nativePauseBufferTarget(99999999),8);
 assert.equal(nativeBufferTarget(100000),40);assert.equal(nativeBufferTarget(99999999),8);
 assert.equal(nativeRefillTarget(6,true,40),11);assert.equal(nativeRefillTarget(14,true,40),19);assert.equal(nativeRefillTarget(23,true,40),25);assert.equal(nativeRefillTarget(14,false,40),10);assert.equal(nativeRefillTarget(6,true,8),8);
});
function fakeFactory(){
 const runs=[];
 const create=async opts=>{
  const r={opts,position:opts.startAt,duration:200,playing:false,disposed:false,vol:0,audio:0,delay:0,
   play(){r.playing=true;opts.onUpdate({position:r.position,duration:r.duration,playing:true,loading:false});},
   pause(){r.playing=false;opts.onUpdate({position:r.position,duration:r.duration,playing:false,loading:false});opts.onStatus('En pausa');},
   seek(p){r.position=p;opts.onUpdate({position:p,duration:r.duration,playing:r.playing,loading:false});},
   selectQuality(v){r.quality=v;},selectAudio(v){r.audio=v;},setVolume(v){r.vol=v;},setAudioDelay(v){r.delay=v;},
   dispose(){r.disposed=true;r.playing=false;},progress(p){r.position=p;opts.onUpdate({position:p,duration:r.duration,playing:true,loading:false});},
   fail(err){r.playing=false;opts.onError(err.message,err);}
  };
  runs.push(r);opts.onTracks([{index:0,supported:true},{index:1,supported:true}],0);
  opts.onUpdate({position:r.position,duration:r.duration,playing:false,loading:false});return r;
 };
 return {runs,create};
}
const fast={delay:async()=>{},probeMs:10,watchMs:25,hardWatchMs:50,prepareMs:100,maxRetries:3};
test('recoverable failure reopens at last good position with settings preserved',async()=>{
 const {runs,create}=fakeFactory(),status=[],errors=[];
 const player=await createRecoveringPlayer({startAt:30,quality:'1080',onStatus:s=>status.push(s),onError:s=>errors.push(s),onUpdate(){}},create,fast);
 try{
  player.setVolume(.35);await player.selectAudio(1);await player.setAudioDelay(120);await player.play();runs[0].progress(52.4);
  runs[0].fail(new PlaybackNetworkError('red'));
  await until(()=>runs.length===2&&runs[1].playing);
  assert(runs[0].disposed);assert.equal(runs[1].opts.startAt,52.4);assert.equal(runs[1].opts.resumeExact,true);assert.equal(runs[1].opts.quality,'1080');assert.equal(runs[1].audio,1);assert.equal(runs[1].vol,.35);assert.equal(runs[1].opts.audioDelay,120);
  assert(status.some(s=>s.includes('Reconectando')));assert.equal(errors.length,0);
 }finally{player.dispose();}
});
test('watchdog recovers a loading engine with no progress even without an error event',async()=>{
 const {runs,create}=fakeFactory(),updates=[];
 const player=await createRecoveringPlayer({startAt:70,onUpdate:d=>updates.push(d),onStatus(){},onError(){}},create,fast);
 try{await player.play();runs[0].opts.onUpdate({position:70,duration:200,playing:false,loading:true});await until(()=>runs.length>=2&&runs[1].playing);assert.equal(runs[1].opts.startAt,70);assert(runs[0].disposed);assert(updates.some(d=>d.loading));}
 finally{player.dispose();}
});
test('pause/close during recovery cancels attempts; manual play can resume',async()=>{
 const {runs,create}=fakeFactory();let release;
 const player=await createRecoveringPlayer({startAt:12,onUpdate(){},onStatus(){},onError(){}},create,{...fast,watchMs:1000,hardWatchMs:2000,delay:(_ms,signal)=>new Promise((resolve,reject)=>{release=resolve;signal.addEventListener('abort',()=>reject(signal.reason),{once:true});})});
 try{
  await player.play();runs[0].progress(32);runs[0].fail(new PlaybackNetworkError());await until(()=>!!release);player.pause();release();await pause(5);assert.equal(runs.length,1);assert.equal(player.playing,false);assert.equal(player.position,32);
  release=null;await player.play();await until(()=>!!release);release();await until(()=>runs.length===2&&runs[1].playing);assert.equal(runs[1].opts.startAt,32);
  runs[1].fail(new PlaybackNetworkError());await pause(1);player.dispose();release?.();await pause(5);assert.equal(runs.length,2);
 }finally{player.dispose();}
});
test('recovery has bounded retries, stops for permission errors, allows manual retry',async()=>{
 const {runs,create}=fakeFactory(),errors=[];
 const player=await createRecoveringPlayer({onUpdate(){},onStatus(){},onError:s=>errors.push(s)},create,{...fast,maxRetries:2,watchMs:1000,hardWatchMs:2000});
 try{
  await player.play();runs[0].fail(new PlaybackNetworkError());await until(()=>runs.length===2&&runs[1].playing);
  runs[1].fail(new PlaybackNetworkError());await until(()=>runs.length===3&&runs[2].playing);
  runs[2].fail(new PlaybackNetworkError());await until(()=>errors.length===1);assert.equal(runs.length,3);assert.equal(player.playing,false);assert.match(errors[0],/reintentar/);
  await player.play();await until(()=>runs.length===4&&runs[3].playing);runs[3].fail(Error('Drive no permite leer este archivo.'));await until(()=>errors.length===2);assert.equal(runs.length,4);assert.equal(player.playing,false);
 }finally{player.dispose();}
});
test('initial preparation timeout retries and disposes a decoder arriving late',async()=>{
 const {runs,create}=fakeFactory();let lateResolve,lateDisposed=false,first=true;
 const player=await createRecoveringPlayer({startAt:4,onUpdate(){},onStatus(){},onError(){}},opts=>{
  if(first){first=false;return new Promise(resolve=>{lateResolve=resolve;});}return create(opts);
 },{...fast,prepareMs:15});
 try{assert.equal(runs.length,1);lateResolve({dispose(){lateDisposed=true;}});await until(()=>lateDisposed);await player.play();assert(runs[0].playing);}
 finally{player.dispose();}
});
test('offline recovery waits without requesting another media source until connection returns',async()=>{
 const {runs,create}=fakeFactory();let online=true;const status=[];
 const player=await createRecoveringPlayer({startAt:5,onUpdate(){},onStatus:s=>status.push(s),onError(){}},create,{...fast,watchMs:1000,hardWatchMs:2000,online:()=>online,delay:async()=>pause(2)});
 try{
  await player.play();runs[0].progress(15);online=false;runs[0].fail(new PlaybackNetworkError());
  await until(()=>status.some(s=>s.includes('Sin conexión')));await pause(12);assert.equal(runs.length,1);
  online=true;await until(()=>runs.length===2&&runs[1].playing);assert.equal(runs[1].opts.startAt,15);
 }finally{player.dispose();}
});
test('steady network activity gets extra time before the watchdog restarts a slow buffer',async()=>{
 const {runs,create}=fakeFactory();
 const player=await createRecoveringPlayer({onUpdate(){},onStatus(){},onError(){}},create,{...fast,watchMs:20,hardWatchMs:150,probeMs:5});
 try{
  await player.play();runs[0].opts.onUpdate({position:0,duration:200,playing:false,loading:true});
  for(let n=0;n<6;n++){await pause(6);runs[0].opts.onNetworkProgress({bytes:128});}
  assert.equal(runs.length,1);await until(()=>runs.length>=2&&runs[1].playing);
 }finally{player.dispose();}
});
