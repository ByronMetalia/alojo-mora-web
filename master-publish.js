// Owner-only catalogue publication. Only generated manifest / hashed artwork,
// using a separate drive.file token. No deletes, moves, ACLs or media writes.
import {validId,FOLDER_MIME} from './library.js';
import {MASTER_NAME,MAX_ENTRIES,MAX_ART_BYTES,parseMaster,artPath,verifyArt,serializeMaster} from './master-catalog.js';
import {canPublishMaster} from './master-drive.js';
export const PUBLISH_SCOPE='https://www.googleapis.com/auth/drive.file';
const MARK={alojoMaster:'v1'},META='id,name,mimeType,parents,size,sha256Checksum,appProperties,capabilities(canAddChildren,canEdit),isAppAuthorized';
const MAX_WRITE=5*1024*1024;
const sameParent=(f,id)=>Array.isArray(f?.parents)&&f.parents.length===1&&f.parents[0]===id;
const unique=(rows,name)=>{const a=rows.filter(f=>f.name===name);if(a.length>1)throw Error('Archivos duplicados: '+name+'. No se modificó el catálogo.');return a[0];};
export function publisherToken(response){
 return !!response?.access_token&&typeof response.scope==='string'&&response.scope.split(/\s+/).includes(PUBLISH_SCOPE)&&!response.scope.split(/\s+/).some(s=>s.startsWith('https://www.googleapis.com/auth/drive')&&s!==PUBLISH_SCOPE);
}
async function list(parent,read){
 if(!validId(parent))throw Error('Carpeta no válida');
 const out=[],seen=new Set();let pageToken;
 do{
  const page=await read('files',{q:"'"+parent+"' in parents and trashed = false",fields:'nextPageToken,files('+META+')',pageSize:'1000',supportsAllDrives:'true',includeItemsFromAllDrives:'true',...(pageToken?{pageToken}:{})});
  for(const f of page.files||[]){if(!validId(f.id)||!sameParent(f,parent))throw Error('Ubicación de archivo no verificada');out.push(f);if(out.length>MAX_ENTRIES*2)throw Error('Demasiados archivos');}
  pageToken=page.nextPageToken;if(pageToken&&seen.has(pageToken))throw Error('Paginación repetida');if(pageToken)seen.add(pageToken);
 }while(pageToken);return out;
}
const params={supportsAllDrives:'true',fields:META};
async function writableFolder(id,write){
 const f=await write('GET','files/'+id,params);
 if(f?.id!==id||f.mimeType!==FOLDER_MIME||f.capabilities?.canAddChildren!==true)throw Error('Autoriza esta carpeta con el selector de Google.');
 return f;
}
function multipart(metadata,blob){
 const boundary='alojo_'+crypto.randomUUID(),head='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(metadata)+'\r\n--'+boundary+'\r\nContent-Type: '+blob.type+'\r\n\r\n';
 const body=new Blob([head,blob,'\r\n--'+boundary+'--\r\n'],{type:'multipart/related; boundary='+boundary});
 if(body.size>MAX_WRITE)throw Error('Recurso mayor a 5 MB. Se conserva el catálogo anterior.');
 return body;
}
async function create(parent,name,blob,write){
 const metadata={name,mimeType:blob?.type||FOLDER_MIME,parents:[parent],appProperties:MARK};
 const f=blob?await write('POST','upload/files',{...params,uploadType:'multipart'},multipart(metadata,blob)):await write('POST','files',params,new Blob([JSON.stringify(metadata)],{type:'application/json'}));
 if(!validId(f?.id)||f.name!==name||!sameParent(f,parent)||f.mimeType!==metadata.mimeType)throw Error('Drive no confirmó el archivo generado.');
 return f;
}
async function verifyRemoteArt(file,ref,read){
 if(file.mimeType!==ref.mime||Number(file.size)!==ref.size)throw Error('Portada existente incompatible: '+file.name);
 if(file.sha256Checksum){if(file.sha256Checksum.toLowerCase()!==ref.sha256)throw Error('Portada existente alterada: '+file.name);return;}
 if(ref.size>MAX_ART_BYTES)throw Error('Portada demasiado grande');
 const response=await read('files/'+file.id,{alt:'media',supportsAllDrives:'true'},true);
 if(!await verifyArt(ref,new Blob([await response.arrayBuffer()],{type:ref.mime})))throw Error('Portada existente alterada: '+file.name);
}
export async function publishMaster({ctx,result,previousRaw=null,read,write,live=()=>true}){
 if(!canPublishMaster(ctx?.info)||!validId(ctx.folderId))throw Error('Sin permiso de publicación verificado.');
 const folder=ctx.folderId,doc=parseMaster(result.json,{section:ctx.section,folderId:folder});
 if(!doc.entries.length)throw Error('Aún no hay fichas guardadas para publicar.');
 const body=new Blob([result.json],{type:'application/json'});
 if(body.size>MAX_WRITE-4096)throw Error('Catálogo mayor a 5 MB. Se conserva el catálogo anterior.');
 const ensure=()=>{if(!live())throw Error('Publicación cancelada o sesión cambiada.');};
 const r=async(...a)=>{ensure();const v=await read(...a);ensure();return v;};
 const w=async(...a)=>{ensure();const v=await write(...a);ensure();return v;};
 // readonly enumerates ALL siblings, even ones not granted to drive.file.
 const rows=await list(folder,r),manifest=unique(rows,MASTER_NAME);
 if(!!manifest!==(previousRaw!==null))throw Error('El catálogo cambió en Drive. Actualiza antes de publicar.');
 if(manifest){
  if(!Number.isSafeInteger(Number(manifest.size))||Number(manifest.size)>MAX_WRITE)throw Error('Catálogo existente demasiado grande.');
  if(manifest.mimeType!=='application/json'&&manifest.mimeType!=='text/plain'&&manifest.mimeType!=='application/octet-stream')throw Error('Catálogo existente incompatible.');
  const actual=await (await r('files/'+manifest.id,{alt:'media',supportsAllDrives:'true'},true)).text();
  if(actual!==previousRaw)throw Error('El catálogo cambió en Drive. Actualiza antes de publicar.');
 }
 const refs=new Map(doc.entries.filter(e=>e.art).map(e=>[artPath(e.art),e.art]));
 for(const [path,ref] of refs)if(!await verifyArt(ref,result.assets.get(path)))throw Error('Falta una portada válida para publicar.');
 let artwork=unique(rows,'alojo-portadas');
 if(artwork&&artwork.mimeType!==FOLDER_MIME)throw Error('Existe un recurso incompatible llamado alojo-portadas.');
 const assets=artwork?await list(artwork.id,r):[];
 const missing=[];
 for(const [path,ref] of refs){
  const name=path.split('/')[1],existing=unique(assets,name);
  if(existing)await verifyRemoteArt(existing,ref,r);else missing.push([name,result.assets.get(path)]);
 }
 const changed=!manifest||serializeMaster(JSON.parse(previousRaw))!==result.json;
 if(!changed&&!missing.length)return {changed:false,uploaded:0};
 // Only files created and tagged by this app can be replaced automatically.
 if(changed&&manifest&&(manifest.appProperties?.alojoMaster!=='v1'||manifest.isAppAuthorized!==true))throw Error('El catálogo actual se subió manualmente. Conserva una copia y muévelo fuera de esta sección antes de activar la publicación automática.');
 await writableFolder(folder,w);
 let uploaded=0;
 if(missing.length){
  if(!artwork)artwork=await create(folder,'alojo-portadas',null,w);
  await writableFolder(artwork.id,w);
  for(const [name,blob] of missing){await create(artwork.id,name,blob,w);uploaded++;}
 }
 if(changed){
  // Check again immediately before writing. Never replace a file from another app
  // or one moved into another folder. No automatic retries of writes.
  const now=unique(await list(folder,r),MASTER_NAME);
  if(now?.id!==manifest?.id)throw Error('Otro dispositivo modificó el catálogo. Vuelve a actualizar.');
  let finalId=manifest?.id;
  if(manifest){
   const target=await w('GET','files/'+manifest.id,params);
   if(target?.id!==manifest.id||target.name!==MASTER_NAME||!sameParent(target,folder)||target.appProperties?.alojoMaster!=='v1'||target.isAppAuthorized!==true||target.capabilities?.canEdit!==true)throw Error('El archivo de publicación ya no está autorizado.');
   const actual=await (await r('files/'+manifest.id,{alt:'media',supportsAllDrives:'true'},true)).text();
   if(actual!==previousRaw)throw Error('Otro dispositivo modificó el catálogo. Vuelve a actualizar.');
   const updated=await w('PATCH','upload/files/'+manifest.id,{...params,uploadType:'media'},body);
   if(updated?.id!==manifest.id||updated.name!==MASTER_NAME||!sameParent(updated,folder))throw Error('Drive no confirmó la actualización del catálogo.');
  }else finalId=(await create(folder,MASTER_NAME,body,w)).id;
  const confirmed=await (await r('files/'+finalId,{alt:'media',supportsAllDrives:'true'},true)).text();
  if(confirmed!==result.json)throw Error('Drive no devolvió la nueva versión del catálogo. Verifica antes de reintentar.');
 }
 return {changed,uploaded};
}
