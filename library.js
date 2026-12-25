export const FOLDER_MIME='application/vnd.google-apps.folder';
export const PDF_MIME='application/pdf';
export const EPUB_MIME='application/epub+zip';
export const scope='https://www.googleapis.com/auth/drive.readonly';
export const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const validId=s=>/^[A-Za-z0-9_-]{12,160}$/.test(s||'');
export function folderId(input){if(validId(input))return input;try{const u=new URL(input);if(u.protocol!=='https:'||u.hostname!=='drive.google.com')return '';const id=u.pathname.match(/\/folders\/([\w-]+)/)?.[1];return validId(id)?id:''}catch{return ''}}
export function formatOf(f){return f.mimeType===PDF_MIME||/\.pdf$/i.test(f.name||'')?'PDF':f.mimeType===EPUB_MIME||/\.epub$/i.test(f.name||'')?'EPUB':''}
const genres=[
 ['Finanzas e inversión',/finanzas|inversion|dinero|economia|riqueza|financier/],
 ['Ventas y persuasión',/ventas|persuasion|negociacion|vender/],
 ['Negocios y marketing',/negocios|marketing|emprend|empresa|publicidad/],
 ['Espiritualidad',/espiritual|milagro|religion|meditacion|conciencia/],
 ['Terror y ficción',/terror|horror|suspenso/],
 ['Psicología y estrategia',/psicologia|manipulacion|estrategia|mente/],
 ['Desarrollo personal',/autoayuda|habitos|desarrollo personal|motivacion|superacion|crecimiento personal/],
 ['Liderazgo',/liderazgo|lider/],
 ['Tecnología e IA',/tecnologia|programacion|computacion|inteligencia artificial/],
 ['Salud y bienestar',/salud|bienestar|medicina/],
 ['Filosofía',/filosofia|filosof/],
 ['Ciencia y aprendizaje',/ciencia|aprendizaje|educacion/],
 ['Literatura y ficción',/literatura|ficcion|novela|cuentos|poesia/]
];
export function classify(f,path){const clean=String(f.name||'').replace(/\.(pdf|epub)$/i,'').replace(/_/g,' ').trim();
 const parent=path.at(-1)||'';const category=genres.find(([,re])=>re.test(norm(path.join(' ')+' '+clean)))?.[0]||'Por clasificar';
 const parentIsGenre=genres.some(([,re])=>re.test(norm(parent)))||/^(libros?|ebooks?|coleccion|pdf|biblioteca|varios|gratis|sin clasificar)$/i.test(parent);
 let title=clean,author=parent&&!parentIsGenre?parent:'Autor por confirmar';
 if(parent&&!parentIsGenre){const prefix=clean.match(/^(.+?)\s*[-–—]\s*(.+)$/);if(prefix&&norm(prefix[1])===norm(parent))title=prefix[2];else if(prefix&&norm(prefix[2])===norm(parent))title=prefix[1];}
 return {id:f.id,title,author,category,format:formatOf(f),fileName:f.name,folder:path.join(' / '),size:Number(f.size)||0,modifiedTime:f.modifiedTime||'',duplicates:1,classification:'sugerida'};
}
export function similarity(a,b){const clean=s=>norm(s).replace(/^(el|la|las|los|un|una) /,'');const x=clean(a),y=clean(b);if(!x||!y)return 0;if(x===y)return 1;const xs=new Set(x.split(' ')),ys=new Set(y.split(' '));let hit=0;for(const w of xs)if(ys.has(w))hit++;return 2*hit/(xs.size+ys.size)}
export function matchScore(wanted,candidate){const t=similarity(wanted.title,candidate.title),known=wanted.author&&wanted.author!=='Autor por confirmar';const a=known?similarity(wanted.author,candidate.author):0.75;if(t<.83||known&&a<.45||!known&&t<.97)return -1;return t*.78+a*.22}
export function previewCount(total){return Math.max(0,Math.min(4,Math.floor(Number(total)||0)))}
export function safeCover(raw){try{const u=new URL(raw);if(u.protocol==='http:')u.protocol='https:';return u.protocol==='https:'&&['books.google.com','books.googleusercontent.com','covers.openlibrary.org'].includes(u.hostname)?u.href:''}catch{return ''}}
// The private parent and child IDs are discovered after Google authorization; never shipped in the app.
export const SECTIONS=Object.freeze({books:'Libros',movies:'Películas',series:'Series',music:'Música'});
export function sectionFor(name){return Object.keys(SECTIONS).find(k=>norm(SECTIONS[k])===norm(name))||''}
const videoExt=/\.(mp4|m4v|mkv|avi|mov|webm|wmv|mpeg|mpg|ts|m2ts|3gp|flv)$/i;
const audioExt=/\.(mp3|m4a|aac|flac|wav|wave|wap|ogg|oga|opus|aiff|aif|wma|alac|m4b|amr)$/i;
export function mediaFormat(f,kind){const name=String(f.name||''),mime=String(f.mimeType||'');
 if(kind==='books')return formatOf(f);
 if(!((kind==='music'&&(mime.startsWith('audio/')||audioExt.test(name)))||((kind==='movies'||kind==='series')&&(mime.startsWith('video/')||videoExt.test(name)))))return '';
 return (name.match(/\.([a-z0-9]{2,5})$/i)?.[1]||mime.split('/')[1]||'archivo').toUpperCase();
}
export function safeDriveThumbnail(raw){try{const u=new URL(raw);return u.protocol==='https:'&&(/^lh[0-9]+\.googleusercontent\.com$/.test(u.hostname)||u.hostname==='drive.google.com')?u.href:''}catch{return ''}}
export function classifyMedia(f,path,kind){return {id:f.id,kind,title:String(f.name||'').replace(/\.[a-z0-9]{2,5}$/i,'').replace(/_/g,' ').trim(),fileName:f.name,format:mediaFormat(f,kind),folder:path.join(' / '),group:path[0]||'Sin carpeta',size:Number(f.size)||0,modifiedTime:f.modifiedTime||'',description:String(f.description||'').slice(0,1800),durationMs:Number(f.videoMediaMetadata?.durationMillis)||0,thumbnail:safeDriveThumbnail(f.thumbnailLink)};}
// A collection's count includes every descendant folder, not just its direct movies.
export function movieInFolder(item,path){
 if(!path)return true;
 const folder=String(item.folder||item.group||'Sin carpeta');
 return folder===path||folder.startsWith(path+' / ');
}
export function movieFolderGroups(items){
 const groups=new Map();
 for(const item of items){
  const parts=String(item.folder||item.group||'Sin carpeta').split(' / ');
  for(let i=1;i<=parts.length;i++){
   const path=parts.slice(0,i).join(' / '),previous=groups.get(path);
   if(previous)previous.count++;
   else groups.set(path,{path,label:parts[i-1],depth:i-1,count:1});
  }
 }
 return [...groups.values()].sort((a,b)=>a.path.localeCompare(b.path,'es',{numeric:true}));
}
// Expose only the current folder level; a leaf keeps its siblings accessible.
export function movieFolderNavigation(items,path=''){
 const groups=movieFolderGroups(items),byPath=new Map(groups.map(g=>[g.path,g]));
 const parentOf=value=>value.split(' / ').slice(0,-1).join(' / ');
 const childrenOf=value=>groups.filter(g=>parentOf(g.path)===value);
 let selectedPath=String(path||'');
 while(selectedPath&&!byPath.has(selectedPath))selectedPath=parentOf(selectedPath);
 const selected=byPath.get(selectedPath)||null,root=selected?byPath.get(selected.path.split(' / ')[0]):null;
 let branch=selected;
 if(branch?.depth>0&&!childrenOf(branch.path).length)branch=byPath.get(parentOf(branch.path));
 const children=branch?childrenOf(branch.path):[],back=branch?.depth>0?byPath.get(parentOf(branch.path)):null;
 return {selected,root,roots:childrenOf(''),branch,children,back};
}
async function listChildren(id,request){let out=[],pageToken;do{const r=await request('files',{q:"'"+id+"' in parents and trashed = false",fields:'nextPageToken,files(id,name,mimeType,size,modifiedTime,description,thumbnailLink,videoMediaMetadata(durationMillis))',pageSize:'1000',supportsAllDrives:'true',includeItemsFromAllDrives:'true',...(pageToken?{pageToken}:{})});out.push(...(r.files||[]).filter(f=>validId(f.id)));pageToken=r.nextPageToken;}while(pageToken);return out;}
function musicCoverFile(f){
 const mime=String(f.mimeType||'');if(!/^image\/(jpeg|png|webp|gif)$/i.test(mime)||Number(f.size)>8*1024*1024)return null;
 const name=String(f.name||'');return {id:f.id,name,mimeType:mime,size:Number(f.size)||0,modifiedTime:f.modifiedTime||''};
}
function rankMusicCover(f){const n=norm(f.name.replace(/\.[^.]+$/,''));return /^(portada|cover|front|folder|album|artwork|caratula)( |$)/.test(n)?0:/back|trasera|contraportada/.test(n)?2:1;}
export async function scanFolder(root,request,onProgress=()=>{},kind='books',onRoot=()=>{}){
 if(!validId(root))throw Error('Carpeta inválida.');const base=await request('files/'+root,{fields:'id,mimeType,ownedByMe,driveId,capabilities(canEdit,canAddChildren)',supportsAllDrives:'true'});if(base.mimeType!==FOLDER_MIME)throw Error('El enlace no corresponde a una carpeta de Drive.');
 let queue=[{id:root,path:[],ids:[]}],seen=new Set(),files=new Map(),covers=new Map(),count=0;
 async function browse(node){
  if(seen.has(node.id))return;seen.add(node.id);
  const children=await listChildren(node.id,request);
  if(node.id===root)onRoot(base,children);
  let movieRows=[];
  if(kind==='movies'){
   const manifests=children.filter(f=>f.name==='alojo-peliculas.json'&&f.mimeType!==FOLDER_MIME&&Number(f.size)>0&&Number(f.size)<=262144);
   if(manifests.length===1){try{const doc=await request('files/'+manifests[0].id,{alt:'media',supportsAllDrives:'true'});if(doc?.version===1&&Array.isArray(doc.entries))movieRows=doc.entries.slice(0,500).filter(r=>r&&typeof r==='object');}catch{/* Continue catalog if optional private metadata is inaccessible. */}}
  }
  if(kind==='music'){const images=children.map(musicCoverFile).filter(Boolean).sort((a,b)=>rankMusicCover(a)-rankMusicCover(b)||a.name.localeCompare(b.name,'es'));if(images.length)covers.set(node.id,images[0]);}
  for(const f of children){
   if(f.mimeType===FOLDER_MIME){if(node.id===root&&f.name==='alojo-portadas')continue;queue.push({id:f.id,path:[...node.path,f.name],ids:[...node.ids,f.id]});}
   else if(mediaFormat(f,kind)){
    const item=kind==='books'?classify(f,node.path):classifyMedia(f,node.path,kind);
    if(kind==='movies'){const matches=movieRows.filter(r=>validId(r.fileId)?r.fileId===f.id:r.file===f.name);if(matches.length===1)item.movieOverride=matches[0];}
    if(kind==='music'){
     const albumIndex=node.path.length>=2?1:0;
     item.musicPath=node.path;item.musicAlbumFolder=node.ids[albumIndex]||'';item.musicTrackFolder=node.id;item.mimeType=f.mimeType;
    }
    files.set(f.id,item);
   }
  }onProgress(++count,files.size);
 }
 while(queue.length){const batch=queue.splice(0,4);await Promise.all(batch.map(browse));}
 if(kind==='music')for(const item of files.values())item.musicCover=covers.get(item.musicAlbumFolder)||covers.get(item.musicTrackFolder)||null;
 return [...files.values()];
}
export async function resolveCollection(chosen,request){
 if(!validId(chosen))throw Error('Carpeta inválida.');
 let base=await request('files/'+chosen,{fields:'id,name,mimeType,parents',supportsAllDrives:'true'});
 if(base.mimeType!==FOLDER_MIME)throw Error('El enlace no corresponde a una carpeta de Drive.');
 // Migrate old Libros links only if their immediate parent really is Media and can be read.
 if(sectionFor(base.name)&&validId(base.parents?.[0])){try{const parent=await request('files/'+base.parents[0],{fields:'id,name,mimeType',supportsAllDrives:'true'});if(parent.mimeType===FOLDER_MIME&&norm(parent.name)==='media'){chosen=base.parents[0];base=parent;}}catch{/* A guest with access only to Libros can continue using that folder. */}}
 return {id:chosen,isMedia:norm(base.name)==='media',kind:sectionFor(base.name)||'books'};
}
export async function scanCollection(root,request,onProgress=()=>{}){
 const resolved=await resolveCollection(root,request), sections={books:[],movies:[],series:[],music:[]},folders={books:[],movies:[],series:[],music:[]};
 if(resolved.isMedia){for(const f of await listChildren(resolved.id,request)){const k=sectionFor(f.name);if(k&&f.mimeType===FOLDER_MIME)folders[k].push(f.id);}}
 else folders[resolved.kind].push(resolved.id);
 let scanned=0,total=0;const folderScans=[];
 for(const k of Object.keys(SECTIONS)){const unique=new Map();for(const id of folders[k]){let seenCount=0,seenFiles=0;let info,children;const list=await scanFolder(id,request,(count,files)=>{scanned+=count-seenCount;total+=files-seenFiles;seenCount=count;seenFiles=files;onProgress(scanned,total);},k,(base,rows)=>{info=base;children=rows;});folderScans.push({section:k,folderId:id,items:list,info,children});for(const f of list)unique.set(f.id,f);}sections[k]=[...unique.values()];}
 return {...resolved,sections,folders,folderScans};
}

