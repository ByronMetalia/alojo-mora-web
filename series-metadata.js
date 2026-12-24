// Public show metadata only. Never send Drive IDs, OAuth tokens, account details or filenames.
import {norm} from './library.js';
const TV='https://api.tvmaze.com',WIKI='https://es.wikipedia.org/w/api.php',DATA='https://www.wikidata.org/w/api.php';
export function seriesIdentity(raw){
 const value=String(raw||'').replace(/_/g,' ').replace(/\s+(?:completa?|complete|todas las temporadas)\s*$/i,'').trim();
 const match=value.match(/\s*[([]((?:19|20)\d{2})[)\]]\s*$/)||value.match(/\s+((?:19|20)\d{2})$/);
 return {name:(match?value.slice(0,match.index):value).trim(),year:match?Number(match[1]):null};
}
const plain=s=>String(s||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&#39;|&apos;/gi,"'").replace(/&quot;/gi,'"').replace(/\s+/g,' ').trim();
export function safeSeriesImage(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['static.tvmaze.com','images.tvmaze.com','image.tmdb.org'].includes(u.hostname)?u.href:'';}catch{return '';}}
export function safeSeriesLink(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&((['www.tvmaze.com','tvmaze.com'].includes(u.hostname)&&/^\/shows\/\d+(?:\/|$)/.test(u.pathname))||(['www.themoviedb.org','themoviedb.org'].includes(u.hostname)&&/^\/tv\/[1-9]\d{0,8}\/?$/.test(u.pathname)))?u.href:'';}catch{return '';}}
function dateYear(show){return Number(String(show?.premiered||'').slice(0,4))||null;}
function correctYear(show,year){return !year||dateYear(show)===year;}
export function exactShowMatches(candidates,name,year){const target=norm(name);return candidates.map(c=>c.show||c).filter(s=>norm(s.name)===target&&correctYear(s,year));}
function wikiURL(base,params){const u=new URL(base);for(const [k,v] of Object.entries({format:'json',origin:'*',...params}))u.searchParams.set(k,v);return u.href;}
async function readJson(url,{fetcher=fetch,signal}={}){
 const ctrl=new AbortController(),cancel=()=>ctrl.abort();if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});const timer=setTimeout(cancel,7500);
 try{const r=await fetcher(url,{signal:ctrl.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'default'});if(r.status===404)return null;if(!r.ok)throw Error('Servicio de fichas no disponible ('+r.status+').');return await r.json();}finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}
function explicitId(raw){
 const input=String(raw||'').trim();
 if(/^tt\d{5,12}$/i.test(input))return {imdb:input.toLowerCase()};
 try{const u=new URL(input);if(u.protocol!=='https:')return null;
  if(['tvmaze.com','www.tvmaze.com'].includes(u.hostname)){const id=u.pathname.match(/^\/shows\/(\d+)(?:\/|$)/)?.[1];if(id)return {tvmaze:id};}
  if(['imdb.com','www.imdb.com','m.imdb.com'].includes(u.hostname)){const imdb=u.pathname.match(/^\/title\/(tt\d+)(?:\/|$)/)?.[1];if(imdb)return {imdb};}
 }catch{}return null;
}
async function byId(id,options){return readJson(id.tvmaze?TV+'/shows/'+encodeURIComponent(id.tvmaze):TV+'/lookup/shows?imdb='+encodeURIComponent(id.imdb),options);}
function claim(entity,property){return entity?.claims?.[property]?.map(c=>c.mainsnak?.datavalue?.value).find(v=>typeof v==='string')||'';}
async function localizedLookup(name,year,options){
 // A localized Wikipedia title or verified exact phrase in its search snippet is resolved via the linked Wikidata IMDb identifier.
 const q=await readJson(wikiURL(WIKI,{action:'query',list:'search',srsearch:'"'+name+'"',srnamespace:'0',srlimit:'5'}),options);
 const target=norm(name),contains=s=>(' '+norm(plain(s))+' ').includes(' '+target+' ');
 const ids=(q?.query?.search||[]).filter(p=>norm(p.title)===target||contains(p.snippet)).slice(0,3).map(p=>p.pageid);
 if(!ids.length)return null;
 const response=await readJson(wikiURL(WIKI,{action:'query',pageids:ids.join('|'),prop:'pageprops|extracts',ppprop:'wikibase_item',exintro:'1',explaintext:'1',exsentences:'3'}),options);
 const pages=Object.values(response?.query?.pages||{}).filter(p=>/^Q\d+$/.test(p.pageprops?.wikibase_item||''));
 const entities=pages.length?await readJson(wikiURL(DATA,{action:'wbgetentities',ids:pages.map(p=>p.pageprops.wikibase_item).join('|'),props:'claims|labels',languages:'es|en'}),options):null;
 const valid=[];
 for(const page of pages){
  const entity=entities?.entities?.[page.pageprops.wikibase_item],imdb=claim(entity,'P345');if(!/^tt\d{5,12}$/.test(imdb))continue;
  const result=await byId({imdb},options);if(!result||!correctYear(result,year))continue;
  // Local title must be present in the article's lead/title or its Wikidata Spanish label.
  if(!contains(page.extract)&&norm(page.title)!==target&&norm(entity?.labels?.es?.value)!==target)continue;
  valid.push({show:result,summary:plain(page.extract).slice(0,420),wiki:'https://es.wikipedia.org/?curid='+page.pageid});
 }
 const distinct=[...new Map(valid.map(x=>[x.show.id,x])).values()];return distinct.length===1?distinct[0]:null;
}
export async function fetchSeriesMetadata(raw,{override='',fetcher=fetch,signal}={}){
 const options={fetcher,signal},identity=seriesIdentity(override||raw),provided=explicitId(override);let match=null;
 if(provided){const show=await byId(provided,options);if(show)match={show};}
 else{
  if(!identity.name||norm(identity.name)==='sin carpeta')return null;
  const results=await readJson(TV+'/search/shows?q='+encodeURIComponent(identity.name),options);
  const exact=exactShowMatches(Array.isArray(results)?results:[],identity.name,identity.year);
  if(exact.length===1)match={show:exact[0]};
  else{match=await localizedLookup(identity.name,identity.year,options);}
 }
 if(!match||!Number.isSafeInteger(match.show.id))return null;
 const show=match.show,link=safeSeriesLink(show.url)||'https://www.tvmaze.com/shows/'+show.id;
 let backdrop='';try{const images=await readJson(TV+'/shows/'+show.id+'/images',options);if(Array.isArray(images)){const background=images.filter(x=>x.type==='background').sort((a,b)=>Number(!!b.main)-Number(!!a.main))[0];backdrop=safeSeriesImage(background?.resolutions?.original?.url);}}catch{}
 return {id:show.id,imdbId:/^tt\d{5,12}$/.test(show.externals?.imdb||'')?show.externals.imdb:'',originalTitle:plain(show.name),year:dateYear(show),poster:safeSeriesImage(show.image?.medium)||safeSeriesImage(show.image?.original),posterLarge:safeSeriesImage(show.image?.original)||safeSeriesImage(show.image?.medium),backdrop,summary:match.summary||plain(show.summary).slice(0,420),summaryLanguage:match.summary?'es':'en',wiki:match.wiki||'',link,genres:(show.genres||[]).map(plain).slice(0,3)};
}
