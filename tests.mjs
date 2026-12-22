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
