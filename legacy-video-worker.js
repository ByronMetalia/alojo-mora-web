import createCore from './vendor/ffmpeg/ffmpeg-core.js';
import {attachRangeFile,probeLegacy,convertSegment,SEGMENT_SECONDS} from './legacy-video-core.js';
let core,file,info,jobToken='',failure=null;
function readDrive(id,size,start,end){
 if(!jobToken)throw Error('Reconecta Google Drive para reproducir.');
 const req=new XMLHttpRequest();req.open('GET','https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id)+'?alt=media&supportsAllDrives=true',false);
 req.responseType='arraybuffer';req.timeout=15000;req.setRequestHeader('Authorization','Bearer '+jobToken);req.setRequestHeader('Range','bytes='+start+'-'+(end-1));
 try{req.send();}catch{failure={message:'Drive no respondió a tiempo.',network:true};throw Error(failure.message);}
 if(req.status===401){failure={message:'El permiso de Drive venció.',unauthorized:true};throw Error(failure.message);}
 if([429,500,502,503,504].includes(req.status)){failure={message:'Drive no está disponible temporalmente.',network:true};throw Error(failure.message);}
 if(req.status!==206&&!(req.status===200&&start===0&&end===size)){failure={message:'Drive no entregó el rango solicitado ('+req.status+').'};throw Error(failure.message);}
 const range=req.getResponseHeader('Content-Range'),bytes=new Uint8Array(req.response||new ArrayBuffer(0));
 if((range&&range!=='bytes '+start+'-'+(end-1)+'/'+size)||bytes.length!==end-start){failure={message:'Fragmento incompleto o incorrecto de Drive.',network:true};throw Error(failure.message);}
 return bytes;
}
self.onmessage=async({data:d})=>{
 try{
  failure=null;jobToken=d.token;
  if(d.type==='init'){
   if(!/^[A-Za-z0-9_-]{12,160}$/.test(d.id)||!Number.isSafeInteger(d.size)||d.size<=0)throw Error('Archivo inválido.');
   const wasmURL=new URL('./vendor/ffmpeg/ffmpeg-core.wasm',import.meta.url).href;
   core=await createCore({mainScriptUrlOrBlob:import.meta.url+'#'+btoa(JSON.stringify({wasmURL}))});
   let last=0;core.setProgress(()=>{if(Date.now()-last>1000){last=Date.now();postMessage({type:'progress'});}});
   file=attachRangeFile(core,{size:d.size,read:(start,end)=>readDrive(d.id,d.size,start,end),onProgress:()=>postMessage({type:'progress'})});
   info=probeLegacy(core,file);if(failure)throw Error(failure.message);postMessage({type:'result',info});
  }else if(d.type==='segment'&&file&&info){
   const start=Number(d.start),length=Math.min(SEGMENT_SECONDS,info.duration-start);
   if(!Number.isFinite(start)||start<0||length<=0)throw Error('Tramo inválido.');
   const bytes=convertSegment(core,file,{info,start,length,selected:d.selected,quality:d.quality});
   if(failure)throw Error(failure.message);
   postMessage({type:'result',bytes,length},[bytes.buffer]);
  }else throw Error('Motor no preparado.');
 }catch(error){postMessage({type:'error',...(failure||{message:String(error.message||error).slice(0,300)})});}
 finally{jobToken='';}
};
