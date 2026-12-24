// Optional personal TMDB integration. Only public titles/IDs go to the official API.
// The credential is never put in a URL, catalog record, shared file, log or provider fallback.
import {norm} from './library.js';
import {movieIdentity,tmdbMovieId} from './movie-metadata.js';
import {seriesIdentity} from './series-metadata.js';
const BASE='https://api.themoviedb.org/3',LANG='es-MX',IMDB=/^tt\d{5,12}$/i;
const intId=v=>/^[1-9]\d{0,8}$/.test(String(v||''))?String(v):'';
const plain=(s,max=900)=>String(s||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const year=d=>Number(String(d||'').match(/^\d{4}/)?.[0])||null;
const list=a=>Array.isArray(a)?a:[];
const arr=a=>list(a).map(v=>plain(v?.name||v,160)).filter(Boolean).slice(0,12);
const image=(path,size='w500')=>typeof path==='string'&&/^\/[A-Za-z0-9_-]{1,120}\.(?:jpg|jpeg|png|webp)$/i.test(path)?'https://image.tmdb.org/t/p/'+size+path:'';
const uniq=a=>[...new Set(a.filter(Boolean))];
const equal=(a,b)=>!!a&&!!b&&norm(a)===norm(b);
const safeTitle=s=>s&&s.length<=160&&!/https?:|[\\/]/i.test(s);
export function validTmdbToken(raw){const value=String(raw||'').trim();return value.length>=40&&value.length<=8192&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)?value:'';}
export function tmdbTvId(raw){const value=String(raw||'').trim();const short=/^tmdb-tv:\s*([1-9]\d{0,8})$/i.exec(value);if(short)return short[1];try{const u=new URL(value);return ['themoviedb.org','www.themoviedb.org'].includes(u.hostname)&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port?(/^\/tv\/([1-9]\d{0,8})(?:-[^/]+)?\/?$/.exec(u.pathname)?.[1]||''):'';}catch{return '';}}
function imdbId(s){const value=String(s||'').trim();if(IMDB.test(value))return value.toLowerCase();try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['imdb.com','www.imdb.com','m.imdb.com'].includes(u.hostname)?(/^\/title\/(tt\d{5,12})\/?$/i.exec(u.pathname)?.[1]?.toLowerCase()||''):'';}catch{return '';}}
function translations(d,kind){
 const data=list(d.translations?.translations),titleKey=kind==='movie'?'title':'name';
 const spanish=data.filter(x=>x.iso_639_1==='es').sort((a,b)=>Number(b.iso_3166_1==='MX')-Number(a.iso_3166_1==='MX')||Number(b.iso_3166_1==='ES')-Number(a.iso_3166_1==='ES'));
 const esTitle=spanish.find(x=>plain(x.data?.[titleKey]))?.data?.[titleKey],esSummary=spanish.find(x=>plain(x.data?.overview))?.data?.overview;
 const enSummary=data.find(x=>x.iso_639_1==='en'&&plain(x.data?.overview))?.data?.overview;
 return {title:plain(esTitle||d[titleKey]||d[kind==='movie'?'original_title':'original_name'],160),titleLanguage:esTitle?'es':d.original_language==='es'?'es':'',summary:plain(esSummary||d.overview||enSummary),summaryLanguage:esSummary||d.original_language==='es'?'es':d.overview||enSummary?(d.original_language==='en'||enSummary?'en':''):'',originalTitle:plain(d[kind==='movie'?'original_title':'original_name']||d[titleKey],160)};
}
function artwork(d){
 const posters=list(d.images?.posters).slice().sort((a,b)=>Number(b.iso_639_1==='es')-Number(a.iso_639_1==='es')||Number(b.vote_average||0)-Number(a.vote_average||0));
 const urls=uniq([image(posters.find(p=>p.iso_639_1==='es')?.file_path),image(d.poster_path),...posters.map(p=>image(p.file_path))]).slice(0,8);
 return {poster:urls[0]||'',posterAlternates:urls.slice(1),backdrop:image(d.backdrop_path,'w1280')||image(list(d.images?.backdrops)[0]?.file_path,'w1280')};
}
function film(d){
 const tmdbId=intId(d?.id);if(!tmdbId||d.adult===true)return null;
 const title=translations(d,'movie'),art=artwork(d),imdb=IMDB.test(d.imdb_id||d.external_ids?.imdb_id||'')?(d.imdb_id||d.external_ids.imdb_id).toLowerCase():'';
 if(!title.title)return null;
 return {id:'tmdb:'+tmdbId,imdbId:imdb,tmdbId,source:'tmdb',sources:['TMDB'],...title,...art,year:year(d.release_date),runtime:Number(d.runtime)>0?Number(d.runtime):null,rating:Number(d.vote_average)>0&&Number(d.vote_average)<=10?Number(d.vote_average):null,genres:arr(d.genres),director:arr(list(d.credits?.crew).filter(x=>x.job==='Director')),cast:arr(d.credits?.cast),country:arr(d.production_countries),collectionId:intId(d.belongs_to_collection?.id),collectionName:plain(d.belongs_to_collection?.name,160),link:imdb?'https://www.imdb.com/title/'+imdb+'/':'',wiki:''};
}
function show(d){
 const tmdbId=intId(d?.id);if(!tmdbId||d.adult===true)return null;
 const title=translations(d,'tv'),art=artwork(d);if(!title.title)return null;
 return {id:Number(tmdbId),tmdbId,source:'tmdb',...title,...art,posterLarge:art.poster,year:year(d.first_air_date),genres:arr(d.genres).slice(0,4),link:'https://www.themoviedb.org/tv/'+tmdbId,imdbId:IMDB.test(d.external_ids?.imdb_id||'')?d.external_ids.imdb_id:'',wiki:''};
}
export function isTmdbMovie(m){return m?.source==='tmdb'&&!!intId(m.tmdbId)&&m.id==='tmdb:'+m.tmdbId;}
export function createTmdbClient(raw,{fetcher=(...args)=>fetch(...args)}={}){
 const credential=validTmdbToken(raw);if(!credential)throw Error('Pega el token de lectura completo (API Read Access Token).');
 let pauseUntil=0;
 async function request(path,params={},signal){
  if(signal?.aborted)throw Error('Consulta cancelada.');
  if(Date.now()<pauseUntil)throw Error('TMDB está limitando las consultas; inténtalo más tarde.');
  const url=new URL(BASE+path);for(const [k,v] of Object.entries(params))if(v!==undefined&&v!==null&&v!=='')url.searchParams.set(k,String(v));
  const ctrl=new AbortController(),cancel=()=>ctrl.abort(),timer=setTimeout(cancel,8500);signal?.addEventListener('abort',cancel,{once:true});
  try{
   const r=await fetcher(url.href,{headers:{Authorization:'Bearer '+credential,Accept:'application/json'},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal:ctrl.signal});
   if(r.status===404)return null;
   if(r.status===429){pauseUntil=Date.now()+Math.max(30,Math.min(300,Number(r.headers?.get('Retry-After'))||30))*1000;throw Error('TMDB limitó las consultas temporalmente.');}
   if(r.status===401||r.status===403)throw Error('TMDB rechazó el token de lectura. Comprueba o renueva la credencial.');
   if(!r.ok)throw Error('TMDB no está disponible temporalmente.');
   return await r.json();
  }catch(err){if(ctrl.signal.aborted)throw Error('La consulta a TMDB tardó demasiado o fue cancelada.');throw err;}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
 }
 const params={language:LANG,append_to_response:'credits,images,translations,external_ids',include_image_language:'es,en,null'};
 async function movie(id,signal){id=intId(id);if(!id)return null;const d=await request('/movie/'+id,params,signal);const m=intId(d?.id)===id?film(d):null;return m?{...m,details:true}:null;}
 async function tv(id,signal){id=intId(id);if(!id)return null;const d=await request('/tv/'+id,params,signal);return intId(d?.id)===id?show(d):null;}
 async function searchMovies(raw,{signal,manual=false}={}){
  const direct=tmdbMovieId(raw),imdb=imdbId(raw);
  if(direct){const m=await movie(direct,signal);return m?[m]:[];}
  if(imdb){const d=await request('/find/'+imdb,{external_source:'imdb_id',language:LANG},signal);return list(d?.movie_results).map(film).filter(Boolean).slice(0,12);}
  const q=movieIdentity(raw);if(!safeTitle(q.name))return [];
  const base=q.name.replace(/^(?:the|el|la|los|las)\s+/i,'').replace(/\s+(?:(?:parte|part)\s+)?(?:[2-9]|[1-9]\d|II|III|IV|V|VI|VII|VIII|IX|X)$/i,'').trim();
  const terms=manual?uniq([q.name,base]):[q.name];
  const rows=await Promise.all(terms.map(query=>request('/search/movie',{query,language:LANG,include_adult:false,primary_release_year:q.year},signal)));
  return [...new Map(rows.flatMap(d=>list(d?.results)).map(film).filter(m=>m&&(!q.year||m.year===q.year)&&(manual||equal(m.title,q.name)||equal(m.originalTitle,q.name))).map(m=>[m.tmdbId,m])).values()].slice(0,12);
 }
 async function series(raw,{signal}={}){
  const direct=tmdbTvId(raw),imdb=imdbId(raw);if(direct)return tv(direct,signal);
  if(imdb){const d=await request('/find/'+imdb,{external_source:'imdb_id',language:LANG},signal);const rows=list(d?.tv_results).filter(x=>x.adult!==true);return rows.length===1?tv(rows[0].id,signal):null;}
  const q=seriesIdentity(raw);if(!safeTitle(q.name))return null;
  const d=await request('/search/tv',{query:q.name,language:LANG,include_adult:false,first_air_date_year:q.year},signal);
  const rows=list(d?.results).filter(x=>x.adult!==true&&(!q.year||year(x.first_air_date)===q.year)&&(equal(x.name,q.name)||equal(x.original_name,q.name)));
  return rows.length===1?tv(rows[0].id,signal):null;
 }
 return {check:async signal=>{const d=await request('/configuration',{},signal);if(!d?.images?.secure_base_url)throw Error('No se pudo validar la respuesta de TMDB.');return true;},movie,tv,searchMovies,series};
}
