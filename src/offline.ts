import {offlineAvailable} from './exportCapabilities';
/** Deterministic frame-by-frame WebCodecs encoding and offline audio composition. */
import {ALL_FORMATS,Input,BlobSource,CanvasSink,AudioBufferSink,CanvasSource,AudioBufferSource,Output,WebMOutputFormat,Mp4OutputFormat,BufferTarget,canEncodeVideo,canEncodeAudio,type VideoCodec,type AudioCodec,type WrappedCanvas} from 'mediabunny';
import {Project,Clip,clamp,duration,end,envelope,sourceTime,sourceDelta} from './model';
import {getBlob} from './storage';
import {Renderer,FrameSource,ExportSettings} from './renderer';
type VideoState={input:Input;sequence:AsyncIterator<WrappedCanvas|null>;index:number;last?:FrameSource;fallback?:HTMLVideoElement};
const RATE=48000;
const aborted=(signal:AbortSignal)=>{if(signal.aborted)throw new DOMException('Cancelled','AbortError');};

export function outputDimensions(p:Project,short:number){const ratio=p.width/p.height;const w=ratio>=1?short*ratio:short,h=ratio>=1?short:short/ratio;const scale=Math.min(1,4096/Math.max(w,h));return {width:Math.max(2,Math.round(w*scale/2)*2),height:Math.max(2,Math.round(h*scale/2)*2)};}
function activeFrames(c:Clip,fps:number,count:number,origin:number,first:number,last:number){return (function*(){for(let i=Math.max(0,Math.ceil((c.start-1e-6)*fps));i<count&&i/fps<end(c)-1e-6;i++){yield clamp(origin+sourceTime(c,i/fps-c.start),first,Math.max(first,last-1e-5));}})();}
async function mediaInput(id:string){const blob=await getBlob(id);if(!blob)throw Error('Missing source file.');return new Input({formats:ALL_FORMATS,source:new BlobSource(blob)});}
async function mixAudio(p:Project,seconds:number,signal:AbortSignal,progress:(v:number)=>void){
 const audioCtx=new OfflineAudioContext(2,Math.max(1,Math.ceil(seconds*RATE)),RATE);
 const list=p.clips.filter(c=>['audio','video'].includes(c.kind)&&!!c.assetId&&!c.muted&&!c.freeze&&p.tracks.some(t=>t.id===c.trackId&&!t.hidden&&!t.muted));let done=0;
 for(const c of list){aborted(signal);const input=await mediaInput(c.assetId!);try{
 const track=await input.getPrimaryAudioTrack();if(!track)continue;
 if(!await track.canDecode())throw Error('Cannot decode audio for '+c.name+' using WebCodecs. Use real-time compatibility export.');
 const origin=Math.max(0,await input.getFirstTimestamp());
 const rate=await track.getSampleRate(),channels=Math.min(2,await track.getNumberOfChannels()),span=sourceDelta(c,c.duration);
 const length=Math.max(1,Math.ceil(span*rate)+4),buf=audioCtx.createBuffer(channels,length,rate);
 const start=origin+c.inPoint,finish=start+span;const sink=new AudioBufferSink(track);
 for await(const packet of sink.buffers(Math.max(0,start-.1),finish+.02)){
   aborted(signal);
   const b=packet.buffer;if(b.sampleRate!==rate)throw Error('Audio sample rate changes inside source '+c.name+'. Use compatibility export.');
   const offset=Math.round((packet.timestamp-start)*rate),from=Math.max(0,-offset),to=Math.min(b.length,length-offset);
   if(to<=from)continue;
   for(let ch=0;ch<channels;ch++)buf.getChannelData(ch).set(b.getChannelData(Math.min(ch,b.numberOfChannels-1)).subarray(from,to),offset+from);
 }
 const src=audioCtx.createBufferSource(),gain=audioCtx.createGain(),filter=audioCtx.createBiquadFilter();filter.type='highpass';filter.frequency.value=c.highpass??0;
 src.buffer=buf;src.playbackRate.setValueAtTime(c.rate,c.start);src.playbackRate.linearRampToValueAtTime(c.endRate,end(c));
 const steps=Math.max(2,Math.min(4096,Math.ceil(c.duration*60)));const values=Float32Array.from({length:steps},(_,i)=>clamp(c.volume*envelope(i/(steps-1)*c.duration,c.duration,c.audioFadeIn,c.audioFadeOut),0,2));
 gain.gain.setValueCurveAtTime(values,c.start,c.duration);
 src.connect(filter);filter.connect(gain);gain.connect(audioCtx.destination);src.start(c.start);src.stop(end(c));
 }finally{input.dispose();done++;progress(.15*done/Math.max(1,list.length));}}
 aborted(signal);const rendered=await audioCtx.startRendering();aborted(signal);progress(.2);return rendered;
}
export async function exportOffline(p:Project,settings:ExportSettings,signal:AbortSignal,progress:(v:number)=>void):Promise<{blob:Blob;extension:string}>{
 if(!offlineAvailable())throw Error('WebCodecs is unavailable. Use real-time compatibility export.');
 const projectDuration=duration(p);if(!projectDuration)throw Error('Add clips before exporting.');
 const count=Math.ceil(projectDuration*settings.fps-1e-8),seconds=count/settings.fps;
 // Bounded in-memory output and audio mix: avoid silently exhausting the browser.
 if(seconds>600)throw Error('Frame-accurate export supports up to 10 minutes per job. Use real-time compatibility or export in sections.');
 const {width,height}=outputDimensions(p,settings.height),mp4=settings.format==='mp4',audioOnly=settings.format==='audio';
 const audioCodec:AudioCodec=mp4?'aac':'opus',bitrate=settings.bitrate*1e6;
 const videoCodecs:VideoCodec[]=mp4?['avc']:['vp9','vp8'];let codec:VideoCodec|undefined;
 if(!audioOnly)for(const v of videoCodecs){if(await canEncodeVideo(v,{width,height,bitrate,frameRate:settings.fps})){codec=v;break;}}
 if(!audioOnly&&!codec)throw Error('No supported WebCodecs video encoder for this format/dimensions. Try compatibility export or lower resolution.');
 if(!await canEncodeAudio(audioCodec,{numberOfChannels:2,sampleRate:RATE,bitrate:192000}))throw Error('Audio encoder unavailable for this format. Try WebM or compatibility mode.');
 aborted(signal);
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 const compositor=new Renderer(canvas,true),images=new Map<string,ImageBitmap>(),videos=new Map<string,VideoState>();
 const target=new BufferTarget(),output=new Output({format:mp4?new Mp4OutputFormat():new WebMOutputFormat(),target});
 const vsource=codec?new CanvasSource(canvas,{codec,bitrate,keyFrameInterval:2}):null;
 if(vsource)output.addVideoTrack(vsource,{frameRate:settings.fps});
 const asource=new AudioBufferSource({codec:audioCodec,bitrate:192000});output.addAudioTrack(asource);
 let audioTask:Promise<void>|undefined;
 const cancel=()=>{void output.cancel().catch(()=>{});for(const v of videos.values())v.input.dispose();};signal.addEventListener('abort',cancel,{once:true});
 try {
   // All audio is mixed on the project clock, not with media elements or a wall-clock recorder.
   const audio=await mixAudio(p,seconds,signal,progress);
   if(!audioOnly)for(const c of p.clips){
     aborted(signal);const track=p.tracks.find(t=>t.id===c.trackId);if(track?.hidden||!c.assetId||c.kind==='audio')continue;
     if(c.kind==='image'){const b=await getBlob(c.assetId);if(!b)throw Error('Missing image '+c.name);images.set(c.id,await createImageBitmap(b));}
     else if(c.kind==='video'){
       const input=await mediaInput(c.assetId);try{
       const track=await input.getPrimaryVideoTrack();if(!track||!await track.canDecode())throw Error('WebCodecs cannot decode video '+c.name+'. Try compatibility export.');
       const first=await track.getFirstTimestamp(),origin=Math.max(0,await input.getFirstTimestamp()),last=await track.computeDuration();
       const sink=new CanvasSink(track,{alpha:true,poolSize:3});
       const sequence=sink.canvasesAtTimestamps(activeFrames(c,settings.fps,count,origin,first,last))[Symbol.asyncIterator]();
       videos.set(c.id,{input,sequence,index:0});
       }catch(e){input.dispose();throw e;}
     }
   }
   aborted(signal);await output.start();
   const audioError:{value?:unknown}={};
   audioTask=asource.add(audio).then(()=>asource.close()).catch(e=>{audioError.value=e;});
   if(vsource)for(let i=0;i<count;i++){
      aborted(signal);if(audioError.value)throw audioError.value;const t=i/settings.fps;const sources=new Map<string,FrameSource>(images);
      for(const c of p.clips){if(c.start>t+1e-6||t>=end(c)-1e-6)continue;const v=videos.get(c.id);if(!v)continue;
       const sample=await v.sequence.next();if(!sample.done&&sample.value)v.last=sample.value.canvas;if(v.last)sources.set(c.id,v.last);
       else throw Error('Could not decode a frame for '+c.name+'.');
      }
      compositor.renderFrames(p,t,sources);await vsource.add(t,1/settings.fps,{keyFrame:i%Math.max(1,Math.round(settings.fps*2))===0});
      progress(.2+.75*(i+1)/count);
      if(i%8===0)await new Promise<void>(resolve=>setTimeout(resolve,0));
   }
   vsource?.close();await audioTask;if(audioError.value)throw audioError.value;
   aborted(signal);progress(.97);await output.finalize();aborted(signal);
   if(!target.buffer)throw Error('Encoder did not return a file.');
   progress(1);return {blob:new Blob([target.buffer],{type:mp4?'video/mp4':audioOnly?'audio/webm':'video/webm'}),extension:mp4?'mp4':'webm'};
 }catch(e){if(output.state!=='finalized'&&output.state!=='canceled')await output.cancel().catch(()=>{});if(signal.aborted)throw new DOMException('Cancelled','AbortError');throw e;}
 finally{signal.removeEventListener('abort',cancel);compositor.dispose();for(const v of videos.values())v.input.dispose();for(const img of images.values())img.close();if(audioTask)void audioTask.catch(()=>{});}
}
