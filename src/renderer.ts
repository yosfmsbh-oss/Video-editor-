import {GPUProcessor,effectsNeedGPU} from './gpu';
import {applyLUT} from './lut';
import {Clip,Project,clamp,duration,end,envelope,sourceTime,rateAt,transformAt} from './model';
import {mediaURL} from './storage';
import {once} from './media';
export type FrameSource=HTMLMediaElement|HTMLImageElement|ImageBitmap|HTMLCanvasElement|OffscreenCanvas;
type Entry={id:string;el:HTMLMediaElement|HTMLImageElement;gain?:GainNode;highpass?:BiquadFilterNode;source?:MediaElementAudioSourceNode;target?:number};
export class Renderer {
 private entries=new Map<string,Entry>();private ctx:CanvasRenderingContext2D;private audio?:AudioContext;private destination?:MediaStreamAudioDestinationNode;private temp=document.createElement('canvas');private disposed=false;private gpu?:GPUProcessor;private gpuFailed=false;private pending=new Map<string,Promise<void>>();
 constructor(public canvas:HTMLCanvasElement,private exporting=false,private onError:(m:string)=>void=()=>{}){this.ctx=canvas.getContext('2d',{alpha:false})!;this.canvas.dataset.pipeline='canvas2d';}
 async enableAudio(){if(!this.audio){this.audio=new AudioContext();if(this.exporting)this.destination=this.audio.createMediaStreamDestination();for(const e of this.entries.values())this.connect(e);}await this.audio.resume();}
 get audioStream(){return this.destination?.stream;}
 private connect(e:Entry){if(!this.audio||!(e.el instanceof HTMLMediaElement)||e.gain)return;e.source=this.audio.createMediaElementSource(e.el);e.gain=this.audio.createGain();e.gain.gain.value=0;e.highpass=this.audio.createBiquadFilter();e.highpass.type='highpass';e.highpass.frequency.value=0;e.source.connect(e.highpass);e.highpass.connect(e.gain);e.gain.connect(this.destination??this.audio.destination);e.el.muted=false;}
 private async load(c:Clip,proxy=false){if(!c.assetId||this.entries.has(c.id))return;const existing=this.pending.get(c.id);if(existing)return existing;
 const task=(async()=>{const url=await mediaURL(proxy&&!this.exporting?c.assetId!+':proxy':c.assetId!);if(this.disposed)return;
 if(c.kind==='image'){const el=new Image();el.src=url;await el.decode();if(!this.disposed)this.entries.set(c.id,{id:proxy&&!this.exporting?c.assetId!+':proxy':c.assetId!,el});}
 else{const el=document.createElement(c.kind==='audio'?'audio':'video');el.preload='auto';el.muted=true;if(el instanceof HTMLVideoElement)el.playsInline=true;const e:Entry={id:proxy&&!this.exporting?c.assetId!+':proxy':c.assetId!,el};el.src=url;
 try{await once(el,'loadeddata');if(this.disposed){el.removeAttribute('src');el.load();return;}this.entries.set(c.id,e);this.connect(e);}catch(err){el.removeAttribute('src');el.load();throw err;}}
 })();this.pending.set(c.id,task);try{await task;}finally{this.pending.delete(c.id);}
 }
 async prepare(p:Project){await Promise.all(p.clips.filter(c=>c.kind!=='text').map(c=>this.load(c,false)));}
 prune(p:Project){const ids=new Set(p.clips.map(c=>c.id));for(const [id,e] of this.entries){if(!ids.has(id)||(!this.exporting&&e.id!==(p.clips.find(c=>c.id===id)?.assetId+(p.assets.find(a=>a.id===p.clips.find(c=>c.id===id)?.assetId)?.proxy?':proxy':'')))){if(e.el instanceof HTMLMediaElement){e.el.pause();e.el.removeAttribute('src');e.el.load();}e.source?.disconnect();e.highpass?.disconnect();e.gain?.disconnect();this.entries.delete(id);}}}
 async seek(p:Project,t:number){await Promise.all(p.clips.filter(c=>c.kind!=='text'&&t>=c.start&&t<end(c)).map(async c=>{await this.load(c,!!p.assets.find(a=>a.id===c.assetId)?.proxy);const e=this.entries.get(c.id);if(e?.el instanceof HTMLMediaElement){const el=e.el;const target=clamp(sourceTime(c,t-c.start),0,Math.max(0,el.duration-.002));el.pause();if(Math.abs(el.currentTime-target)>.005){const wait=once(el,'seeked',10000);el.currentTime=target;await wait;}}}));}
 pause(){for(const e of this.entries.values()){if(e.el instanceof HTMLMediaElement)e.el.pause();if(e.gain)e.gain.gain.value=0;}}
 render(p:Project,t:number,playing:boolean){if(this.disposed)return;const ctx=this.ctx,w=this.canvas.width,h=this.canvas.height;ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.filter='none';ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
 const active=p.tracks.slice().reverse().flatMap(track=>track.hidden?[]:p.clips.filter(c=>c.trackId===track.id&&c.start<=t+1e-6&&t<end(c)-1e-6).map(c=>({c,track})));
 const ids=new Set(active.map(({c})=>c.id));for(const [id,e] of this.entries){if(!ids.has(id)){if(e.el instanceof HTMLMediaElement)e.el.pause();if(e.gain)e.gain.gain.value=0;}}
 for(const {c,track} of active){const local=clamp(t-c.start,0,c.duration);let e=this.entries.get(c.id);if(c.kind!=='text'&&!e){if(!this.pending.has(c.id))void this.load(c,!!p.assets.find(a=>a.id===c.assetId)?.proxy).catch(err=>this.onError(err.message));continue;}
 if(e?.el instanceof HTMLMediaElement){
 const el=e.el,target=clamp(sourceTime(c,local),0,Math.max(0,el.duration-.002));const rate=rateAt(c,local);
 if(playing&&!c.freeze){if(Math.abs(el.currentTime-target)>.18&&!el.seeking)el.currentTime=target;el.playbackRate=clamp(rate,.0625,16);el.preservesPitch=false;if(el.paused)void el.play().catch(err=>this.onError('Playback: '+err.message));}
 else{el.pause();if(!el.seeking&&Math.abs(el.currentTime-target)>.008)el.currentTime=target;}
 if(e.highpass)e.highpass.frequency.value=c.highpass??0;if(e.gain)e.gain.gain.value=playing&&!c.freeze&&!c.muted&&!track.muted?clamp(c.volume*envelope(local,c.duration,c.audioFadeIn,c.audioFadeOut),0,2):0;
 }
 if(c.kind!=='audio')this.draw(c,e?.el,local,w,h);
 }}
 renderFrames(p:Project,t:number,sources:ReadonlyMap<string,FrameSource>){const ctx=this.ctx,w=this.canvas.width,h=this.canvas.height;ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.filter='none';ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);for(const track of p.tracks.slice().reverse()){if(track.hidden)continue;for(const c of p.clips){if(c.trackId===track.id&&c.kind!=='audio'&&c.start<=t+1e-6&&t<end(c)-1e-6)this.draw(c,sources.get(c.id),clamp(t-c.start,0,c.duration),w,h);}}}
 private draw(c:Clip,el:FrameSource|undefined,t:number,w:number,h:number){const ctx=this.ctx,v=transformAt(c,t),fade=envelope(t,c.duration,c.fadeIn,c.fadeOut);ctx.save();ctx.globalAlpha=clamp(v.opacity*(c.transition==='fade'?fade:1),0,1);ctx.globalCompositeOperation=c.blend;const shake=c.shake*Math.sin(t*53);const slide=c.transition==='slide'?(1-fade)*w:0;ctx.translate(w/2+v.x*w/100+shake*w/1920+slide,h/2+v.y*h/100);ctx.rotate(v.rotation*Math.PI/180);const zoom=c.transition==='zoom'?.75+.25*fade:1;ctx.scale(v.scale*zoom*(c.flipX?-1:1),v.scale*zoom*(c.flipY?-1:1));
 const scale=h/1080;
 ctx.filter=`brightness(${c.brightness}%) contrast(${c.contrast}%) saturate(${c.saturation}%) blur(${c.blur*scale}px) ${c.temperature?'sepia('+Math.abs(c.temperature)*.4+'%) hue-rotate('+ (c.temperature<0?175:345)+'deg)':''}`;
 if(c.kind==='text'){
 const size=c.fontSize*scale;ctx.font=`600 ${size}px "${c.font.replace(/["\\]/g,'')}", sans-serif`;ctx.textAlign=c.align;ctx.textBaseline='middle';ctx.direction=/[\u0600-\u06ff]/.test(c.text)?'rtl':'ltr';const lines=c.text.split('\n');const lineH=size*1.25;const x=c.align==='left'?-w*.43:c.align==='right'?w*.43:0;const mw=Math.min(w*.9,Math.max(...lines.map(l=>ctx.measureText(l).width)));const y=-(lines.length-1)*lineH/2;
 if(c.background!=='transparent'){ctx.fillStyle=c.background;const bx=c.align==='left'?x:c.align==='right'?x-mw:x-mw/2;ctx.fillRect(bx-size*.22,y-lineH/2,mw+size*.44,lines.length*lineH);}
 if(c.shadow){ctx.shadowColor='#000a';ctx.shadowBlur=8*scale;ctx.shadowOffsetY=3*scale;}ctx.fillStyle=c.color;ctx.strokeStyle='#000';ctx.lineWidth=3*scale;lines.forEach((l,i)=>{if(c.outline)ctx.strokeText(l,x,y+i*lineH,w*.9);ctx.fillText(l,x,y+i*lineH,w*.9);});
 }else if(el){
 const sw=el instanceof HTMLVideoElement?el.videoWidth:el instanceof HTMLImageElement?el.naturalWidth:'width' in el?el.width:0,sh=el instanceof HTMLVideoElement?el.videoHeight:el instanceof HTMLImageElement?el.naturalHeight:'height' in el?el.height:0;
 if(sw&&sh&&(!(el instanceof HTMLMediaElement)||el.readyState>=2)){const factor=Math.min(w/sw,h/sh),dw=sw*factor,dh=sh*factor;const crop=clamp(c.crop,0,45)/100;const cw=sw*(1-crop*2),ch=sh*(1-crop*2);
 if(c.mask!=='none'){ctx.beginPath();if(c.mask==='circle')ctx.ellipse(0,0,dw*.48,dh*.48,0,0,Math.PI*2);else ctx.rect(-dw*.4,-dh*.4,dw*.8,dh*.8);ctx.clip();}
 if(effectsNeedGPU(c)&&!this.gpuFailed){try{this.gpu??=new GPUProcessor();const result=this.gpu.process(el as TexImageSource,dw,dh,c,t,crop);this.canvas.dataset.pipeline='webgl2';ctx.filter='none';ctx.drawImage(result,-dw/2,-dh/2,dw,dh);ctx.restore();return;}catch{this.gpu?.dispose();this.gpu=undefined;this.gpuFailed=true;this.canvas.dataset.pipeline='canvas2d';}}
 if(c.chroma||c.noise||c.lut){const tw=Math.max(1,Math.round(dw)),th=Math.max(1,Math.round(dh));if(this.temp.width!==tw||this.temp.height!==th){this.temp.width=tw;this.temp.height=th;}const tc=this.temp.getContext('2d',{willReadFrequently:true})!;tc.clearRect(0,0,tw,th);tc.drawImage(el as CanvasImageSource,sw*crop,sh*crop,cw,ch,0,0,tw,th);const pix=tc.getImageData(0,0,tw,th),d=pix.data;const color=parseInt(c.chromaColor.slice(1),16),r=color>>16,g=color>>8&255,b=color&255;for(let i=0;i<d.length;i+=4){if(c.chroma){const dist=Math.hypot(d[i]-r,d[i+1]-g,d[i+2]-b);d[i+3]=255*clamp((dist-c.chromaTolerance)/35,0,1);}if(c.noise){const n=(Math.random()-.5)*c.noise;d[i]+=n;d[i+1]+=n;d[i+2]+=n;}}if(c.lut)applyLUT(d,c.lut,c.lutStrength??1);tc.putImageData(pix,0,0);ctx.drawImage(this.temp,-dw/2,-dh/2,dw,dh);}
 else ctx.drawImage(el as CanvasImageSource,sw*crop,sh*crop,cw,ch,-dw/2,-dh/2,dw,dh);
 }
 }ctx.restore();}
 dispose(){this.disposed=true;this.gpu?.dispose();this.pause();for(const e of this.entries.values()){if(e.el instanceof HTMLMediaElement){e.el.removeAttribute('src');e.el.load();}e.source?.disconnect();e.highpass?.disconnect();e.gain?.disconnect();}this.entries.clear();void this.audio?.close();}
}
export type ExportSettings={height:number;fps:number;bitrate:number;format:'webm'|'mp4'|'audio'};
export function supportedFormat(format:ExportSettings['format']){if(!globalThis.MediaRecorder)return '';const types=format==='mp4'?['video/mp4;codecs=avc1.42001f,mp4a.40.2','video/mp4']:format==='audio'?['audio/webm;codecs=opus','audio/mp4','audio/webm']:['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'];return types.find(t=>MediaRecorder.isTypeSupported(t))??'';}
export async function exportVideo(p:Project,settings:ExportSettings,signal:AbortSignal,onProgress:(v:number)=>void):Promise<{blob:Blob;extension:string}>{
 const d=duration(p);if(!d)throw Error('Add clips before exporting.');const mime=supportedFormat(settings.format);if(!mime)throw Error('This format is not supported by your browser.');
 const canvas=document.createElement('canvas');const ratio=p.width/p.height;const short=settings.height;const width=ratio>=1?short*ratio:short,height=ratio>=1?short:short/ratio;const scale=Math.min(1,4096/Math.max(width,height));canvas.width=Math.max(2,Math.round(width*scale/2)*2);canvas.height=Math.max(2,Math.round(height*scale/2)*2);
 const r=new Renderer(canvas,true);let recorder:MediaRecorder|undefined;let stream:MediaStream|undefined;let raf=0;let abortHandler:()=>void=()=>{};
 const cancelled=new Promise<never>((_,reject)=>{if(signal.aborted)reject(new DOMException('Cancelled','AbortError'));else signal.addEventListener('abort',()=>reject(new DOMException('Cancelled','AbortError')),{once:true});});
 try{await r.enableAudio();await Promise.race([r.prepare(p),cancelled]);if(signal.aborted)throw new DOMException('Cancelled','AbortError');await r.seek(p,0);r.render(p,0,false);
 stream=settings.format==='audio'?new MediaStream(r.audioStream!.getAudioTracks()):canvas.captureStream(settings.fps);if(settings.format!=='audio')r.audioStream?.getAudioTracks().forEach(t=>stream!.addTrack(t));
 recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:settings.bitrate*1e6,audioBitsPerSecond:192000});const chunks:Blob[]=[];recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
 const result=await new Promise<Blob>((resolve,reject)=>{recorder!.onerror=()=>reject(Error('Recording failed.'));recorder!.onstop=()=>signal.aborted?reject(new DOMException('Cancelled','AbortError')):resolve(new Blob(chunks,{type:recorder!.mimeType}));abortHandler=()=>{cancelAnimationFrame(raf);r.pause();if(recorder!.state!=='inactive')recorder!.stop();else reject(new DOMException('Cancelled','AbortError'));};signal.addEventListener('abort',abortHandler,{once:true});
 recorder!.start(250);const began=performance.now();let last=-1;const tick=(now:number)=>{const t=(now-began)/1000;if(t>=d){r.pause();onProgress(1);recorder!.stop();return;}const f=Math.floor(t*settings.fps);if(f!==last){last=f;r.render(p,t,true);onProgress(t/d);}raf=requestAnimationFrame(tick);};raf=requestAnimationFrame(tick);});
 return {blob:result,extension:mime.includes('mp4')?(settings.format==='audio'?'m4a':'mp4'):'webm'};
 }finally{signal.removeEventListener('abort',abortHandler);cancelAnimationFrame(raf);if(recorder&&recorder.state!=='inactive')recorder.stop();stream?.getTracks().forEach(t=>t.stop());r.dispose();}
}
