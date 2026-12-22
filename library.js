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
export async function scanFolder(root,request,onProgress=()=>{}){
 if(!validId(root))throw Error('Carpeta inválida.');const base=await request('files/'+root,{fields:'id,mimeType'});if(base.mimeType!==FOLDER_MIME)throw Error('El enlace no corresponde a una carpeta de Drive.');
 let queue=[{id:root,path:[]}],seen=new Set(),files=new Map(),count=0;
 async function browse(node){if(seen.has(node.id))return;seen.add(node.id);let pageToken;do{const r=await request('files',{q:"'"+node.id+"' in parents and trashed = false",fields:'nextPageToken,files(id,name,mimeType,size,modifiedTime)',pageSize:'1000',supportsAllDrives:'true',includeItemsFromAllDrives:'true',...(pageToken?{pageToken}:{})});for(const f of r.files||[]){if(!validId(f.id))continue;if(f.mimeType===FOLDER_MIME)queue.push({id:f.id,path:[...node.path,f.name]});else if(formatOf(f))files.set(f.id,classify(f,node.path));}pageToken=r.nextPageToken;}while(pageToken);onProgress(++count,files.size);}
 while(queue.length){const batch=queue.splice(0,4);await Promise.all(batch.map(browse));}
 return [...files.values()];
}
