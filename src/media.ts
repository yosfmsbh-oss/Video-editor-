import {analyzeAudio} from './analysisClient';
import {Asset,uid} from './model';
import {putBlob} from './storage';
export function once(target:EventTarget,event:string,timeout=20000):Promise<void>{return new Promise((resolve,reject)=>{const done=()=>{clearTimeout(timer);target.removeEventListener(event,ok);target.removeEventListener('error',bad);};const ok=()=>{done();resolve();};const bad=()=>{done();reject(Error('Could not decode media.'));};const timer=setTimeout(()=>{done();reject(Error('Media load timed out.'));},timeout);target.addEventListener(event,ok,{once:true});target.addEventListener('error',bad,{once:true});});}
export async function inspectMedia(file:File):Promise<Asset>{
 const kind=file.type.startsWith('image/')||/\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)?'image':file.type.startsWith('audio/')||/\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(file.name)?'audio':'video';
 const url=URL.createObjectURL(file);let a:Asset={id:uid(),kind,name:file.name,duration:5,width:0,height:0,mime:file.type};let el:HTMLMediaElement|undefined;
 try{
 if(kind==='image'){const img=new Image();img.src=url;await img.decode();a.width=img.naturalWidth;a.height=img.naturalHeight;a.thumb=thumbnail(img,a.width,a.height);}
 else{el=document.createElement(kind);el.preload='auto';el.src=url;await once(el,'loadedmetadata');a.duration=el.duration;if(!Number.isFinite(a.duration)){try{if(kind==='audio'){a.duration=(await decodeAudio(file)).duration;}else{const seek=once(el,'seeked',5000);el.currentTime=1e10;await seek;a.duration=el.duration;el.currentTime=0;}}catch{/* report unsupported duration */}}if(!Number.isFinite(a.duration)||a.duration<=0)throw Error('Unsupported or live media duration.');
 if(el instanceof HTMLVideoElement){a.width=el.videoWidth;a.height=el.videoHeight;const loaded=el.readyState>=2?Promise.resolve():once(el,'loadeddata');await loaded;a.thumb=thumbnail(el,a.width,a.height);}
 if(file.size<80*1024*1024){try{const audio=await decodeAudio(file);a.wave=await analyzeAudio(audio,'waveform',160);}catch{/* Some video containers cannot be decoded by Web Audio. */}}
 }
 await putBlob(a.id,file);return a;
 }finally{if(el){el.pause();el.removeAttribute('src');el.load();}URL.revokeObjectURL(url);}
}
function thumbnail(source:CanvasImageSource,w:number,h:number){const c=document.createElement('canvas');c.width=200;c.height=Math.max(1,Math.round(h/w*200));c.getContext('2d')!.drawImage(source,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.72);}
export async function decodeAudio(b:Blob){const ctx=new AudioContext();try{return await ctx.decodeAudioData(await b.arrayBuffer());}finally{await ctx.close();}}
export function waveform(b:AudioBuffer,bins:number){const out=[];const data=b.getChannelData(0);for(let i=0;i<bins;i++){let max=0;const start=Math.floor(i*data.length/bins),end=Math.floor((i+1)*data.length/bins);for(let j=start;j<end;j+=Math.max(1,Math.floor((end-start)/600)))max=Math.max(max,Math.abs(data[j]));out.push(max);}return out;}
export function silenceRanges(b:AudioBuffer,threshold=.025,min=.35){const block=Math.round(b.sampleRate*.05),ranges:{start:number;end:number}[]=[];let start=-1;for(let i=0;i<b.length;i+=block){let sum=0;const size=Math.min(block,b.length-i);for(let ch=0;ch<b.numberOfChannels;ch++){const d=b.getChannelData(ch);for(let j=i;j<i+size;j++)sum+=d[j]*d[j];}const quiet=Math.sqrt(sum/(size*b.numberOfChannels))<threshold;if(quiet&&start<0)start=i/b.sampleRate;if(!quiet&&start>=0){if(i/b.sampleRate-start>=min)ranges.push({start,end:i/b.sampleRate});start=-1;}}if(start>=0&&b.duration-start>=min)ranges.push({start,end:b.duration});return ranges;}
// Energy onset detector: adaptive threshold and refractory period, not neural beat tracking.
export function detectOnsets(buffer:AudioBuffer){const data=buffer.getChannelData(0),hop=Math.max(1,Math.round(buffer.sampleRate*.02));const env:number[]=[];for(let i=0;i<data.length;i+=hop){let e=0;for(let j=i;j<Math.min(data.length,i+hop);j++)e+=data[j]*data[j];env.push(Math.sqrt(e/hop));}
 const beats:number[]=[];let last=-20;for(let i=4;i<env.length-1;i++){const win=env.slice(Math.max(0,i-24),i),avg=win.reduce((a,b)=>a+b,0)/win.length;if(i-last>=10&&env[i]>.025&&env[i]>avg*1.65&&env[i]>env[i-1]*1.3){beats.push(i*hop/buffer.sampleRate);last=i;}}return beats;}
