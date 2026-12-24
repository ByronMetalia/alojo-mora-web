// Private metadata interchange for exactly one Drive section folder.
// No network, credentials, storage writes or extraction of original media.
import {validId,episodeInfo} from './library.js';

export const MASTER_NAME='alojo-catalogo-v1.json';
export const MAX_JSON_BYTES=16*1024*1024,MAX_ENTRIES=10000,MAX_ART_BYTES=5*1024*1024,MAX_TOTAL_ART_BYTES=128*1024*1024;
const SECTIONS=new Set(['books','movies','series','music']);
const EXT={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'};
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&(Object.getPrototypeOf(o)===Object.prototype||Object.getPrototypeOf(o)===null);
const id=v=>typeof v==='string'&&validId(v);
const tmdb=v=>typeof v==='string'||typeof v==='number'?(/^[1-9]\d{0,8}$/.test(String(v))?String(v):''):'';
const txt=(v,n=220)=>typeof v==='string'&&!/[<>\u0000-\u001f\u007f]/.test(v)&&!/(?:AIza[A-Za-z0-9_-]{30,}|ya29\.[\w.-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+|Bearer\s+[\w.-]+)/i.test(v)?v.trim().slice(0,n):'';
const num=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?v:undefined;
const arr=(v,f,max=12)=>Array.isArray(v)?v.slice(0,max).map(f).filter(x=>x!==undefined&&x!==''&&x!==null):[];
const compact=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==''&&v!==undefined&&v!==null&&(!Array.isArray(v)||v.length)));
const BOOK_HOSTS=new Set(['books.google.com','books.googleusercontent.com','covers.openlibrary.org']);
const MOVIE_HOSTS=new Set(['pics.filmaffinity.com','images.metahub.space','image.tmdb.org','m.media-amazon.com','ia.media-imdb.com','images-na.ssl-images-amazon.com','upload.wikimedia.org']);
const SERIES_HOSTS=new Set(['image.tmdb.org','static.tvmaze.com','images.tvmaze.com']);
function image(raw,section){
 if(typeof raw!=='string'||raw.length>2048)return '';
 try{
  const u=new URL(raw),hosts=section==='books'?BOOK_HOSTS:section==='movies'?MOVIE_HOSTS:SERIES_HOSTS;
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!hosts.has(u.hostname)||/\.(?:svg|svgz)(?:\/|$)/i.test(u.pathname))return '';
  if(u.hostname==='image.tmdb.org')return /^\/t\/p\/(?:w\d+|original)\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(u.pathname)&&!u.search?u.href:'';
  if(u.hostname==='covers.openlibrary.org')return /^\/b\/id\/\d+-[SML]\.jpg$/.test(u.pathname)&&(!u.search||u.search==='?default=false')?u.href:'';
  if(BOOK_HOSTS.has(u.hostname)){
   const allowed={id:/^[A-Za-z0-9_-]{1,100}$/,printsec:/^frontcover$/,img:/^\d{1,3}$/,zoom:/^\d{1,3}$/,edge:/^curl$/,source:/^gbs_api$/,hl:/^[a-z]{2}$/,w:/^\d{1,4}$/,h:/^\d{1,4}$/};
   if(u.pathname!=='/books/content'||!u.searchParams.has('id'))return '';
   for(const [k,v] of u.searchParams)if(!own(allowed,k)||!allowed[k].test(v)||u.searchParams.getAll(k).length!==1)return '';
   return u.href;
  }
  if(u.hostname==='images.metahub.space')return /^\/poster\/(?:small|medium|large)\/tt\d{5,12}\/img$/.test(u.pathname)&&!u.search?u.href:'';
  return /\.(?:jpg|jpeg|png|webp|gif)$/i.test(u.pathname)&&!u.search?u.href:'';
 }catch{return '';}
}
function link(v){
 return typeof v==='string'&&v.length<=300&&(
 /^https:\/\/books\.google\.com\/books\?id=[A-Za-z0-9_-]{1,80}$/.test(v)||
 /^https:\/\/openlibrary\.org\/works\/OL\d+W$/.test(v)||
 /^https:\/\/(?:www\.)?imdb\.com\/title\/tt\d{5,12}\/?$/.test(v)||
 /^https:\/\/(?:www\.)?themoviedb\.org\/tv\/[1-9]\d{0,8}\/?$/.test(v)||
 /^https:\/\/(?:www\.)?tvmaze\.com\/shows\/\d+(?:\/[a-zA-Z0-9_-]+)?\/?$/.test(v)||
 /^https:\/\/(?:es|en)\.wikipedia\.org\/\?curid=\d+$/.test(v))?v:'';
}
function metadata(m,section){
 if(!obj(m))return {};
 const t=(k,n)=>txt(m[k],n),n=(k,min,max)=>num(m[k],min,max),a=k=>arr(m[k],v=>txt(v,160));
 if(section==='books')return compact({id:typeof m.id==='string'&&/^(?:gb:[\w-]{1,80}|ol:OL\d+W)$/.test(m.id)?m.id:'',title:t('title'),author:t('author'),description:t('description',1400),publisher:t('publisher',140),year:n('year',0,2100),language:t('language',8),isbn:arr(m.isbn,v=>typeof v==='string'&&/^(?:\d{13}|\d{9}[\dX])$/.test(v)?v:''),genres:a('genres'),pages:n('pages',1,100000),source:t('source',80),link:link(m.link),cover:image(m.cover,section),manual:m.manual===true?true:undefined});
 if(section==='music')return compact({title:t('title'),artist:t('artist'),albumArtist:t('albumArtist'),album:t('album'),genre:t('genre'),year:n('year',0,2100),trackNumber:n('trackNumber',1,10000),discNumber:n('discNumber',1,10000),duration:n('duration',0,86400)});
 const externalId=typeof m.id==='string'&&/^(?:tt\d{5,12}|tmdb:[1-9]\d{0,8})$/.test(m.id)?m.id:section==='series'&&tmdb(m.id)?Number(m.id):undefined;
 return compact({id:externalId,tmdbId:tmdb(m.tmdbId),imdbId:typeof m.imdbId==='string'&&/^tt\d{5,12}$/.test(m.imdbId)?m.imdbId:'',title:t('title'),originalTitle:t('originalTitle'),summary:t('summary',1500),titleLanguage:t('titleLanguage',8),summaryLanguage:t('summaryLanguage',8),year:n('year',1880,2100),runtime:n('runtime',1,1000),rating:n('rating',0,10),genres:a('genres'),director:a('director'),cast:a('cast'),country:a('country'),poster:image(m.poster,section),posterLarge:image(m.posterLarge,section),posterAlternates:arr(m.posterAlternates,v=>image(v,section),8),backdrop:image(m.backdrop,section),source:t('source',80),sources:a('sources'),link:link(m.link),wiki:link(m.wiki),manual:m.manual===true?true:undefined,collectionId:tmdb(m.collectionId),collectionName:t('collectionName',160)});
}
function extras(r,section,m){
 const kind=section==='movies'?'movie':section==='series'?'tv':'';
 if(!kind||!obj(r)||r.kind!==kind||!m.tmdbId||tmdb(r.id)!==m.tmdbId)return undefined;
 const t=r.trailer,art=v=>image(v,section);
 return compact({id:m.tmdbId,kind,logo:art(r.logo),posters:arr(r.posters,art,8),backdrops:arr(r.backdrops,art,8),
 trailer:obj(t)&&typeof t.key==='string'&&/^[A-Za-z0-9_-]{11}$/.test(t.key)&&['Trailer','Teaser'].includes(t.type)?compact({key:t.key,language:txt(t.language,8),type:t.type}):undefined,
 cast:arr(r.cast,x=>obj(x)&&txt(x.name,100)?compact({name:txt(x.name,100),role:txt(x.role,100),photo:art(x.photo)}):null),rating:num(r.rating,0,10),collectionId:tmdb(r.collectionId),collectionName:txt(r.collectionName,160)});
}
function validMember(m){return obj(m)&&Object.keys(m).length===3&&typeof m.group==='string'&&m.group&&txt(m.group,300)===m.group&&Number.isSafeInteger(m.season)&&m.season>=0&&m.season<=999&&(m.number===null||Number.isSafeInteger(m.number)&&m.number>0&&m.number<=9999);}
function member(item){const e=episodeInfo(item),m={group:e.group,season:e.season,number:e.episode};return validMember(m)?m:null;}
function episode(r,m,meta){
 if(!m||m.number===null||!meta.tmdbId||!obj(r)||tmdb(r.id)!==meta.tmdbId||r.season!==m.season||r.number!==m.number)return undefined;
 return compact({id:meta.tmdbId,season:m.season,number:m.number,title:txt(r.title,180),summary:txt(r.summary,650),still:image(r.still,'series'),runtime:num(r.runtime,1,1000),airDate:typeof r.airDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.airDate)?r.airDate:''});
}
export function fingerprint(item){
 if(!id(item?.id))return null;
 const t=item.modifiedTime;
 if(typeof t==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(t)&&Number.isFinite(Date.parse(t)))return {fileId:item.id,modifiedTime:t};
 if(!t&&Number.isSafeInteger(item.size)&&item.size>0)return {fileId:item.id,size:item.size};
 return null;
}
function canonical(v){
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
 if(obj(v))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
 return JSON.stringify(v);
}
const same=(a,b)=>canonical(a)===canonical(b);
function validArt(r){return obj(r)&&Object.keys(r).length===3&&typeof r.sha256==='string'&&/^[a-f0-9]{64}$/.test(r.sha256)&&typeof r.mime==='string'&&own(EXT,r.mime)&&Number.isSafeInteger(r.size)&&r.size>0&&r.size<=MAX_ART_BYTES;}
export function artPath(r){if(!validArt(r))throw Error('Referencia de portada inválida');return 'alojo-portadas/'+r.sha256+'.'+EXT[r.mime];}
async function rasterRef(blob){
 if(!(blob instanceof Blob)||!own(EXT,blob.type)||!blob.size||blob.size>MAX_ART_BYTES)return null;
 const v=new Uint8Array(await blob.arrayBuffer()),starts=(...b)=>b.every((x,i)=>v[i]===x),str=(a,b)=>String.fromCharCode(...v.slice(a,b));
 const ok=blob.type==='image/png'?starts(137,80,78,71,13,10,26,10):blob.type==='image/jpeg'?starts(255,216,255):blob.type==='image/gif'?['GIF87a','GIF89a'].includes(str(0,6)):str(0,4)==='RIFF'&&str(8,12)==='WEBP';
 if(!ok)return null;
 const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',v)),b=>b.toString(16).padStart(2,'0')).join('');
 return {sha256,mime:blob.type,size:blob.size};
}
export async function verifyArt(r,blob){return validArt(r)&&same(r,await rasterRef(blob));}
function validEntry(e,section){
 if(!obj(e)||!id(e.fileId)||!obj(e.metadata))return false;
 const fp=own(e,'modifiedTime')?fingerprint({id:e.fileId,modifiedTime:e.modifiedTime}):fingerprint({id:e.fileId,size:e.size});
 if(!fp||!same(e.metadata,metadata(e.metadata,section)))return false;
 if(section==='series'?!validMember(e.member):own(e,'member'))return false;
 if(own(e,'art')&&(!['books','music'].includes(section)||!validArt(e.art)))return false;
 if(own(e,'cinema')&&!same(e.cinema,extras(e.cinema,section,e.metadata)))return false;
 if(own(e,'episode')&&(section!=='series'||!same(e.episode,episode(e.episode,e.member,e.metadata))))return false;
 if(!['ready','unmatched'].includes(e.reviewStatus))return false;
 return same(e,{...fp,metadata:e.metadata,reviewStatus:e.reviewStatus,...(e.member?{member:e.member}:{}),...(e.art?{art:e.art}:{}),...(e.cinema?{cinema:e.cinema}:{}),...(e.episode?{episode:e.episode}:{})});
}
function expected(section,folderId){if(!SECTIONS.has(section)||!id(folderId))throw Error('Sección o carpeta inválida');}
export const serializeMaster=canonical;
export function parseMaster(raw,{section,folderId}){
 expected(section,folderId);
 if(typeof raw!=='string'||raw.length>MAX_JSON_BYTES||new TextEncoder().encode(raw).length>MAX_JSON_BYTES)throw Error('Catálogo demasiado grande');
 const doc=JSON.parse(raw);
 if(!obj(doc)||Object.keys(doc).length!==4||doc.version!==1||doc.section!==section||doc.folderId!==folderId||!Array.isArray(doc.entries)||doc.entries.length>MAX_ENTRIES)throw Error('Catálogo incompatible');
 const seen=new Set(),assets=new Map();let total=0;
 for(const e of doc.entries){
  if(!validEntry(e,section)||seen.has(e.fileId))throw Error('Registro de catálogo inválido o duplicado');
  seen.add(e.fileId);
  if(e.art){const old=assets.get(e.art.sha256);if(old&&!same(old,e.art))throw Error('Portadas inconsistentes');if(!old){total+=e.art.size;assets.set(e.art.sha256,e.art);}}
 }
 if(total>MAX_TOTAL_ART_BYTES)throw Error('Portadas demasiado grandes');
 return doc;
}
const rightKind=(item,section)=>section==='books'?(!item.kind||item.kind==='books'):item.kind===section;
// items: freshly scanned files of exactly this folder, not the Media root.
// read: injected cache-only reader, never calls external providers or opens media.
export async function exportMaster({section,folderId,items,read}){
 expected(section,folderId);
 if(!Array.isArray(items)||items.length>MAX_ENTRIES||typeof read!=='function')throw Error('Inventario inválido o demasiado grande');
 const entries=[],assets=new Map(),seen=new Set();let total=0;
 for(const item of items){
  const fp=fingerprint(item);if(!fp)continue;
  if(seen.has(fp.fileId))throw Error('Inventario duplicado');seen.add(fp.fileId);
  if(!rightKind(item,section))throw Error('Archivo de otra sección');
  const c=await read(item);if(!obj(c)||!obj(c.metadata))continue;
  const m=metadata(c.metadata,section),membership=section==='series'?member(item):null;
  if(section==='series'&&!membership)continue;
  const art=['books','music'].includes(section)?await rasterRef(c.art):null;
  if(art&&!assets.has(artPath(art))){total+=art.size;if(total>MAX_TOTAL_ART_BYTES)throw Error('Portadas demasiado grandes');assets.set(artPath(art),c.art);}
  const cinema=extras(c.cinema,section,m),ep=section==='series'?episode(c.episode,membership,m):undefined;
  const reviewStatus=c.reviewStatus==='unmatched'?'unmatched':'ready';
  if(!Object.keys(m).length&&!art&&reviewStatus!=='unmatched')continue;
  entries.push({...fp,metadata:m,reviewStatus,...(membership?{member:membership}:{}),...(art?{art}:{}),...(cinema?{cinema}:{}),...(ep?{episode:ep}:{})});
 }
 entries.sort((a,b)=>a.fileId<b.fileId?-1:a.fileId>b.fileId?1:0);
 const json=canonical({version:1,section,folderId,entries});
 return {json,manifest:parseMaster(json,{section,folderId}),assets};
}
// Only records matching the current authorized inventory; never adds rows to the inventory.
export function matchMaster(raw,{section,folderId,items}){
 const doc=parseMaster(raw,{section,folderId}),rows=new Map(doc.entries.map(e=>[e.fileId,e])),out=new Map();
 for(const item of items){
  if(!rightKind(item,section))continue;
  const fp=fingerprint(item),e=rows.get(item.id);if(!fp||!e)continue;
  const wanted=own(e,'modifiedTime')?{fileId:e.fileId,modifiedTime:e.modifiedTime}:{fileId:e.fileId,size:e.size};
  if(same(fp,wanted)&&(section!=='series'||same(e.member,member(item))))out.set(item.id,e);
 }
 return out;
}
