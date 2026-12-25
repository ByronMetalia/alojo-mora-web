import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exportMaster,parseMaster,matchMaster,verifyArt,artPath,fingerprint,MAX_JSON_BYTES} from './master-catalog.js';
import {createMasterCacheReader} from './master-cache.js';
const folderId='TEST_SECTION_FOLDER_12345',t='2026-12-24T01:02:03.000Z';
const item={id:'TEST_BOOK_FILE_12345',format:'PDF',modifiedTime:t,size:99};
const book={title:'Libro ficticio',author:'Autor de prueba',cover:'https://covers.openlibrary.org/b/id/123-M.jpg?default=false'};
const png=new Blob([Uint8Array.of(137,80,78,71,13,10,26,10,1,2,3)],{type:'image/png'});
const options={section:'books',folderId,items:[item]};
const make=(m=book,art)=>exportMaster({...options,read:async()=>({metadata:m,art})});
const mutate=(r,fn)=>{const d=JSON.parse(r.json);fn(d);return JSON.stringify(d);};
test('only explicit metadata fields; no keys, account IDs, private settings, object URLs',async()=>{
 const r=await make({...book,token:'secret-token',preferences:{favorite:true},objectUrl:'blob:abc',reviewWithKey:true,reviewRetryAt:123,apiKey:'secret-api',email:'someone@example.com'},png);
 assert.deepEqual(r.manifest.entries[0].metadata,book);
 for(const secret of ['secret-token','secret-api','favorite','someone@example.com','blob:abc','reviewWithKey','reviewRetryAt'])assert(!r.json.includes(secret));
 assert.equal(r.assets.size,1);const a=r.manifest.entries[0].art;assert(await verifyArt(a,r.assets.get(artPath(a))));
});
test('stable serialization and deduplication enable incremental unchanged detection',async()=>{
 const other={...item,id:'TEST_BOOK_FILE_67890'};
 const first=await exportMaster({...options,items:[item,other],read:async()=>({metadata:book,art:png})});
 const second=await exportMaster({...options,items:[other,item],read:async()=>({metadata:{...book},art:png})});
 assert.equal(first.json,second.json);assert.equal(first.assets.size,1);
});
test('only exact authorized files are matched; deletion, addition, revised timestamp',async()=>{
 const r=await make();assert.equal(matchMaster(r.json,options).size,1);
 assert.equal(matchMaster(r.json,{...options,items:[]}).size,0);
 assert.equal(matchMaster(r.json,{...options,items:[{...item,id:'DIFFERENT_FILE_12345'}]}).size,0);
 assert.equal(matchMaster(r.json,{...options,items:[{...item,modifiedTime:'2026-12-25T01:02:03Z'}]}).size,0);
 assert.equal(matchMaster(r.json,{...options,items:[{...item,kind:'movies'}]}).size,0);
});
test('fallback size only when both revisions have no modifiedTime',async()=>{
 const f={...item,modifiedTime:''};const opts={...options,items:[f]};
 const r=await exportMaster({...opts,read:async()=>({metadata:book})});
 assert.equal(matchMaster(r.json,opts).size,1);
 assert.equal(matchMaster(r.json,options).size,0);
 assert.equal(matchMaster(r.json,{...opts,items:[{...f,size:100}]}).size,0);
 assert.equal(fingerprint({...f,size:0}),null);assert.equal(fingerprint({...item,modifiedTime:'bad'}),null);
});
test('reject wrong section, folder, schema, unrecognized fields, duplicates and oversize',async()=>{
 const r=await make();
 for(const change of [d=>d.version=2,d=>d.folderId='OTHER_FOLDER_12345',d=>d.section='movies',d=>d.token='key',d=>d.entries.push(d.entries[0]),d=>d.entries[0].metadata.token='key',d=>d.entries[0].size=99]) assert.throws(()=>parseMaster(mutate(r,change),options));
 assert.throws(()=>parseMaster(' '.repeat(MAX_JSON_BYTES+1),options));
 assert.throws(()=>parseMaster(r.json,{...options,folderId:'OTHER_FOLDER_12345'}));
});
test('unsafe image URLs and HTML are removed on export and rejected on import',async()=>{
 const r=await make();
 for(const cover of ['javascript:alert(1)','../image.png','https://evil.example/a.png','https://books.google.com/books/content?id=AB&key=secret','https://u:p@covers.openlibrary.org/b/id/123-M.jpg','https://covers.openlibrary.org/b/id/123-M.svg','https://books.google.com/books/content?id=AB#secret']){
  assert.equal((await make({...book,cover})).manifest.entries[0].metadata.cover,undefined);
  assert.throws(()=>parseMaster(mutate(r,d=>d.entries[0].metadata.cover=cover),options));
 }
 assert.equal((await make({...book,title:'<script>bad</script>'})).manifest.entries[0].metadata.title,undefined);
 assert.throws(()=>parseMaster(mutate(r,d=>d.entries[0].metadata.title='<img src=x>'),options));
});
test('art references are derived paths, with hash, MIME, size and raster header verification',async()=>{
 const r=await make(book,png),a=r.manifest.entries[0].art;
 assert.match(artPath(a),/^alojo-portadas\/[0-9a-f]{64}\.png$/);
 assert.equal(await verifyArt(a,new Blob([Uint8Array.of(137,80,78,71,13,10,26,10,4,5,6)],{type:'image/png'})),false);
 assert.equal(await verifyArt(a,new Blob(['<svg/>'],{type:'image/png'})),false);
 assert.equal((await make(book,new Blob(['<svg/>'],{type:'image/svg+xml'}))).assets.size,0);
 assert.throws(()=>parseMaster(mutate(r,d=>d.entries[0].art.path='../secret'),options));
});
test('unmatched review is explicit; missing cache leaves new file visible in inventory',async()=>{
 const r=await exportMaster({...options,read:async()=>({metadata:{},reviewStatus:'unmatched'})});
 assert.equal(r.manifest.entries[0].reviewStatus,'unmatched');
 assert.equal((await exportMaster({...options,read:async()=>null})).manifest.entries.length,0);
});
test('movies preserve public metadata and local selection, exclude external recommendations',async()=>{
 const movie={...item,kind:'movies'},opts={section:'movies',folderId,items:[movie]};
 const m={id:'tmdb:42',tmdbId:'42',title:'Película ficticia',manual:true,poster:'https://image.tmdb.org/t/p/w500/poster.jpg'};
 const cine={id:'42',kind:'movie',trailer:{key:'abcdef12345',type:'Trailer'},related:[{id:'43',title:'Ajena'}],logo:'https://image.tmdb.org/t/p/original/logo.svg'};
 const r=await exportMaster({...opts,read:async()=>({metadata:m,cinema:cine})});
 const e=r.manifest.entries[0];assert.equal(e.metadata.manual,true);assert.equal(e.cinema.trailer.key,'abcdef12345');assert(!e.cinema.logo);assert(!e.cinema.related);
 assert.equal((await exportMaster({...opts,read:async()=>({metadata:m,cinema:{...cine,id:'43'}})})).manifest.entries[0].cinema,undefined);
 assert.throws(()=>parseMaster(mutate(r,d=>d.entries[0].cinema.id='43'),opts));
});
test('series record bound to exact group, season and episode, extras bound to TMDB id',async()=>{
 const series={...item,kind:'series',group:'Serie ficticia',fileName:'S01E02.mkv'},opts={section:'series',folderId,items:[series]};
 const m={id:42,tmdbId:'42',title:'Serie ficticia'},ep={id:'42',season:1,number:2,title:'Capítulo'};
 const r=await exportMaster({...opts,read:async()=>({metadata:m,episode:ep})});
 assert.deepEqual(r.manifest.entries[0].member,{group:'Serie ficticia',season:1,number:2});assert.equal(r.manifest.entries[0].episode.title,'Capítulo');
 assert.equal(matchMaster(r.json,{...opts,items:[{...series,group:'Otra'}]}).size,0);
 assert.equal(matchMaster(r.json,{...opts,items:[{...series,fileName:'S01E03.mkv'}]}).size,0);
 assert.throws(()=>parseMaster(mutate(r,d=>d.entries[0].episode.number=3),opts));
 assert.equal((await exportMaster({...opts,read:async()=>({metadata:m,episode:{...ep,number:3}})})).manifest.entries[0].episode,undefined);
});
test('cache adapter reuses existing book and music metadata without fetching original data',async()=>{
 const ns='user:TEST_USER:TEST_FOLDER:',cache=new Map([[ns+'book:'+item.id+':'+t,{...book,coverBlob:png,reviewVersion:2}],[ns+'music-tag:'+item.id+':'+t,{title:'Pista',picture:png}]]);
 const makeReader=section=>createMasterCacheReader({section,namespace:ns,cacheRead:async k=>cache.get(k)});
 const r=await exportMaster({...options,read:makeReader('books')});assert.equal(r.assets.size,1);assert.equal(r.manifest.entries[0].metadata.title,book.title);
 const m=await exportMaster({section:'music',folderId,items:[{...item,kind:'music'}],read:makeReader('music')});assert.equal(m.manifest.entries[0].metadata.title,'Pista');assert.equal(m.assets.size,1);
 assert.equal(await makeReader('books')({...item,modifiedTime:''}),null);
});
test('legacy cinema caches are skipped until explicit revision confirmation',async()=>{
 const ns='user:TEST_USER:TEST_FOLDER:',movie={...item,kind:'movies',fileName:'Example (2020).mkv'};
 const opts={section:'movies',folderId,items:[movie]},metadata={id:'tt1234567',title:'Example'};
 const cacheRead=async k=>{assert(k.startsWith(ns));return metadata;};
 const no=createMasterCacheReader({section:'movies',namespace:ns,cacheRead});
 assert.equal((await exportMaster({...opts,read:no})).manifest.entries.length,0);
 const yes=createMasterCacheReader({section:'movies',namespace:ns,cacheRead,confirmLegacy:async()=>true});
 assert.equal((await exportMaster({...opts,read:yes})).manifest.entries[0].metadata.title,'Example');
});

