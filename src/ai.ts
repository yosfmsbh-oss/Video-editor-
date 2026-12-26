import {Clip,Project,Asset,Keyframe,sourceDelta,clamp,frame,sourceFits,replaceClip,addClip,makeClip,uid} from './model';
import {getBlob} from './storage';
import {inspectMedia} from './media';
export type AITask='transcribe'|'tts'|'background'|'person'|'object'|'enhance'|'suggest'|'denoise';
export type AICaps=Partial<Record<Exclude<AITask,'tts'>|'ttsEn'|'ttsAr'|'transcribeTiny'|'transcribeSmall'|'translate',boolean>>;
export type AIProgress={value:number;message:string};
export type TrackPoint={time:number;x:number;y:number;w:number;h:number};
export type Transcript={segments:{start:number;end:number;text:string}[];language:string};
export type Suggestions={cuts:number[];highlights:{start:number;end:number;score:number}[]};
export async function aiCapabilities():Promise<AICaps>{if(!['localhost','127.0.0.1'].includes(location.hostname))return {};try{const r=await fetch('./api/capabilities');return r.ok?(await r.json()).ai??{}:{};}catch{return {};}}
export async function aiRun(task:AITask,blob:Blob,opts:{start?:number;length?:number;fps?:number;language?:'auto'|'ar'|'en';translate?:boolean;quality?:'tiny'|'small';image?:boolean;roi?:number[]},signal:AbortSignal,onProgress:(p:AIProgress)=>void):Promise<Blob>{
 const job=uid(),q=new URLSearchParams({task,job,start:String(opts.start??0),length:String(opts.length??1),fps:String(opts.fps??30),language:opts.language??'auto',translate:opts.translate?'1':'0',quality:opts.quality??'tiny',image:opts.image?'1':'0',roi:(opts.roi??[.25,.25,.5,.5]).join(',')});
 let done=false;const tick=async()=>{if(done)return;try{const r=await fetch('./api/progress?job='+job,{signal});if(r.ok&&!done)onProgress(await r.json());}catch{}};
 const id=setInterval(()=>void tick(),350);onProgress({value:.01,message:'Preparing media'});
 try{const r=await fetch('./api/process?'+q,{method:'POST',body:blob,signal,headers:{'Content-Type':'application/octet-stream'}});if(!r.ok)throw Error(await r.text());const result=await r.blob();onProgress({value:1,message:'Complete'});return result;}finally{done=true;clearInterval(id);}
}
export function localTimeForSource(c:Clip,s:number){let lo=0,hi=c.duration;for(let i=0;i<32;i++){const m=(lo+hi)/2;if(sourceDelta(c,m)<s)lo=m;else hi=m;}return (lo+hi)/2;}
export function clipWindow(p:Project,c:Clip){const asset=p.assets.find(a=>a.id===c.assetId);if(!asset)throw Error('Missing source asset.');if(c.kind==='text'||c.freeze)throw Error('Select a non-frozen media clip.');return {asset,start:c.kind==='image'?0:c.inPoint,length:c.kind==='image'?1:Math.min(sourceDelta(c,c.duration),Math.max(0,asset.duration-c.inPoint)),fps:p.fps,image:c.kind==='image'};}
export function insertTranscript(p:Project,c:Clip,data:Transcript):Project{let next=p;for(const seg of data.segments){const start=localTimeForSource(c,Math.max(0,seg.start)),end=localTimeForSource(c,Math.min(sourceDelta(c,c.duration),seg.end));if(end-start<1/p.fps||!seg.text.trim())continue;const caption=makeClip('text','',c.start+start,end-start);caption.name=seg.text.slice(0,40);caption.text=seg.text;caption.fontSize=48;caption.y=38;caption.shadow=true;next=addClip(next,caption);}return next;}
export function trackingKeyframes(p:Project,c:Clip,a:Asset,points:TrackPoint[],vertical:boolean):Keyframe[]{
 const {width:w,height:h}=vertical?{width:1080,height:1920}:p;
 if(!points.length)throw Error('No track points.');
 const fit=Math.min(w/a.width,h/a.height),baseW=a.width*fit,baseH=a.height*fit;
 const scale=Math.max(c.scale,Math.max(w/baseW,h/baseH)*(vertical?1:1.12));
 // A tracked subject is centered without exposing empty pixels when the source covers the canvas.
 // Transform offsets use percent of output frame, matching Renderer.
 const maxX=Math.max(0,(baseW*scale-w)/2),maxY=Math.max(0,(baseH*scale-h)/2);
 const out:Keyframe[]=[];let smoothX=points[0].x,smoothY=points[0].y,last=-1;
 for(const pt of points){if(![pt.time,pt.x,pt.y].every(Number.isFinite))continue;smoothX=.65*smoothX+.35*pt.x;smoothY=.65*smoothY+.35*pt.y;const t=frame(localTimeForSource(c,pt.time),p.fps);if(last>=0&&t-last<.15)continue;last=t;
 const dx=(.5-smoothX)*baseW*scale,dy=(.5-smoothY)*baseH*scale;
 const x=clamp(dx,-maxX,maxX),y=clamp(dy,-maxY,maxY);
 out.push({time:t,x:x/w*100,y:y/h*100,scale,rotation:0,opacity:c.opacity});}
 if(!out.length)throw Error('No valid tracking points.');if(out[0].time>0)out.unshift({...out[0],time:0});return out;
}
export async function processedAsset(task:AITask,blob:Blob,name:string){const ext=blob.type.includes('wav')?'wav':blob.type.includes('png')?'png':'webm';const a=await inspectMedia(new File([blob],name+'.'+ext,{type:blob.type}));return task==='background'?{...a,alpha:true}:a;}
export function replaceWithProcessed(p:Project,c:Clip,a:Asset,task:AITask):Project{
 let next={...p,assets:[...p.assets,a]};
 if(task==='denoise'&&c.kind==='video'){const audio={...makeClip('audio','',c.start,c.duration,a),inPoint:0,rate:c.rate,endRate:c.endRate,volume:c.volume,audioFadeIn:c.audioFadeIn,audioFadeOut:c.audioFadeOut};const span=sourceDelta(audio,audio.duration);if(span>a.duration+1e-3)audio.duration=Math.max(1/p.fps,audio.duration*a.duration/span);next=replaceClip(next,{...c,muted:true});return addClip(next,audio);}
 const n={...c,assetId:a.id,name:a.name,inPoint:0};if(c.kind!=='image'&&!sourceFits(next,n)){const span=sourceDelta(n,n.duration);n.duration=Math.max(1/p.fps,n.duration*a.duration/span);n.keyframes=n.keyframes.filter(k=>k.time<=n.duration);}
 return replaceClip(next,n);
}
export async function sourceBlob(p:Project,c:Clip){const w=clipWindow(p,c);const blob=await getBlob(w.asset.id);if(!blob)throw Error('Source file is missing from this device.');return {blob,window:w};}
