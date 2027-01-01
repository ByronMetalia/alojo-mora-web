// Isolated compatibility converter. It reads a seekable, bounded source and
// emits short MP4 fragments. Never store media or credentials on disk.
export const LEGACY_FORMATS=new Set(['avi','wmv','mpeg','mpg','flv','asf','vob']);
export function legacyFormat(item){const ext=String(item?.fileName||'').match(/\.([a-z0-9]+)$/i)?.[1]||item?.format||'';return LEGACY_FORMATS.has(ext.toLowerCase())?ext.toLowerCase():'';}
export function legacyFallbackError(err){return err?.name==='UnsupportedInputFormatError'||/^(Códec de vídeo no compatible|Ninguna pista de audio es compatible)/.test(err?.message||'');}
export const SEGMENT_SECONDS=8, MAX_READ_BYTES=96*1024*1024, MAX_SEGMENT_BYTES=24*1024*1024;
const BLOCK=1024*1024,MAX_BLOCKS=8;
export function attachRangeFile(core,{size,read,onProgress=()=>{}}){
 if(!Number.isSafeInteger(size)||size<=0)throw Error('Tamaño de archivo inválido.');
 const fs=core.FS,path='/input.bin',node=fs.create(path,0o444),cache=new Map();node.usedBytes=size;
 let downloaded=0;
 function block(start){
  let b=cache.get(start);if(b){cache.delete(start);cache.set(start,b);return b;}
  const end=Math.min(size,start+BLOCK);
  if(downloaded+end-start>MAX_READ_BYTES)throw Error('El formato necesita leer demasiado para buscar este tramo. Convierte el archivo a MP4.');
  b=read(start,end);if(!(b instanceof Uint8Array)||b.length!==end-start)throw Error('Fragmento incompleto.');
  downloaded+=b.length;onProgress(downloaded);cache.set(start,b);
  if(cache.size>MAX_BLOCKS)cache.delete(cache.keys().next().value);
  return b;
 }
 node.stream_ops={...node.stream_ops,read(_stream,target,offset,length,position){
  if(!Number.isSafeInteger(position)||position<0)throw Error('Posición de lectura inválida.');
  let copied=0;const count=Math.min(length,Math.max(0,size-position));
  while(copied<count){const at=position+copied,start=Math.floor(at/BLOCK)*BLOCK,b=block(start),part=b.subarray(at-start,at-start+count-copied);target.set(part,offset+copied);copied+=part.length;}
  return copied;
 }};
 return {path,resetBudget(){downloaded=0;},dispose(){cache.clear();fs.unlink(path);}};
}
export function parseProbe(raw){
 const data=JSON.parse(raw),video=data.streams?.find(s=>s.codec_type==='video'&&!s.disposition?.attached_pic);
 if(!video||!Number.isSafeInteger(video.index)||!(video.width>0&&video.height>0)||video.width*video.height>4096*2160)throw Error('No se encontró vídeo válido o la resolución es demasiado alta para la compatibilidad.');
 const duration=Number(data.format?.duration)||Number(video.duration);
 if(!Number.isFinite(duration)||duration<=0||duration>86400)throw Error('No se pudo conocer la duración de este vídeo.');
 const audio=data.streams.filter(s=>s.codec_type==='audio'&&Number.isSafeInteger(s.index)).slice(0,32).map(s=>({index:s.index,language:s.tags?.language||'',name:s.tags?.title||'',codec:s.codec_name||''}));
 return {duration,width:video.width,height:video.height,videoIndex:video.index,videoCodec:video.codec_name||'',audio};
}
export function legacyDimensions(info,quality){
 const height=quality==='480'?480:720,scale=Math.min(1,height/info.height,1280/info.width);
 return {width:Math.max(2,2*Math.floor(info.width*scale/2)),height:Math.max(2,2*Math.floor(info.height*scale/2))};
}
export function segmentArgs({path,info,start,length,selected,quality}){
 const {width,height}=legacyDimensions(info,quality),audio=info.audio.some(t=>t.index===selected);
 const args=['-hide_banner','-loglevel','error','-ss',String(start),'-i',path,'-t',String(length),'-map','0:'+info.videoIndex];
 if(audio)args.push('-map','0:'+selected);else args.push('-an');
 args.push('-vf','scale='+width+':'+height+':flags=fast_bilinear,setsar=1','-c:v','libx264','-preset','ultrafast','-tune','zerolatency','-pix_fmt','yuv420p','-profile:v','baseline','-level','3.1','-r','25','-g','50','-b:v','2000k','-maxrate','3000k','-bufsize','6000k');
 if(audio)args.push('-c:a','aac','-ac','2','-ar','48000','-b:a','128k','-af','aresample=async=1:first_pts=0,apad');
 args.push('-movflags','+empty_moov+default_base_moof+frag_keyframe','-frag_duration','2000000','-f','mp4','/out.mp4');
 return args;
}
export function convertSegment(core,file,opts){
 file.resetBudget();core.reset();let errors=[];
 core.setLogger(({type,message})=>{if(type==='stderr'&&errors.length<10)errors.push(message);});
 try{
  const code=core.exec(...segmentArgs({...opts,path:file.path}));
  if(code!==0||core.FS.stat('/out.mp4').size>MAX_SEGMENT_BYTES)throw Error('No se pudo convertir el tramo de vídeo ('+code+'). '+errors.slice(-2).join(' ').slice(0,200));
  const bytes=core.FS.readFile('/out.mp4');
  if(bytes.length<128)throw Error('El tramo de vídeo está vacío.');
  return bytes;
 }finally{try{core.FS.unlink('/out.mp4');}catch{}core.reset();}
}
export function probeLegacy(core,file){
 file.resetBudget();core.reset();let out='';
 core.setLogger(({type,message})=>{if(type==='stdout'&&out.length<1024*1024)out+=message+'\n';});
 try{core.ffprobe('-v','error','-show_streams','-show_format','-of','json',file.path);return parseProbe(out);}finally{core.reset();}
}
