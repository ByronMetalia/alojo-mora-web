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
