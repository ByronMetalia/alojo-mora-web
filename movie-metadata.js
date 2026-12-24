// Film metadata only. Do not send Drive identifiers, OAuth credentials, or paths.
import {norm} from './library.js';
const API='https://v3-cinemeta.strem.io',WIKI='https://es.wikipedia.org/w/api.php',WIKI_EN='https://en.wikipedia.org/w/api.php',DATA='https://www.wikidata.org/w/api.php';
const IMDB=/^tt\d{5,12}$/i;
const imageHosts=new Set(['pics.filmaffinity.com','images.metahub.space','image.tmdb.org','m.media-amazon.com','ia.media-imdb.com','images-na.ssl-images-amazon.com','upload.wikimedia.org']);
const plain=s=>String(s||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
export function safeMovieImage(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&imageHosts.has(u.hostname)?u.href:'';}catch{return '';}}
export function safeMovieLink(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['imdb.com','www.imdb.com','m.imdb.com'].includes(u.hostname)&&/^\/title\/tt\d{5,12}\/?$/.test(u.pathname)?u.origin+u.pathname:'';}catch{return '';}}
function explicitId(s){s=String(s||'').trim();if(IMDB.test(s))return s.toLowerCase();const link=safeMovieLink(s);return link?new URL(link).pathname.split('/')[2]:'';}
export function movieIdentity(raw){
 let name=String(raw||'').replace(/\.(?:mkv|mp4|m4v|avi|mov|webm|wmv|mpeg|mpg|ts|flv|ogv|vob|3gp)$/gi,'');
 while(/\.(?:mkv|mp4|m4v|avi|mov|webm|wmv|mpeg|mpg|ts|flv|ogv|vob|3gp)$/i.test(name))name=name.replace(/\.[^.]+$/,'');
 name=name.replace(/_/g,' ').replace(/\.(?=\S)/g,' ').replace(/[\[(](?:audio\s+)?(?:latino|castellano|español|english|dual|multi|subtitulado|subs?\s*esp|4k|\d{3,4}p)[\])]/gi,' ').trim();
 name=name.replace(/(?:^|\s|[[(])(?:2160p|1080p|720p|480p|4k|uhd|hdr10?|blu[ -]?ray|brrip|bdrip|web[ -]?(?:dl|rip)|hdtv|dvdrip|x26[45]|h26[45]|hevc|avc|aac|dts|remux)(?=\b).*$/i,'').replace(/\s+[-–]\s*$/,'').trim();
 name=name.replace(/\s+(?:audio\s+latino|dual audio|latino|castellano)\s*$/i,'').replace(/\s+/g,' ').trim();
 const fixed=name.match(/\s*[[(]((?:18|19|20)\d{2})[\])]\s*$/),bare=!fixed&&name.match(/\s+((?:18|19|20)\d{2})$/),yearMatch=fixed||bare;
 const year=yearMatch?Number(yearMatch[1]):null;
 return {name:(yearMatch?name.slice(0,yearMatch.index):name).trim(),year,alternate:bare?name:'',imdb:explicitId(raw)};
}
const yr=m=>Number(String(m?.releaseInfo||m?.year||m?.released||'').match(/\b\d{4}\b/)?.[0])||null;
const valid=m=>m&&IMDB.test(m.id||m.imdb_id||'')&&(!m.type||m.type==='movie');
const same=(a,b)=>!!a&&!!b&&norm(a)===norm(b);
const claim=(e,p)=>e?.claims?.[p]?.map(c=>c.mainsnak?.datavalue?.value).filter(v=>v!=null)||[];
const yearClaim=e=>claim(e,'P577').map(v=>Number(v?.time?.match(/\+(\d{4})-/)?.[1])).filter(Boolean);
function url(base,params){const u=new URL(base);for(const [k,v] of Object.entries({format:'json',origin:'*',...params}))u.searchParams.set(k,v);return u.href;}
async function json(u,{fetcher,signal}){
 if(signal?.aborted)return null;
 const ctrl=new AbortController(),abort=()=>ctrl.abort(),timer=setTimeout(abort,6500);signal?.addEventListener('abort',abort,{once:true});
 try{const r=await fetcher(u,{signal:ctrl.signal,credentials:'omit',referrerPolicy:'no-referrer'});return r.ok?await r.json():null;}catch{return null;}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
async function searchCinema(identity,opts){
 const q=await json(API+'/catalog/movie/top/search='+encodeURIComponent(identity.name)+'.json',opts);
 let matches=(q?.metas||[]).filter(m=>valid(m)&&same(m.name,identity.name)&&(!identity.year||yr(m)===identity.year));
 if(identity.alternate){
  const q2=await json(API+'/catalog/movie/top/search='+encodeURIComponent(identity.alternate)+'.json',opts);
  matches=matches.concat((q2?.metas||[]).filter(m=>valid(m)&&same(m.name,identity.alternate)));
 }
 return matches.map(m=>({id:m.id||m.imdb_id,seed:m}));
}
async function searchWiki(identity,opts,lang='es'){
 const wiki=lang==='es'?WIKI:WIKI_EN;
 const q=await json(url(wiki,{action:'query',list:'search',srsearch:'"'+identity.name+'" '+(lang==='es'?'película':'film')+(identity.year?' '+identity.year:''),srnamespace:'0',srlimit:'5'}),opts);
 const ids=(q?.query?.search||[]).map(p=>p.pageid).filter(Number.isInteger);
 if(!ids.length)return [];
 const p=await json(url(wiki,{action:'query',pageids:ids.join('|'),prop:'pageprops|extracts|pageimages',ppprop:'wikibase_item',exintro:'1',explaintext:'1',exsentences:'3',piprop:'thumbnail',pithumbsize:'600',pilicense:'any'}),opts);
 const pages=Object.values(p?.query?.pages||{}).filter(p=>/^Q\d+$/.test(p.pageprops?.wikibase_item||''));
 if(!pages.length)return [];
 const entities=await json(url(DATA,{action:'wbgetentities',ids:pages.map(p=>p.pageprops.wikibase_item).join('|'),props:'claims|labels|aliases|descriptions',languages:'es|en'}),opts);
 const matches=[];
 for(const page of pages){
  const e=entities?.entities?.[page.pageprops.wikibase_item],id=claim(e,'P345').find(v=>typeof v==='string'&&IMDB.test(v));
  const desc=Object.values(e?.descriptions||{}).map(d=>d.value).join(' '),type=claim(e,'P31').map(v=>v?.id);
  if(!id||!(type.some(t=>['Q11424','Q24862','Q202866','Q506240'].includes(t))||/\b(?:película|pelicula|film|movie|cortometraje)\b/i.test(desc))||/serie de televisión|television series|episodio|episode/i.test(desc))continue;
  const labels=[page.title.replace(/\s*\([^)]*\)\s*$/,''),...Object.values(e?.labels||{}).map(x=>x.value),...Object.values(e?.aliases||{}).flat().map(x=>x.value)];
  const years=yearClaim(e);
  if(identity.year&&years.length&&!years.includes(identity.year)&&!labels.some(x=>same(x,identity.alternate)))continue;
  if(!labels.some(x=>same(x,identity.name)||same(x,identity.alternate)))continue;
  matches.push({id,localized:plain(page.title.replace(/\s*\([^)]*\)\s*$/,'')),year:identity.year&&years.includes(identity.year)?identity.year:years[0]||null,summary:plain(page.extract).slice(0,650),summaryLanguage:lang,poster:safeMovieImage(page.thumbnail?.source),wiki:'https://'+lang+'.wikipedia.org/?curid='+page.pageid,pageid:page.pageid,lang});
 }
 return matches;
}
async function searchWikidata(identity,opts){
 const q=await json(url(DATA,{action:'wbsearchentities',search:identity.name,language:'en',uselang:'en',limit:'8'}),opts);
 const ids=(q?.search||[]).map(x=>x.id).filter(id=>/^Q\d+$/.test(id));if(!ids.length)return [];
 const result=await json(url(DATA,{action:'wbgetentities',ids:ids.join('|'),props:'claims|labels|aliases|descriptions',languages:'es|en'}),opts);
 const matches=[];
 for(const e of Object.values(result?.entities||{})){
  const id=claim(e,'P345').find(v=>typeof v==='string'&&IMDB.test(v)),desc=Object.values(e?.descriptions||{}).map(d=>d.value).join(' '),types=claim(e,'P31').map(v=>v?.id),years=yearClaim(e);
  if(!id||!(types.some(t=>['Q11424','Q24862','Q202866','Q506240'].includes(t))||/\b(?:película|pelicula|film|movie|cortometraje)\b/i.test(desc))||/serie de televisión|television series|episodio|episode/i.test(desc))continue;
  const labels=[...Object.values(e.labels||{}).map(x=>x.value),...Object.values(e.aliases||{}).flat().map(x=>x.value)];
  if(!labels.some(x=>same(x,identity.name)||same(x,identity.alternate)))continue;
  if(identity.year&&!years.includes(identity.year)&&!labels.some(x=>same(x,identity.alternate)))continue;
  matches.push({id,localized:plain(e.labels?.es?.value||e.labels?.en?.value||identity.name),year:identity.year&&years.includes(identity.year)?identity.year:years[0]||null,summary:'',summaryLanguage:'',wikidata:true,posterName:claim(e,'P3383').find(v=>typeof v==='string')||''});
 }
 return matches;
}
async function commonsPoster(name,opts){
 if(!name||name.length>220)return '';
 const r=await json(url('https://commons.wikimedia.org/w/api.php',{action:'query',titles:'File:'+name,prop:'imageinfo',iiprop:'url',iiurlwidth:'600'}),opts);
 const info=Object.values(r?.query?.pages||{})[0]?.imageinfo?.[0];return safeMovieImage(info?.thumburl||info?.url);
}
const genres={'action':'Acción','adventure':'Aventura','animation':'Animación','comedy':'Comedia','crime':'Crimen','documentary':'Documental','drama':'Drama','family':'Familiar','fantasy':'Fantasía','history':'Historia','horror':'Terror','music':'Música','musical':'Musical','mystery':'Misterio','romance':'Romance','sci-fi':'Ciencia ficción','science fiction':'Ciencia ficción','sport':'Deporte','thriller':'Suspenso','war':'Bélica','western':'Western'};
const arr=v=>(Array.isArray(v)?v:typeof v==='string'?v.split(','):[]).map(x=>plain(typeof x==='string'?x:x?.name)).filter(Boolean).slice(0,12);
// Optional private Drive metadata. The app never publishes these entries or sends their file IDs to external providers.
export function localMovieMetadata(record){
 if(!record||typeof record!=='object'||!IMDB.test(record.id||'')||!safeMovieImage(record.poster)||typeof record.title!=='string'||!record.title.trim())return null;
 const id=record.id.toLowerCase(),year=Number(record.year),runtime=Number(record.runtime);
 const text=(v,n)=>typeof v==='string'?plain(v).slice(0,n):'';
 return {id,title:text(record.title,160),originalTitle:text(record.originalTitle||record.title,160),year:year>=1880&&year<=2100?year:null,poster:safeMovieImage(record.poster),posterAlternates:(Array.isArray(record.posterAlternates)?record.posterAlternates:[]).map(safeMovieImage).filter(Boolean).slice(0,3),backdrop:safeMovieImage(record.backdrop),summary:text(record.summary,900),summaryLanguage:record.summaryLanguage==='en'?'en':'es',genres:arr(record.genres),runtime:runtime>0&&runtime<=1000?runtime:null,rating:null,director:arr(record.director),cast:arr(record.cast),country:arr(record.country),wiki:'',link:'https://www.imdb.com/title/'+id+'/',private:true};
}
export async function fetchMovieMetadata(raw,{override='',fetcher=fetch,signal}={}){
 const opts={fetcher,signal},identity=movieIdentity(override||raw),provided=explicitId(override||raw);
 if(!provided&&(!identity.name||identity.name.length>160||/https?:|[\\/]/i.test(identity.name)))return null;
 let selected;
 if(provided)selected={id:provided};
 else{
  const [direct,localized]=await Promise.all([searchCinema(identity,opts),searchWiki(identity,opts)]);
  const choices=new Map();
  const add=matches=>{for(const match of matches){const prev=choices.get(match.id)||{};choices.set(match.id,{...prev,...match,localized:prev.localized||match.localized,summary:prev.summary||match.summary,summaryLanguage:prev.summary?prev.summaryLanguage:match.summaryLanguage,poster:prev.poster||match.poster,wiki:prev.wiki||match.wiki,pageid:prev.pageid||match.pageid,lang:prev.lang||match.lang});}};
  add(direct);add(localized);
  // English articles can identify films and international shorts that have no Spanish article.
  if(!choices.size||choices.size===1&&!Array.from(choices.values()).some(m=>m.poster))add(await searchWiki(identity,opts,'en'));
  if(!choices.size)add(await searchWikidata(identity,opts));
  if(choices.size!==1)return null;
  selected=choices.values().next().value;
 }
 if(signal?.aborted)return null;
 const data=await json(API+'/meta/movie/'+encodeURIComponent(selected.id)+'.json',opts),detail=data?.meta;
 if(detail&&(!valid(detail)||(detail.id||detail.imdb_id)!==selected.id))return null;
 const m=detail||selected.seed;
 if(!m&&!selected.wiki&&!selected.wikidata)return null;
 const year=yr(m)||selected.year||null;
 if(!provided&&identity.year&&year&&year!==identity.year&&!same(m?.name,identity.alternate))return null;
 let summary=selected.summary||plain(m?.description).slice(0,900),summaryLanguage=selected.summary?(selected.summaryLanguage||'es'):summary?'en':'';
 if(selected.pageid){
  const wp=await json(url(selected.lang==='en'?WIKI_EN:WIKI,{action:'query',pageids:selected.pageid,prop:'extracts',explaintext:'1',exsectionformat:'wiki',exchars:'10000'}),opts);
  const extract=Object.values(wp?.query?.pages||{})[0]?.extract||'';
  const plot=extract.match(/(?:^|\n)==\s*(?:sinopsis|argumento|trama|resumen|plot|synopsis)\s*==\s*\n([\s\S]*?)(?=\n==|$)/i)?.[1];
  if(plot){summary=plain(plot).slice(0,900);summaryLanguage=selected.lang||'es';}
 }
 const title=selected.localized||plain(m?.name)||identity.name;
 const runtime=Number.parseInt(String(m?.runtime||''),10),rating=Number(m?.imdbRating);
 const commons=selected.posterName&&!selected.poster?await commonsPoster(selected.posterName,opts):'';
 const posters=[...new Set([safeMovieImage(m?.poster),safeMovieImage(selected.poster),commons,'https://images.metahub.space/poster/medium/'+selected.id+'/img'].filter(Boolean))];
 return {id:selected.id,title,originalTitle:plain(m?.name)||title,year,poster:posters[0],posterAlternates:posters.slice(1),backdrop:safeMovieImage(m?.background),summary,summaryLanguage,genres:arr(m?.genres||m?.genre).map(g=>genres[g.toLowerCase()]||g),runtime:Number.isFinite(runtime)&&runtime>0?runtime:null,rating:Number.isFinite(rating)&&rating>0&&rating<=10?rating:null,director:arr(m?.director),cast:arr(m?.cast),country:arr(m?.country),wiki:selected.wiki||'',link:'https://www.imdb.com/title/'+selected.id+'/'};
}


// The manual lookup intentionally offers candidates instead of guessing a match.
// Only the user's explicit selection can override the automatic title match.
function candidateMeta(source){
 if(!source||!IMDB.test(source.id||'')||!plain(source.title))return null;
 const id=source.id.toLowerCase(),title=plain(source.title).slice(0,160),year=yr(source);
 const posters=[...new Set([source.poster,...(Array.isArray(source.posterAlternates)?source.posterAlternates:[]),'https://images.metahub.space/poster/medium/'+id+'/img'].map(safeMovieImage).filter(Boolean))];
 return {id,title,originalTitle:plain(source.originalTitle||title).slice(0,160),year,poster:posters[0]||'',posterAlternates:posters.slice(1,4),backdrop:safeMovieImage(source.backdrop),summary:plain(source.summary).slice(0,900),summaryLanguage:source.summaryLanguage==='es'?'es':source.summary?'en':'',genres:arr(source.genres),runtime:Number(source.runtime)>0&&Number(source.runtime)<=1000?Number(source.runtime):null,rating:Number(source.rating)>0&&Number(source.rating)<=10?Number(source.rating):null,director:arr(source.director),cast:arr(source.cast),country:arr(source.country),wiki:/^https:\/\/(?:es|en)\.wikipedia\.org\/\?curid=\d+$/.test(source.wiki||'')?source.wiki:'',link:'https://www.imdb.com/title/'+id+'/'};
}
export async function searchMovieCandidates(raw,{fetcher=fetch,signal}={}){
 const opts={fetcher,signal},identity=movieIdentity(raw),provided=explicitId(raw);
 if(provided){const found=await fetchMovieMetadata('',{override:provided,...opts});return found?[candidateMeta(found)].filter(Boolean):[];}
 if(!identity.name||identity.name.length>160||/https?:|[\\/]/i.test(identity.name))return [];
 // "Example 2" often isn't the official title. Search the franchise as well,
 // including when a year was supplied, but never automatically select a sequel.
 const base=identity.name.replace(/\s+(?:(?:parte|part|capítulo|chapter)\s+)?(?:[2-9]|[1-9]\d|II|III|IV|V|VI|VII|VIII|IX|X)$/i,'').trim();
 const terms=[...new Set([identity.name,base].filter(Boolean))];
 const queries=await Promise.all(terms.map(term=>json(API+'/catalog/movie/top/search='+encodeURIComponent(term)+'.json',opts)));
 if(signal?.aborted)return [];
 const options=new Map();
 const add=c=>{const normalized=candidateMeta(c);if(normalized&&!options.has(normalized.id))options.set(normalized.id,normalized);};
 for(const q of queries)for(const m of (Array.isArray(q?.metas)?q.metas.slice(0,32):[]))if(valid(m))add({id:m.id||m.imdb_id,title:m.name,year:yr(m),poster:m.poster,backdrop:m.background,summary:m.description,summaryLanguage:'en',genres:arr(m.genres||m.genre).map(g=>genres[g.toLowerCase()]||g),runtime:Number.parseInt(String(m.runtime||''),10),rating:m.imdbRating,director:m.director,cast:m.cast,country:m.country});
 // Exact foreign titles and independent films may be absent from the catalog.
 if(![...options.values()].some(m=>same(m.title,identity.name)||norm(m.title).startsWith(norm(base)))){
  const matches=await Promise.all([searchWiki(identity,opts,'es'),searchWiki(identity,opts,'en'),searchWikidata(identity,opts)]);
  for(const rows of matches)for(const m of rows){
   const poster=m.poster||((m.posterName&&!signal?.aborted)?await commonsPoster(m.posterName,opts):'');
   add({...m,title:m.localized||identity.name,poster});
  }
 }
 if(signal?.aborted)return [];
 const rank=m=>(identity.year&&m.year===identity.year?20:0)+(same(m.title,identity.name)?10:0)+(norm(m.title).startsWith(norm(base))?4:0);
 return [...options.values()].sort((a,b)=>rank(b)-rank(a)).slice(0,12);
}
export async function selectMovieCandidate(candidate,{fetcher=fetch,signal}={}){
 const seed=candidateMeta(candidate);if(!seed||signal?.aborted)return null;
 const detailed=await fetchMovieMetadata('',{override:seed.id,fetcher,signal});
 if(signal?.aborted)return null;
 if(!detailed)return seed;
 return {...seed,...detailed,poster:safeMovieImage(detailed.poster)||seed.poster,posterAlternates:[...new Set([...movieCandidatePosters(detailed),...movieCandidatePosters(seed)])].filter(url=>url!==(safeMovieImage(detailed.poster)||seed.poster)).slice(0,3)};
}
function movieCandidatePosters(m){return [m.poster,...(m.posterAlternates||[])].map(safeMovieImage).filter(Boolean);}
