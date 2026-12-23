// Display-only brightness: the system brightness and video data are not changed.
export const BRIGHTNESS_MIN=20,BRIGHTNESS_MAX=150,BRIGHTNESS_DEFAULT=100;
export function normalizeBrightness(value){
 const n=value===null||value===undefined||String(value).trim()===''?NaN:Number(value);
 return Number.isFinite(n)?Math.round(Math.max(BRIGHTNESS_MIN,Math.min(BRIGHTNESS_MAX,n))):BRIGHTNESS_DEFAULT;
}
export function brightnessFromSwipe(start,deltaY,height){
 const distance=Math.max(150,(Number(height)||400)*.65);
 return normalizeBrightness(normalizeBrightness(start)-deltaY*100/distance);
}

// Keep an unrounded accumulator and clamp on every movement. Reversing at
// either limit responds immediately without lifting the finger.
export function brightnessAfterMovement(current,deltaY,height){
 const distance=Math.max(150,(Number(height)||400)*.65);
 return Math.max(BRIGHTNESS_MIN,Math.min(BRIGHTNESS_MAX,current-deltaY*100/distance));
}

// Keep the visible player's screen awake. Never hold a lock outside the player.
// A late request is released if the player was closed while permission was pending.
export function createScreenKeeper({request,visible=()=>true,schedule=fn=>setTimeout(fn,15000),cancel=clearTimeout}={}){
 let wanted=false,lock=null,pending=false,retry=null;
 const eligible=()=>wanted&&visible()&&typeof request==='function';
 function clearRetry(){if(retry!==null){cancel(retry);retry=null;}}
 function release(sentinel){if(sentinel&&!sentinel.released){try{Promise.resolve(sentinel.release()).catch(()=>{});}catch{}}}
 function relinquish(){clearRetry();const previous=lock;lock=null;release(previous);}
 function retryLater(){if(!eligible()||pending||lock||retry!==null)return;retry=schedule(()=>{retry=null;refresh();});}
 function refresh(){
  if(!eligible()){relinquish();return;}
  if(lock&&!lock.released)return;
  if(lock?.released)lock=null;
  if(pending)return;
  clearRetry();pending=true;
  Promise.resolve().then(()=>{
   if(!eligible())return null;
   return request();
  }).then(sentinel=>{
   if(!sentinel)return;
   if(!eligible()||sentinel.released){release(sentinel);return;}
   lock=sentinel;
   sentinel.addEventListener?.('release',()=>{if(lock!==sentinel)return;lock=null;retryLater();},{once:true});
  }).catch(()=>{/* The browser/OS may deny a lock; retry only while visible. */}).finally(()=>{pending=false;retryLater();});
 }
 return {setActive(value){wanted=!!value;refresh();},refresh,get active(){return !!lock&&!lock.released;}};
}
