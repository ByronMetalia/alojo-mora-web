// Film metadata only. Do not send Drive identifiers, OAuth credentials, or paths.
import {norm} from './library.js';
const API='https://v3-cinemeta.strem.io',WIKI='https://es.wikipedia.org/w/api.php',DATA='https://www.wikidata.org/w/api.php';
const IMDB=/^tt\d{5,12}$/i;
const imageHosts=new Set(['images.metahub.space','image.tmdb.org','m.media-amazon.com','ia.media-imdb.com','images-na.ssl-images-amazon.com','upload.wikimedia.org']);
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
async function searchSpanish(identity,opts){
 const q=await json(url(WIKI,{action:'query',list:'search',srsearch:'"'+identity.name+'" película'+(identity.year?' '+identity.year:''),srnamespace:'0',srlimit:'5'}),opts);
 const ids=(q?.query?.search||[]).map(p=>p.pageid).filter(Number.isInteger);
 if(!ids.length)return [];
 const p=await json(url(WIKI,{action:'query',pageids:ids.join('|'),prop:'pageprops|extracts',ppprop:'wikibase_item',exintro:'1',explaintext:'1',exsentences:'3'}),opts);
 const pages=Object.values(p?.query?.pages||{}).filter(p=>/^Q\d+$/.test(p.pageprops?.wikibase_item||''));
 if(!pages.length)return [];
 const entities=await json(url(DATA,{action:'wbgetentities',ids:pages.map(p=>p.pageprops.wikibase_item).join('|'),props:'claims|labels|aliases|descriptions',languages:'es|en'}),opts);
 const matches=[];
 for(const page of pages){
  const e=entities?.entities?.[page.pageprops.wikibase_item],id=claim(e,'P345').find(v=>typeof v==='string'&&IMDB.test(v));
  const desc=Object.values(e?.descriptions||{}).map(d=>d.value).join(' '),type=claim(e,'P31').map(v=>v?.id);
  if(!id||!(type.includes('Q11424')||/\b(?:película|pelicula|film|movie)\b/i.test(desc))||/serie de televisión|television series|episodio|episode/i.test(desc))continue;
  const labels=[page.title.replace(/\s*\([^)]*\)\s*$/,''),...Object.values(e?.labels||{}).map(x=>x.value),...Object.values(e?.aliases||{}).flat().map(x=>x.value)];
  const years=yearClaim(e);
  if(identity.year&&years.length&&!years.includes(identity.year)&&!labels.some(x=>same(x,identity.alternate)))continue;
  if(!labels.some(x=>same(x,identity.name)||same(x,identity.alternate)))continue;
  matches.push({id,localized:plain(page.title.replace(/\s*\([^)]*\)\s*$/,'')),year:identity.year&&years.includes(identity.year)?identity.year:years[0]||null,summary:plain(page.extract).slice(0,650),wiki:'https://es.wikipedia.org/?curid='+page.pageid,pageid:page.pageid});
 }
 return matches;
}
const genres={'action':'Acción','adventure':'Aventura','animation':'Animación','comedy':'Comedia','crime':'Crimen','documentary':'Documental','drama':'Drama','family':'Familiar','fantasy':'Fantasía','history':'Historia','horror':'Terror','music':'Música','musical':'Musical','mystery':'Misterio','romance':'Romance','sci-fi':'Ciencia ficción','science fiction':'Ciencia ficción','sport':'Deporte','thriller':'Suspenso','war':'Bélica','western':'Western'};
const arr=v=>(Array.isArray(v)?v:typeof v==='string'?v.split(','):[]).map(x=>plain(typeof x==='string'?x:x?.name)).filter(Boolean).slice(0,12);
export async function fetchMovieMetadata(raw,{override='',fetcher=fetch,signal}={}){
 const opts={fetcher,signal},identity=movieIdentity(override||raw),provided=explicitId(override||raw);
 if(!provided&&(!identity.name||identity.name.length>160||/https?:|[\\/]/i.test(identity.name)))return null;
 let selected;
 if(provided)selected={id:provided};
 else{
  const [direct,localized]=await Promise.all([searchCinema(identity,opts),searchSpanish(identity,opts)]);
  const choices=new Map();
  for(const match of [...direct,...localized])choices.set(match.id,{...choices.get(match.id),...match});
  if(choices.size!==1)return null;
  selected=choices.values().next().value;
 }
 if(signal?.aborted)return null;
 const data=await json(API+'/meta/movie/'+encodeURIComponent(selected.id)+'.json',opts),detail=data?.meta;
 if(detail&&(!valid(detail)||(detail.id||detail.imdb_id)!==selected.id))return null;
 const m=detail||selected.seed;
 if(!m&&!selected.wiki)return null;
 const year=yr(m)||selected.year||null;
 if(!provided&&identity.year&&year&&year!==identity.year&&!same(m?.name,identity.alternate))return null;
 let summary=selected.summary||plain(m?.description).slice(0,900),summaryLanguage=selected.summary?'es':summary?'en':'';
 if(selected.pageid){
  const wp=await json(url(WIKI,{action:'query',pageids:selected.pageid,prop:'extracts',explaintext:'1',exsectionformat:'wiki',exchars:'10000'}),opts);
  const extract=Object.values(wp?.query?.pages||{})[0]?.extract||'';
  const plot=extract.match(/(?:^|\n)==\s*(?:sinopsis|argumento|trama|resumen)\s*==\s*\n([\s\S]*?)(?=\n==|$)/i)?.[1];
  if(plot){summary=plain(plot).slice(0,900);summaryLanguage='es';}
 }
 const title=selected.localized||plain(m?.name)||identity.name;
 const runtime=Number.parseInt(String(m?.runtime||''),10),rating=Number(m?.imdbRating);
 return {id:selected.id,title,originalTitle:plain(m?.name)||title,year,poster:safeMovieImage(m?.poster)||'https://images.metahub.space/poster/medium/'+selected.id+'/img',backdrop:safeMovieImage(m?.background),summary,summaryLanguage,genres:arr(m?.genres||m?.genre).map(g=>genres[g.toLowerCase()]||g),runtime:Number.isFinite(runtime)&&runtime>0?runtime:null,rating:Number.isFinite(rating)&&rating>0&&rating<=10?rating:null,director:arr(m?.director),cast:arr(m?.cast),country:arr(m?.country),wiki:selected.wiki||'',link:'https://www.imdb.com/title/'+selected.id+'/'};
}
