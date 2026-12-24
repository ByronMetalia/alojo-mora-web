// Public bibliography only. Never send Drive identifiers or OAuth tokens to these services.
import {norm,matchScore,safeCover} from './library.js';
const clean=(v,max=900)=>String(v||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const asArray=v=>Array.isArray(v)?v:[];
export function validBooksKey(v){return /^AIza[A-Za-z0-9_-]{30,60}$/.test(String(v||'').trim())?String(v).trim():'';}
export function isbnOf(raw){
 const v=String(raw||'').trim().replace(/^isbn(?:-1[03])?\s*:?\s*/i,'').replace(/[\s-]/g,'').toUpperCase();
 if(/^\d{9}[\dX]$/.test(v)&&[...v].reduce((a,c,i)=>a+(c==='X'?10:Number(c))*(10-i),0)%11===0)return v;
 if(/^\d{13}$/.test(v)&&[...v].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10===0)return v;
 return '';
}
const isbnList=a=>[...new Set(asArray(a).map(x=>isbnOf(x?.identifier||x)).filter(Boolean))].slice(0,12);
function googleBook(v){
 const d=v?.volumeInfo||{},id=String(v?.id||'');if(!/^[A-Za-z0-9_-]{1,80}$/.test(id)||!clean(d.title,220))return null;
 return {id:'gb:'+id,title:clean(d.title,220),author:asArray(d.authors).map(x=>clean(x,100)).join(', '),description:clean(d.description,1400),cover:safeCover(d.imageLinks?.thumbnail||d.imageLinks?.smallThumbnail),publisher:clean(d.publisher,140),year:Number(String(d.publishedDate||'').match(/^\d{4}/)?.[0])||null,language:clean(d.language,8),isbn:isbnList(d.industryIdentifiers),genres:asArray(d.categories).map(x=>clean(x,100)).filter(Boolean).slice(0,8),pages:Number(d.pageCount)>0?Number(d.pageCount):null,source:'Google Books',link:'https://books.google.com/books?id='+id};
}
function openBook(v){
 const key=String(v?.key||'');if(!/^\/works\/OL\d+W$/.test(key)||!clean(v.title,220))return null;
 return {id:'ol:'+key.slice(7),title:clean(v.title,220),author:asArray(v.author_name).map(x=>clean(x,100)).join(', '),description:'',cover:Number.isInteger(v.cover_i)&&v.cover_i>0?'https://covers.openlibrary.org/b/id/'+v.cover_i+'-M.jpg?default=false':'',publisher:clean(asArray(v.publisher)[0],140),year:Number(v.first_publish_year)||null,language:asArray(v.language).includes('spa')?'es':'',isbn:isbnList(v.isbn),genres:asArray(v.subject).map(x=>clean(x,100)).filter(Boolean).slice(0,8),pages:null,source:'Open Library',link:'https://openlibrary.org'+key};
}
// One automatic review per file revision and access mode. Missing optional fields are
// not an endless retry; a temporary provider error is eligible again after its cooldown.
export function bookReviewDue(m,withKey=false,now=Date.now()){
 if(!m)return true;
 if(m.manual)return false;
 if(m.reviewVersion===2&&(!withKey||m.reviewWithKey))return !!(m.reviewRetryAt&&now>=m.reviewRetryAt);
 const complete=m.description&&(m.cover||m.coverBlob)&&m.title&&m.author&&(m.publisher||m.year||m.genres?.length);
 return !complete;
}
export function mergeAutomaticBook(existing,incoming){
 const out={...existing};delete out.objectUrl;
 for(const [key,value] of Object.entries(incoming||{})){
  if(key==='objectUrl'||key==='manual'||key==='checkedAt')continue;
  if((key==='cover'||key==='coverBlob')&&(out.cover||out.coverBlob))continue;
  if((out[key]===undefined||out[key]===null||out[key]===''||key==='author'&&out[key]==='Autor por confirmar'||Array.isArray(out[key])&&!out[key].length)&&value!==undefined&&value!==null&&value!==''&&(!Array.isArray(value)||value.length))out[key]=value;
 }
 return out;
}
export function createBookClient(rawKey='',{fetcher=(...args)=>fetch(...args)}={}){
 const apiKey=validBooksKey(rawKey);
 async function request(url,signal,isGoogle=false){
  const u=new URL(url);
  if(isGoogle&&apiKey)u.searchParams.set('key',apiKey);
  const ctrl=new AbortController(),abort=()=>ctrl.abort();
  if(signal?.aborted)throw Error('Cancelado');
  signal?.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,9000);
  try{const r=await fetcher(u.href,{signal:ctrl.signal,credentials:'omit',redirect:'error',referrerPolicy:isGoogle?'strict-origin-when-cross-origin':'no-referrer',cache:'no-store'});if(!r.ok)throw Error('Fuente no disponible');return await r.json();}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
 }
 async function google(query,author='',signal,spanish=true){
  const isbn=isbnOf(query),q=new URLSearchParams({q:isbn?'isbn:'+isbn:'intitle:'+query+(author?' inauthor:'+author:''),maxResults:'12',printType:'books'});if(spanish&&!isbn)q.set('langRestrict','es');
  const d=await request('https://www.googleapis.com/books/v1/volumes?'+q,signal,true);
  return asArray(d.items).map(googleBook).filter(Boolean);
 }
 async function open(query,author='',signal){
  const isbn=isbnOf(query),q=new URLSearchParams({limit:'12',fields:'key,title,author_name,cover_i,first_publish_year,publisher,isbn,language,subject',lang:'es'});q.set(isbn?'isbn':'title',isbn||query);if(!isbn&&author)q.set('author',author);
  const d=await request('https://openlibrary.org/search.json?'+q,signal);
  return asArray(d.docs).map(openBook).filter(Boolean);
 }
 async function search(raw,{author='',signal,manual=true}={}){
  const query=clean(raw,180);if(!query||/https?:|[\\/]/i.test(query))return [];
  author=clean(author,120);
  const responses=await Promise.allSettled([google(query,author,signal),open(query,author,signal)]);
  if(signal?.aborted)return [];
  const isbn=isbnOf(query);
  const rank=(values)=>{
   let results=values;
   if(isbn)results=results.filter(x=>x.isbn.includes(isbn));
   if(!manual&&!isbn)results=results.map(x=>({...x,score:matchScore({title:query,author:author||'Autor por confirmar'},x)})).filter(x=>x.score>=0).sort((a,b)=>b.score-a.score||Number(b.language==='es')-Number(a.language==='es')||Number(!!b.description)-Number(!!a.description)||Number(!!b.cover)-Number(!!a.cover));
   else results.sort((a,b)=>Number(b.language==='es')-Number(a.language==='es')||Number(!!b.cover)-Number(!!a.cover));
   return results;
  };
  let results=rank(responses.flatMap(x=>x.status==='fulfilled'?x.value:[]));
  // Try unrestricted language when Spanish results do not match, not just when the API returns zero rows.
  let fallbackOk=false;
  if(!results.length&&!isbn&&responses[0].status==='fulfilled')try{results=rank(await google(query,author,signal,false));fallbackOk=true;}catch{}
  if(!results.length&&!signal?.aborted&&(responses.every(x=>x.status==='rejected')||apiKey&&responses[0].status==='rejected'||!isbn&&responses[0].status==='fulfilled'&&!fallbackOk))throw Error('No se pudo completar la búsqueda bibliográfica.');
  return [...new Map(results.map(x=>[x.id,x])).values()].slice(0,24);
 }
 async function detail(candidate,signal){
  if(/^ol:OL\d+W$/.test(candidate?.id||'')){
   const d=await request('https://openlibrary.org/works/'+candidate.id.slice(3)+'.json',signal);
   return {...candidate,description:clean(typeof d.description==='string'?d.description:d.description?.value,1400)||candidate.description,genres:(asArray(d.subjects).map(x=>clean(x,100)).filter(Boolean).slice(0,8)).length?asArray(d.subjects).map(x=>clean(x,100)).filter(Boolean).slice(0,8):candidate.genres};
  }
  return candidate;
 }
 return {search,detail,check:async signal=>{await google('Don Quijote','Cervantes',signal);return true;}};
}