import {readMasterFolder,folderRole,collectMasterViews} from './master-drive.js';
test('private Drive transport reads only the unique direct manifest and exact hashed child asset',async()=>{
 const r=await make(book,png),entry=r.manifest.entries[0],ref=entry.art;
 const mf={id:'TEST_MANIFEST_FILE_12345',name:'alojo-catalogo-v1.json',mimeType:'application/json',size:String(new TextEncoder().encode(r.json).length)};
 const af={id:'TEST_ART_FOLDER_12345',name:'alojo-portadas',mimeType:'application/vnd.google-apps.folder'};
 const f={id:'TEST_ART_FILE_12345',name:artPath(ref).split('/')[1],mimeType:ref.mime,size:String(ref.size)};
 const ctx={...options,info:{ownedByMe:false,capabilities:{canEdit:false}},children:[mf,af]};
 const calls=[];
 const request=async(p,q,raw)=>{calls.push([p,q,raw]);if(p==='files/'+mf.id)return new Response(r.json);if(p==='files')return {files:[f]};if(p==='files/'+f.id)return new Response(png);throw Error('unexpected '+p);};
 const got=await readMasterFolder(ctx,request);assert.equal(got.rows.size,1);assert.equal(calls.length,1);
 assert(await verifyArt(ref,await got.readArt(ref)));assert.equal(calls.length,3);assert.match(calls[1][1].q,new RegExp(af.id));
 const views=collectMasterViews([{ctx,result:got}]);assert(views.readers.has(item.id));assert.equal(views.records.get(item.id).entry.metadata.title,book.title);
 assert.equal(await readMasterFolder({...ctx,children:[mf,mf]},request),null);
 assert.equal(await readMasterFolder({...ctx,info:{}},request),null);
});
test('private transport rejects wrong folder, size mismatch, invalid raster and ambiguous roles',async()=>{
 const r=await make(book,png),mf={id:'TEST_MANIFEST_FILE_12345',name:'alojo-catalogo-v1.json',mimeType:'application/json',size:String(new TextEncoder().encode(r.json).length)};
 const ctx={...options,info:{ownedByMe:true},children:[mf]};
 assert.equal(folderRole({ownedByMe:true}),'owner');assert.equal(folderRole({ownedByMe:false,capabilities:{canEdit:true}}),'unknown');
 await assert.rejects(readMasterFolder({...ctx,folderId:'ANOTHER_FOLDER_12345'},async()=>new Response(r.json)));
 await assert.rejects(readMasterFolder(ctx,async()=>new Response(r.json+' ')));
 const result=await readMasterFolder(ctx,async()=>new Response(r.json));assert.equal(await result.readArt(r.manifest.entries[0].art),null);
});
test('conflicting series group fiches are omitted rather than selecting a random one',async()=>{
 const a={...item,id:'TEST_SERIES_A_12345',kind:'series',group:'Serie ficticia',fileName:'S01E01.mkv'},b={...a,id:'TEST_SERIES_B_12345',fileName:'S01E02.mkv'};
 const opts={section:'series',folderId,items:[a,b]};
 const r=await exportMaster({...opts,read:async i=>({metadata:{id:i.id===a.id?1:2,tmdbId:i.id===a.id?'1':'2',title:'Serie'}})});
 const rows=matchMaster(r.json,opts),ctx={...opts,info:{ownedByMe:false,capabilities:{canEdit:false}}};
 const views=collectMasterViews([{ctx,result:{rows,readArt:async()=>null}}]);
 assert.equal(views.records.size,2);assert.equal(views.series.size,0);
});

test('shared drive publishing requires both verified capabilities and never promotes a reader or an ordinary editor',()=>{
 const driveId='SHARED_DRIVE_TEST_1234';
 assert.equal(folderRole({driveId,capabilities:{canEdit:true,canAddChildren:true}}),'publisher');
 assert.equal(folderRole({driveId,capabilities:{canEdit:true}}),'unknown');
 assert.equal(folderRole({driveId,capabilities:{canEdit:false,canAddChildren:false}}),'reader');
 assert.equal(folderRole({ownedByMe:false,capabilities:{canEdit:true,canAddChildren:true}}),'unknown');
 assert.equal(folderRole({}),'unknown');
});
