// Film metadata only. Do not send Drive identifiers, OAuth credentials, or paths.
import {norm} from './library.js';
const API='https://v3-cinemeta.strem.io',WIKI='https://es.wikipedia.org/w/api.php',WIKI_EN='https://en.wikipedia.org/w/api.php',DATA='https://www.wikidata.org/w/api.php';
const IMDB=/^tt\d{5,12}$/i;
const imageHosts=new Set(['pics.filmaffinity.com','images.metahub.space','image.tmdb.org','m.media-amazon.com','ia.media-imdb.com','images-na.ssl-images-amazon.com','upload.wikimedia.org']);
const plain=s=>String(s||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
export function safeMovieImage(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&imageHosts.has(u.hostname)?u.href:'';}catch{return '';}}
export function safeMovieLink(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['imdb.com','www.imdb.com','m.imdb.com'].includes(u.hostname)&&/^\/title\/tt\d{5,12}\/?$/.test(u.pathname)?u.origin+u.pathname:'';}catch{return '';}}
export function tmdbMovieId(raw){
 const value=String(raw||'').trim(),short=/^tmdb:\s*([1-9]\d{0,8})$/i.exec(value);if(short)return short[1];
 try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port||!['themoviedb.org','www.themoviedb.org'].includes(u.hostname))return '';return /^\/movie\/([1-9]\d{0,8})(?:-[^/]+)?\/?$/.exec(u.pathname)?.[1]||'';}catch{return '';}
}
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
const titleKey=s=>norm(s).replace(/^(?:the|el|la|los|las|a|an)\s+/,'');
const looseSame=(a,b)=>!!a&&!!b&&titleKey(a)===titleKey(b);
const withoutArticle=s=>String(s||'').replace(/^(?:the|el|la|los|las|a|an)\s+/i,'').trim();
// Ignore withdrawn/deprecated external identifiers rather than linking an older or merged entry.
const claim=(e,p)=>(e?.claims?.[p]||[]).filter(c=>c.rank!=='deprecated').sort((a,b)=>Number(b.rank==='preferred')-Number(a.rank==='preferred')).map(c=>c.mainsnak?.datavalue?.value).filter(v=>v!=null);
const tmdbIds=e=>claim(e,'P4947').filter(v=>typeof v==='string'&&/^[1-9]\d{0,8}$/.test(v));
const filmTmdb=e=>tmdbIds(e)[0]||'';
const isMovieIndexedOVA=e=>claim(e,'P31').some(v=>['Q220898','Q113687694'].includes(v?.id))&&!!filmTmdb(e)&&claim(e,'P345').some(v=>typeof v==='string'&&IMDB.test(v));
const filmEntity=e=>{
 const desc=Object.values(e?.descriptions||{}).map(d=>d.value).join(' '),types=claim(e,'P31').map(v=>v?.id);
 // Some two-part OVAs are indexed by TMDB as a single movie, even though Wikidata labels them a series.
 // Accept only this specific audiovisual class with active IMDb AND TMDB movie IDs; ordinary series still fail.
 if(isMovieIndexedOVA(e))return true;
 return (types.some(t=>['Q11424','Q24862','Q202866','Q506240','Q20650540'].includes(t))||/\b(?:película|pelicula|film|movie|cortometraje)\b/i.test(desc))&&!/serie de televisión|television series|episodio|episode/i.test(desc);
};
const yearClaim=e=>{const years=claim(e,'P577').map(v=>Number(v?.time?.match(/\+(\d{4})-/)?.[1])).filter(Boolean);return years.length||!isMovieIndexedOVA(e)?years:claim(e,'P580').map(v=>Number(v?.time?.match(/\+(\d{4})-/)?.[1])).filter(Boolean);};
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
async function searchWiki(identity,opts,lang='es',manual=false){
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
  if(!id||!filmEntity(e))continue;
  const labels=[page.title.replace(/\s*\([^)]*\)\s*$/,''),...Object.values(e?.labels||{}).map(x=>x.value),...Object.values(e?.aliases||{}).flat().map(x=>x.value)];
  const years=yearClaim(e);
  if(identity.year&&years.length&&!years.includes(identity.year)&&!labels.some(x=>same(x,identity.alternate)))continue;
  if(!labels.some(x=>(manual?looseSame:same)(x,identity.name)||same(x,identity.alternate)))continue;
  matches.push({id,tmdbId:filmTmdb(e),originalTitle:plain(e.labels?.en?.value||page.title.replace(/\s*\([^)]*\)\s*$/,'')),localized:plain(page.title.replace(/\s*\([^)]*\)\s*$/,'')),titleLanguage:lang,year:identity.year&&years.includes(identity.year)?identity.year:years[0]||null,summary:plain(page.extract).slice(0,650),summaryLanguage:lang,poster:safeMovieImage(page.thumbnail?.source),wiki:'https://'+lang+'.wikipedia.org/?curid='+page.pageid,pageid:page.pageid,lang});
 }
 return matches;
}
async function searchWikidata(identity,opts,lang='en',manual=false){
 const q=await json(url(DATA,{action:'wbsearchentities',search:identity.name,language:lang,uselang:lang,limit:'12'}),opts);
 const ids=(q?.search||[]).map(x=>x.id).filter(id=>/^Q\d+$/.test(id));if(!ids.length)return [];
 const result=await json(url(DATA,{action:'wbgetentities',ids:ids.join('|'),props:'claims|labels|aliases|descriptions',languages:'es|en'}),opts);
 const matches=[];
 for(const e of Object.values(result?.entities||{})){
  const id=claim(e,'P345').find(v=>typeof v==='string'&&IMDB.test(v)),years=yearClaim(e);
  if(!id||!filmEntity(e))continue;
  const labels=[...Object.values(e.labels||{}).map(x=>x.value),...Object.values(e.aliases||{}).flat().map(x=>x.value)];
  if(!labels.some(x=>(manual?looseSame:same)(x,identity.name)||same(x,identity.alternate)))continue;
  if(identity.year&&!years.includes(identity.year)&&!labels.some(x=>same(x,identity.alternate)))continue;
  matches.push({id,tmdbId:filmTmdb(e),originalTitle:plain(e.labels?.en?.value||identity.name),localized:plain(e.labels?.es?.value||e.labels?.en?.value||identity.name),titleLanguage:e.labels?.es?.value?'es':'en',year:identity.year&&years.includes(identity.year)?identity.year:years[0]||null,summary:'',summaryLanguage:'',wikidata:true,posterName:claim(e,'P3383').find(v=>typeof v==='string')||''});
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
  const add=matches=>{for(const match of matches){const prev=choices.get(match.id)||{};choices.set(match.id,{...prev,...match,localized:prev.localized||match.localized,titleLanguage:prev.localized?prev.titleLanguage:match.titleLanguage,summary:prev.summary||match.summary,summaryLanguage:prev.summary?prev.summaryLanguage:match.summaryLanguage,poster:prev.poster||match.poster,wiki:prev.wiki||match.wiki,pageid:prev.pageid||match.pageid,lang:prev.lang||match.lang});}};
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
 return {id:selected.id,title,titleLanguage:selected.localized?(selected.titleLanguage||'es'):'en',originalTitle:plain(m?.name)||title,year,poster:posters[0],posterAlternates:posters.slice(1),backdrop:safeMovieImage(m?.background),summary,summaryLanguage,genres:arr(m?.genres||m?.genre).map(g=>genres[g.toLowerCase()]||g),runtime:Number.isFinite(runtime)&&runtime>0?runtime:null,rating:Number.isFinite(rating)&&rating>0&&rating<=10?rating:null,director:arr(m?.director),cast:arr(m?.cast),country:arr(m?.country),wiki:selected.wiki||'',link:'https://www.imdb.com/title/'+selected.id+'/'};
}


// Manual search deliberately separates identity from the local Drive file.
// An explicit year is a filter, not just a preference; another year's film is never offered as that result.
function candidateMeta(source){
 if(!source||!IMDB.test(source.id||'')||!plain(source.title))return null;
 const id=source.id.toLowerCase(),title=plain(source.title).slice(0,160),year=yr(source);
 const posters=[...new Set([source.poster,...(Array.isArray(source.posterAlternates)?source.posterAlternates:[]),'https://images.metahub.space/poster/medium/'+id+'/img'].map(safeMovieImage).filter(Boolean))];
 const tmdbId=/^[1-9]\d{0,8}$/.test(source.tmdbId||'')?String(source.tmdbId):'';
 const sources=(Array.isArray(source.sources)?source.sources:[]).filter(x=>['Cinemeta','Wikipedia','Wikidata'].includes(x));
 return {id,title,titleLanguage:source.titleLanguage==='es'?'es':source.titleLanguage==='en'?'en':'',originalTitle:plain(source.originalTitle||title).slice(0,160),year,poster:posters[0]||'',posterAlternates:posters.slice(1,4),backdrop:safeMovieImage(source.backdrop),summary:plain(source.summary).slice(0,900),summaryLanguage:source.summaryLanguage==='es'?'es':source.summary?'en':'',genres:arr(source.genres),runtime:Number(source.runtime)>0&&Number(source.runtime)<=1000?Number(source.runtime):null,rating:Number(source.rating)>0&&Number(source.rating)<=10?Number(source.rating):null,director:arr(source.director),cast:arr(source.cast),country:arr(source.country),wiki:/^https:\/\/(?:es|en)\.wikipedia\.org\/\?curid=\d+$/.test(source.wiki||'')?source.wiki:'',tmdbId,sources:[...new Set(sources)],link:'https://www.imdb.com/title/'+id+'/'};
}
function movieCandidatePosters(m){return [m.poster,...(m.posterAlternates||[])].map(safeMovieImage).filter(Boolean);}
function mergeCandidate(first,second,{preferIdentity=false,preferPoster=false}={}){
 if(!first)return second;if(!second)return first;
 const identity=preferIdentity?first:second,other=preferIdentity?second:first;
 const titleSource=first.titleLanguage==='es'?first:second.titleLanguage==='es'?second:identity;
 const summary=first.summaryLanguage==='es'&&first.summary?first:second.summaryLanguage==='es'&&second.summary?second:second.summary?second:first;
 const images=[...new Set([...(preferPoster?movieCandidatePosters(first):movieCandidatePosters(second)),...(preferPoster?movieCandidatePosters(second):movieCandidatePosters(first))])];
 // Keep real artwork ahead of generic IMDb-based fallback URLs.
 const ordered=images.sort((a,b)=>Number(a.includes('images.metahub.space/'))-Number(b.includes('images.metahub.space/')));
 return candidateMeta({...first,...second,title:titleSource.title||identity.title||other.title,titleLanguage:titleSource.titleLanguage,originalTitle:identity.originalTitle||other.originalTitle,year:identity.year||other.year,poster:ordered[0],posterAlternates:ordered.slice(1),backdrop:second.backdrop||first.backdrop,summary:summary.summary,summaryLanguage:summary.summaryLanguage,genres:second.genres?.length?second.genres:first.genres,runtime:second.runtime||first.runtime,rating:second.rating||first.rating,director:second.director?.length?second.director:first.director,cast:second.cast?.length?second.cast:first.cast,country:second.country?.length?second.country:first.country,wiki:summary.wiki||second.wiki||first.wiki,tmdbId:second.tmdbId||first.tmdbId,sources:[...(first.sources||[]),...(second.sources||[])]});
}
function cinemaCandidate(m){
 return candidateMeta({id:m.id||m.imdb_id,title:m.name,titleLanguage:'en',year:yr(m),poster:m.poster,backdrop:m.background,summary:m.description,summaryLanguage:'en',genres:arr(m.genres||m.genre).map(g=>genres[g.toLowerCase()]||g),runtime:Number.parseInt(String(m.runtime||''),10),rating:m.imdbRating,director:m.director,cast:m.cast,country:m.country,sources:['Cinemeta']});
}
async function wikiFromEntity(e,lang,opts){
 const title=e.sitelinks?.[lang+'wiki']?.title;if(!title||title.length>220)return null;
 const r=await json(url(lang==='es'?WIKI:WIKI_EN,{action:'query',titles:title,redirects:'1',prop:'extracts|pageimages|pageprops',exintro:'1',explaintext:'1',piprop:'thumbnail',pithumbsize:'600',pilicense:'any'}),opts);
 const p=Object.values(r?.query?.pages||{}).find(p=>Number.isInteger(p.pageid)&&p.pageid>0);
 if(!p||p.pageprops?.wikibase_item&&p.pageprops.wikibase_item!==e.id)return null;
 return {title:plain(p.title).replace(/\s*\([^)]*\)\s*$/,''),summary:plain(p.extract).slice(0,900),summaryLanguage:lang,poster:safeMovieImage(p.thumbnail?.source),wiki:'https://'+lang+'.wikipedia.org/?curid='+p.pageid};
}
// Wikidata indexes external movie identifiers. This resolves TMDB links without an API key,
// and gives an independent IMDb-ID path when Cinemeta details are unavailable.
async function verifiedFilmEntity(property,id,opts){
 if(!(property==='P345'&&IMDB.test(id)||property==='P4947'&&/^[1-9]\d{0,8}$/.test(id)))return null;
 const r=await json(url(DATA,{action:'query',list:'search',srsearch:'haswbstatement:'+property+'='+id,srnamespace:'0',srlimit:'8'}),opts);
 const ids=[...new Set((r?.query?.search||[]).map(p=>p.title).filter(x=>/^Q\d+$/.test(x)))];if(!ids.length||opts.signal?.aborted)return null;
 const data=await json(url(DATA,{action:'wbgetentities',ids:ids.join('|'),props:'claims|labels|aliases|descriptions|sitelinks',languages:'es|en',sitefilter:'eswiki|enwiki'}),opts);
 const matches=Object.values(data?.entities||{}).filter(e=>filmEntity(e)&&claim(e,property).includes(id)&&claim(e,'P345').some(v=>typeof v==='string'&&IMDB.test(v)));
 // Avoid a false match when an external identifier appears on multiple Wikidata items.
 return matches.length===1?matches[0]:null;
}
async function publicFilmById(property,id,opts){
 const e=await verifiedFilmEntity(property,id,opts);if(!e?.id)return [];
 const imdb=property==='P345'?id:claim(e,'P345').find(v=>typeof v==='string'&&IMDB.test(v)),years=yearClaim(e).sort((a,b)=>a-b);
 const [es,en,commons]=await Promise.all([wikiFromEntity(e,'es',opts),wikiFromEntity(e,'en',opts),commonsPoster(claim(e,'P3383').find(v=>typeof v==='string'),opts)]);
 if(opts.signal?.aborted)return [];
 const synopsis=es?.summary?es:en,posters=[es?.poster,en?.poster,commons].filter(Boolean);
 return [candidateMeta({id:imdb,tmdbId:property==='P4947'?id:filmTmdb(e),title:es?.title||plain(e.labels?.es?.value)||en?.title||plain(e.labels?.en?.value),titleLanguage:es?.title||e.labels?.es?.value?'es':'en',originalTitle:plain(e.labels?.en?.value)||en?.title,year:years[0]||null,poster:posters[0],posterAlternates:posters.slice(1),summary:synopsis?.summary,summaryLanguage:synopsis?.summaryLanguage,wiki:synopsis?.wiki||es?.wiki||en?.wiki,sources:['Wikidata',...(es||en?['Wikipedia']:[])]})].filter(Boolean);
}
export async function searchMovieCandidates(raw,{fetcher=fetch,signal}={}){
 const opts={fetcher,signal},identity=movieIdentity(raw),provided=explicitId(raw),tmdb=tmdbMovieId(raw);
 if(tmdb||provided){
  const wikidata=publicFilmById(tmdb?'P4947':'P345',tmdb||provided,opts);
  const cinema=provided?fetchMovieMetadata('',{override:provided,...opts}):Promise.resolve(null);
  const [matches,film]=await Promise.all([wikidata,cinema]);
  if(signal?.aborted)return [];
  const publicMatch=matches[0],id=publicMatch?.id||provided;
  const detailed=film||(tmdb&&id?await fetchMovieMetadata('',{override:id,...opts}):null);
  if(signal?.aborted)return [];
  const rich=detailed&&candidateMeta({...detailed,sources:['Cinemeta']});
  // The verified cross-reference supplies the release year; Cinemeta may use later dubbing dates.
  const merged=mergeCandidate(publicMatch,rich,{preferIdentity:!!publicMatch,preferPoster:!!publicMatch});
  return merged?[merged]:[];
 }
 if(!identity.name||identity.name.length>160||/https?:|[\\/]/i.test(identity.name))return [];
 const base=withoutArticle(identity.name.replace(/\s+(?:(?:parte|part|capítulo|chapter)\s+)?(?:[2-9]|[1-9]\d|II|III|IV|V|VI|VII|VIII|IX|X)$/i,'').trim());
 const terms=[...new Set([identity.name,withoutArticle(identity.name),base].filter(Boolean))];
 const wikiIdentity={...identity,name:withoutArticle(identity.name)};
 // Sources run independently. A result from 1977 must not suppress a search for the 2021 film.
 const [queries,matches]=await Promise.all([
  Promise.all(terms.map(term=>json(API+'/catalog/movie/top/search='+encodeURIComponent(term)+'.json',opts))),
  Promise.all([searchWiki(wikiIdentity,opts,'es',true),searchWiki(wikiIdentity,opts,'en',true),searchWikidata(wikiIdentity,opts,'es',true),searchWikidata(wikiIdentity,opts,'en',true)])
 ]);
 if(signal?.aborted)return [];
 const options=new Map();
 const add=m=>{if(!m)return;const existing=options.get(m.id);options.set(m.id,mergeCandidate(existing,m,{preferIdentity:false,preferPoster:false}));};
 for(const q of queries)for(const m of (Array.isArray(q?.metas)?q.metas.slice(0,32):[]))if(valid(m))add(cinemaCandidate(m));
 for(const rows of matches)for(const m of rows){
  const poster=m.poster||((m.posterName&&!signal?.aborted)?await commonsPoster(m.posterName,opts):'');
  add(candidateMeta({...m,title:m.localized||identity.name,poster,sources:m.wiki?['Wikipedia','Wikidata']:['Wikidata']}));
 }
 if(signal?.aborted)return [];
 const rank=m=>(looseSame(m.title,identity.name)||looseSame(m.originalTitle,identity.name)?10:0)+(titleKey(m.title).startsWith(titleKey(base))||titleKey(m.originalTitle).startsWith(titleKey(base))?4:0);
 return [...options.values()].filter(m=>!identity.year||m.year===identity.year).sort((a,b)=>rank(b)-rank(a)).slice(0,12);
}
export async function selectMovieCandidate(candidate,{fetcher=fetch,signal}={}){
 const seed=candidateMeta(candidate);if(!seed||signal?.aborted)return null;
 const detailed=await fetchMovieMetadata('',{override:seed.id,fetcher,signal});
 if(signal?.aborted)return null;
 if(!detailed)return seed;
 // Never replace the user's chosen title/year/artwork with a conflicting detail response.
 return mergeCandidate(seed,candidateMeta({...detailed,sources:['Cinemeta']}),{preferIdentity:true,preferPoster:true});
}

