// Read-only, private Drive transport. Folder and file IDs come from a current authenticated scan.
import {validId,FOLDER_MIME,episodeInfo} from './library.js';
import {MASTER_NAME,MAX_JSON_BYTES,MAX_ART_BYTES,MAX_ENTRIES,matchMaster,artPath,verifyArt,serializeMaster} from './master-catalog.js';
const JSON_TYPES=new Set(['application/json','text/plain','application/octet-stream']);
const strictId=v=>typeof v==='string'&&validId(v);
export function folderRole(info){
 if(info?.ownedByMe===true)return 'owner';
 const c=info?.capabilities;
 // Shared drives have no individual owner. Only verified existing write capability
 // on that folder permits preparing a local manifest; OAuth remains read-only.
 if(strictId(info?.driveId)&&c?.canEdit===true&&c?.canAddChildren===true)return 'publisher';
 if(c?.canEdit===false&&c?.canAddChildren!==true)return 'reader';
 return 'unknown';
}
export const canPublishMaster=info=>['owner','publisher'].includes(folderRole(info));
const one=(rows,name)=>{const found=(rows||[]).filter(x=>x.name===name);return found.length===1?found[0]:null;};
async function boundedBytes(response,max,expected){
 if(!response?.body?.getReader)throw Error('Respuesta privada inválida');
 const length=response.headers?.get('content-length');if(length!==null&&length!==undefined&&Number(length)>max){await response.body.cancel();throw Error('Recurso demasiado grande');}
 const reader=response.body.getReader(),chunks=[];let count=0;
 try{while(true){const r=await reader.read();if(r.done)break;count+=r.value.byteLength;if(count>max)throw Error('Recurso demasiado grande');chunks.push(r.value);}}
 catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
 if(expected!==undefined&&count!==expected)throw Error('Recurso cambiado');
 const all=new Uint8Array(count);let offset=0;for(const c of chunks){all.set(c,offset);offset+=c.length;}return all;
}
async function getBytes(request,file,max){
 if(!strictId(file?.id)||!Number.isSafeInteger(Number(file.size))||Number(file.size)<=0||Number(file.size)>max)throw Error('Tamaño de recurso inválido');
 const r=await request('files/'+file.id,{alt:'media',supportsAllDrives:'true'},true);
 return boundedBytes(r,max,Number(file.size));
}
export async function readMasterFolder(ctx,request){
 if(!canPublishMaster(ctx.info)&&folderRole(ctx.info)!=='reader')return null;
 const mf=one(ctx.children,MASTER_NAME);
 if(!mf||!JSON_TYPES.has(mf.mimeType))return null;
 const bytes=await getBytes(request,mf,MAX_JSON_BYTES);
 const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 const rows=matchMaster(raw,ctx);
 const af=one(ctx.children,'alojo-portadas');
 let artIndex;
 const loadIndex=async()=>{
  if(!af||af.mimeType!==FOLDER_MIME||!strictId(af.id))return new Map();
  const map=new Map(),seen=new Set();let next,number=0;
  do{
   const data=await request('files',{q:"'"+af.id+"' in parents and trashed = false",fields:'nextPageToken,files(id,name,mimeType,size)',pageSize:'1000',supportsAllDrives:'true',includeItemsFromAllDrives:'true',...(next?{pageToken:next}:{})});
   for(const f of data.files||[]){if(++number>MAX_ENTRIES)throw Error('Demasiados recursos');if(map.has(f.name))map.set(f.name,null);else map.set(f.name,f);}
   next=data.nextPageToken;if(next&&seen.has(next))throw Error('Paginación repetida');if(next)seen.add(next);
  }while(next);
  return map;
 };
 return {rows,raw,async readArt(ref){
  const name=artPath(ref).split('/')[1];artIndex??=loadIndex();const f=(await artIndex).get(name);
  if(!f||f.mimeType!==ref.mime||Number(f.size)!==ref.size)return null;
  const b=new Blob([await getBytes(request,f,MAX_ART_BYTES)],{type:ref.mime});
  return await verifyArt(ref,b)?b:null;
 }};
}
// Conflicts across folders/groups are omitted, never guessed.
export function collectMasterViews(folders){
 const records=new Map(),readers=new Set(),roles=new Map(),series=new Map(),cinema=new Map(),ambiguous=new Set(),badSeries=new Set(),badCinema=new Set(),groups=new Map();
 const add=(map,bad,key,value)=>{if(bad.has(key))return;if(map.has(key)&&serializeMaster(map.get(key))!==serializeMaster(value)){map.delete(key);bad.add(key);}else map.set(key,value);};
 for(const {ctx,result} of folders){
  const role=folderRole(ctx.info);roles.set(ctx.folderId,role);
  for(const item of ctx.items){if(role==='reader')readers.add(item.id);if(ctx.section==='series'){const group=episodeInfo(item).group;groups.set(group,(groups.get(group)??true)&&role==='reader');}}
  for(const [fileId,entry] of result?.rows||[]){
   if(records.has(fileId)){records.delete(fileId);ambiguous.add(fileId);continue;}if(ambiguous.has(fileId))continue;
   records.set(fileId,{entry,readArt:result.readArt,folderId:ctx.folderId,section:ctx.section,role});
  }
 }
 for(const {entry} of records.values()){
  if(entry.member)add(series,badSeries,entry.member.group,entry.metadata);
  if(entry.cinema)add(cinema,badCinema,entry.cinema.kind+':'+entry.cinema.id,{...entry.cinema,related:[]});
 }
 return {records,readers,roles,series,cinema,readerGroups:new Set([...groups].filter(([,v])=>v).map(([k])=>k))};
}
