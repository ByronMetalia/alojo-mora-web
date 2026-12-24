// Adapter for the existing IndexedDB cache layout, no writes or network.
// Legacy movie/series keys lack a Drive revision: caller must explicitly confirm
// those fiches against the current inventory before including them.
import {episodeInfo} from './library.js';
import {movieIdentity,localMovieMetadata} from './movie-metadata.js';
import {fingerprint} from './master-catalog.js';
const tmdb=v=>/^[1-9]\d{0,8}$/.test(String(v??''))?String(v):'';
export function createMasterCacheReader({section,namespace,cacheRead,confirmLegacy=()=>false}){
 if(!['books','movies','series','music'].includes(section)||typeof namespace!=='string'||!namespace.startsWith('user:')||!namespace.endsWith(':')||typeof cacheRead!=='function')throw Error('Contexto de caché inválido');
 const read=key=>cacheRead(namespace+key);
 const cinema=async(kind,m)=>tmdb(m?.tmdbId)?await read('cinema:v1:'+kind+':'+m.tmdbId):undefined;
 return async item=>{
  const fp=fingerprint(item);if(!fp)return null;
  if(section==='books'){
   // Existing book keys have modifiedTime, not size. No blind restoration if missing.
   if(!fp.modifiedTime)return null;
   const m=await read('book:'+item.id+':'+fp.modifiedTime);if(!m)return null;
   const unmatched=m.reviewVersion===2&&!m.reviewRetryAt&&!m.id&&!m.description&&!m.manual;
   return {metadata:m,art:m.coverBlob,reviewStatus:unmatched?'unmatched':'ready'};
  }
  if(section==='music'){
   if(!fp.modifiedTime)return null;
   const m=await read('music-tag:'+item.id+':'+fp.modifiedTime);
   const cover=item.musicCover;const coverFp=cover&&fingerprint(cover);
   const fallback=!m?.picture&&coverFp?.modifiedTime?await read('music-cover:'+cover.id+':'+coverFp.modifiedTime):null;
   return m||fallback?{metadata:m||{},art:m?.picture||fallback}:null;
  }
  if(!await confirmLegacy(item,fp))return null;
  if(section==='movies'){
   const identity=movieIdentity(item.fileName||item.title),cached=await read('movie-meta:v2:'+item.id+':'+identity.name+':'+(identity.year||''));
   const m=cached?.manual?cached:localMovieMetadata(item.movieOverride)||cached;
   return m?{metadata:m,cinema:await cinema('movie',m)}:null;
  }
  const e=episodeInfo(item),m=await read('series-meta:'+e.group);if(!m)return null;
  const season=tmdb(m.tmdbId)&&e.episode!==null?await read('cinema:v1:tv:'+m.tmdbId+':season:'+e.season):null;
  const detail=season&&String(season.id)===String(m.tmdbId)&&season.season===e.season&&Array.isArray(season.episodes)?season.episodes.find(x=>x.number===e.episode):null;
  return {metadata:m,cinema:await cinema('tv',m),episode:detail?{...detail,id:String(season.id),season:season.season}:undefined};
 };
}