// Existing fiches are refreshed by their public IMDb identity, not by guessing a translated title.
// This changes text only; selected artwork, release year, file binding and manual choice are preserved.
export function needsMovieSpanish(m,now=Date.now()){
 return !!(m&&!m.private&&IMDB.test(m.id||'')&&(m.titleLanguage!=='es'||m.summaryLanguage!=='es'||!m.summary)&&(!m.spanishCheckedAt||now-m.spanishCheckedAt>=86400000));
}
export async function localizeMovieMetadata(m,{fetcher=fetch,signal}={}){
 if(!needsMovieSpanish(m)||signal?.aborted)return m;
 const opts={fetcher,signal},e=await verifiedFilmEntity('P345',m.id,opts);
 if(signal?.aborted)return m;
 const updated={...m,spanishCheckedAt:Date.now()};
 if(!e?.id)return updated;
 const spanishTitle=plain(e.labels?.es?.value);
 const es=await wikiFromEntity(e,'es',opts);
 if(signal?.aborted)return m;
 // Article/title labels in Spanish are valid even when the official title remains in English.
 const title=spanishTitle||es?.title;
 if(title){updated.title=title.slice(0,160);updated.titleLanguage='es';}
 if(es?.summary&&(!m.summary||m.summaryLanguage!=='es')){
  updated.summary=es.summary;updated.summaryLanguage='es';updated.wiki=es.wiki;
 }
 return updated;
}