// Preserve episode numbers in filenames, even when some episodes are missing.
export function episodeInfo(item){
 const title=String(item.fileName||item.title||'').replace(/(?:\.(?:mkv|mp4|m4v|avi|mov|webm|wmv|mpeg|mpg|ts|m2ts|3gp|flv))+$/i,'').replace(/_/g,' ').trim();
 const path=String(item.folder||'').split(' / '),group=item.group||path[0]||'Sin carpeta';
 const seasonFolder=path.slice(1).map(x=>x.match(/^(?:temporada|season|t|s)\s*0*(\d+)$/i)).find(Boolean);
 const match=title.match(/^(?:S|T)?(\d{1,3})\s*(?:x|e|ep)\s*(\d{1,4})(?:\b|(?=[A-Z]))[ ._–—-]*/i)
  ||title.match(/(?:^|[ ._-])S(\d{1,3})\s*E(\d{1,4})\b[ ._–—-]*/i);
 const standalone=!match&&title.match(/^(?:(?:episodio|episode|capitulo|capítulo|ep|e)\s*)?(\d{1,4})(?:\b|(?=[A-Z]))[ ._–—-]*/i);
 return {group,seriesTitle:group.replace(/\s+completa?$/i,''),season:match?Number(match[1]):seasonFolder?Number(seasonFolder[1]):1,episode:match?Number(match[2]):standalone?Number(standalone[1]):null,title:(match?title.slice(match.index+match[0].length):standalone?title.slice(standalone[0].length):title).trim()||title};
}
export function compareEpisodes(a,b){const x=episodeInfo(a),y=episodeInfo(b);return x.group.localeCompare(y.group,'es',{numeric:true})||x.season-y.season||(x.episode??Infinity)-(y.episode??Infinity)||x.title.localeCompare(y.title,'es',{numeric:true});}
export function groupEpisodes(items){const groups=new Map();for(const item of [...items].sort(compareEpisodes)){const info=episodeInfo(item);if(!groups.has(info.group))groups.set(info.group,{group:info.group,title:info.seriesTitle,seasons:new Map(),count:0});const g=groups.get(info.group);if(!g.seasons.has(info.season))g.seasons.set(info.season,[]);g.seasons.get(info.season).push({item,...info});g.count++;}return [...groups.values()];}
