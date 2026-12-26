import type {LUT} from './lut';
export type Kind = 'video'|'audio'|'image'|'text';
export type TrackKind = 'visual'|'audio';
export type Asset = {id:string;name:string;kind:Exclude<Kind,'text'>;duration:number;width:number;height:number;mime:string;thumb?:string;wave?:number[];proxy?:boolean;alpha?:boolean};
export type Transform = {x:number;y:number;scale:number;rotation:number;opacity:number};
export type Keyframe = Transform & {time:number};
export type Clip = Transform & {
 id:string;assetId?:string;name:string;kind:Kind;trackId:string;start:number;duration:number;inPoint:number;rate:number;endRate:number;freeze:boolean;flipX:boolean;flipY:boolean;
 volume:number;muted:boolean;highpass?:number;lut?:LUT;lutStrength?:number;audioFadeIn:number;audioFadeOut:number;fadeIn:number;fadeOut:number;transition:'fade'|'slide'|'zoom';brightness:number;contrast:number;saturation:number;temperature:number;blur:number;shake:number;noise:number;blend:GlobalCompositeOperation;crop:number;mask:'none'|'circle'|'rectangle';chroma:boolean;chromaColor:string;chromaTolerance:number;
 text:string;font:string;fontSize:number;color:string;align:CanvasTextAlign;background:string;shadow:boolean;outline:boolean;keyframes:Keyframe[];
};
export type Track = {id:string;name:string;kind:TrackKind;locked:boolean;hidden:boolean;muted:boolean};
export type Project = {version:1;id:string;name:string;width:number;height:number;fps:number;assets:Asset[];tracks:Track[];clips:Clip[];updated:number;markers?:number[]};
export const uid=()=>globalThis.crypto?.randomUUID?.()??Math.random().toString(36).slice(2);
export const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
export const end=(c:Clip)=>c.start+c.duration;
export const duration=(p:Project)=>Math.max(0,...p.clips.map(end));
export const frame=(n:number,fps:number)=>Math.round(n*fps)/fps;
export const makeTrack=(kind:TrackKind,n:number):Track=>({id:uid(),kind,name:kind==='audio'?'Audio '+n:'Video '+n,locked:false,hidden:false,muted:false});
export function createProject(name='Untitled project'):Project {
 return {version:1,id:uid(),name,width:1920,height:1080,fps:30,assets:[],tracks:[makeTrack('visual',1),makeTrack('visual',2),makeTrack('audio',1)],clips:[],updated:Date.now()};
}
export function makeClip(kind:Kind,trackId:string,start:number,d:number,asset?:Asset):Clip {
 return {id:uid(),kind,trackId,name:asset?.name??'Text',assetId:asset?.id,start,duration:d,inPoint:0,rate:1,endRate:1,freeze:false,x:0,y:0,scale:1,rotation:0,opacity:1,flipX:false,flipY:false,volume:1,muted:false,audioFadeIn:0,audioFadeOut:0,fadeIn:0,fadeOut:0,transition:'fade',brightness:100,contrast:100,saturation:100,temperature:0,blur:0,shake:0,noise:0,blend:'source-over',crop:0,mask:'none',chroma:false,chromaColor:'#00ff00',chromaTolerance:85,text:'Your title',font:'Arial',fontSize:64,color:'#ffffff',align:'center',background:'transparent',shadow:true,outline:false,keyframes:[]};
}
export function canPlace(p:Project,c:Clip,trackId=c.trackId,start=c.start,d=c.duration) {
 const t=p.tracks.find(t=>t.id===trackId);
 return Number.isFinite(start)&&Number.isFinite(d)&&!!t&&!t.locked&&(c.kind==='audio'?t.kind==='audio':t.kind==='visual')&&start>=0&&d>=1/p.fps-1e-6&&!p.clips.some(o=>o.id!==c.id&&o.trackId===trackId&&start<end(o)-1e-6&&start+d>o.start+1e-6);
}
// Rate integrated over the clip, in source seconds.
export function sourceDelta(c:Clip,t:number) {const u=clamp(t,0,c.duration);return c.freeze?0:c.rate*u+(c.endRate-c.rate)*u*u/(2*c.duration);}
export const sourceTime=(c:Clip,t:number)=>c.inPoint+sourceDelta(c,t);
export const rateAt=(c:Clip,t:number)=>c.freeze?0:c.rate+(c.endRate-c.rate)*clamp(t/c.duration,0,1);
export function sourceFits(p:Project,c:Clip) {
 if(c.kind==='text'||c.kind==='image')return true;
 const a=p.assets.find(a=>a.id===c.assetId);
 return !!a&&c.inPoint>=-1e-6&&c.inPoint+sourceDelta(c,c.duration)<=a.duration+0.001;
}
export function addClip(p:Project,c:Clip,preferred?:string):Project {
 let tracks=p.tracks.slice();const candidates=tracks.filter(t=>t.kind===(c.kind==='audio'?'audio':'visual')&&!t.locked);
 const choices=preferred?candidates.filter(t=>t.id===preferred):c.kind==='text'?candidates.filter((t)=>!p.tracks.slice(0,p.tracks.findIndex(o=>o.id===t.id)).some(above=>p.clips.some(o=>o.trackId===above.id&&o.kind!=='audio'&&c.start<end(o)&&end(c)>o.start))):candidates;
 let t=choices.find(t=>canPlace(p,c,t.id));
 if(!t && preferred) throw Error('The target track is locked, incompatible, or occupied.');
 if(!t){t=makeTrack(c.kind==='audio'?'audio':'visual',candidates.length+1);tracks=t.kind==='visual'?[t,...tracks]:[...tracks,t];}
 const result={...c,trackId:t.id};if(!sourceFits(p,result))throw Error('The clip exceeds the source media.');
 return {...p,tracks,clips:[...p.clips,result]};
}
export function trimClip(p:Project,id:string,edge:'left'|'right',time:number):Project {
 const c=p.clips.find(c=>c.id===id);if(!c)return p;
 const t=frame(time,p.fps);let n:Clip;
 if(edge==='left') {
   const d=t-c.start;
   // Negative extension uses the starting rate; positive trim preserves source mapping.
   n={...c,start:t,duration:end(c)-t,inPoint:(c.kind==='text'||c.kind==='image')?0:c.inPoint+(d<0?(c.freeze?0:d*c.rate):sourceDelta(c,d)),rate:d<0?c.rate:rateAt(c,d)||c.rate,keyframes:c.keyframes.filter(k=>k.time>=d).map(k=>({...k,time:k.time-d}))};
 } else {
   const d=t-c.start;n={...c,duration:d,endRate:d<=c.duration?rateAt(c,d)||c.endRate:c.endRate,keyframes:c.keyframes.filter(k=>k.time<=d)};
 }
 if(!canPlace(p,n)||!sourceFits(p,n))throw Error('Trim exceeds source bounds or overlaps another clip.');
 return replaceClip(p,n);
}
export function replaceClip(p:Project,c:Clip):Project {
 if(!canPlace(p,c)||!sourceFits(p,c))throw Error('Clip cannot fit at that position or duration.');
 return {...p,clips:p.clips.map(o=>o.id===c.id?c:o)};
}
export function splitClip(p:Project,id:string,time:number):Project {
 const c=p.clips.find(c=>c.id===id);if(!c||p.tracks.find(t=>t.id===c.trackId)?.locked)return p;
 const d=frame(time-c.start,p.fps);if(d<1/p.fps||c.duration-d<1/p.fps)return p;
 const mid=rateAt(c,d)||c.rate;const k=transformAt(c,d);
 const a={...c,duration:d,endRate:mid,keyframes:c.keyframes.length?[...c.keyframes.filter(k=>k.time<d),{...k,time:d}]:[]};
 const b={...c,id:uid(),start:c.start+d,duration:c.duration-d,inPoint:c.kind==='text'||c.kind==='image'?0:sourceTime(c,d),rate:mid,keyframes:c.keyframes.length?[{...k,time:0},...c.keyframes.filter(k=>k.time>d).map(k=>({...k,time:k.time-d}))]:[]};
 return {...p,clips:p.clips.flatMap(o=>o.id===id?[a,b]:[o])};
}
export function mergeNext(p:Project,id:string):Project {
 const c=p.clips.find(c=>c.id===id);if(!c||p.tracks.find(t=>t.id===c.trackId)?.locked)throw Error('Select an unlocked clip.');
 const n=p.clips.find(o=>o.id!==id&&o.trackId===c.trackId&&Math.abs(o.start-end(c))<1e-5);
 if(!n||c.assetId!==n.assetId||c.kind!==n.kind||c.freeze||n.freeze||Math.abs(c.rate-c.endRate)>1e-6||c.rate!==n.rate||n.rate!==n.endRate||Math.abs(sourceTime(c,c.duration)-n.inPoint)>1e-4)throw Error('Merge requires adjacent continuous clips from the same source with constant speed.');
 const ignored=new Set(['id','start','duration','inPoint','keyframes']);
 if(Object.keys(c).some(k=>!ignored.has(k)&&JSON.stringify(c[k as keyof Clip])!==JSON.stringify(n[k as keyof Clip])))throw Error('Clips must have matching properties.');
 if(c.fadeIn||c.fadeOut||c.audioFadeIn||c.audioFadeOut||c.keyframes.length||n.keyframes.length)throw Error('Remove fades and keyframes before merging.');
 return {...p,clips:p.clips.filter(o=>o.id!==n.id).map(o=>o.id===id?{...c,duration:c.duration+n.duration}:o)};
}
export function snapTime(p:Project,time:number,threshold:number,exclude?:string) {
 let best=Math.max(0,frame(time,p.fps)),dist=threshold;
 for(const t of [0,...(p.markers??[]),...p.clips.filter(c=>c.id!==exclude).flatMap(c=>[c.start,end(c)])]){const delta=Math.abs(t-time);if(delta<=dist){dist=delta;best=t;}}
 return best;
}
export function transformAt(c:Clip,t:number):Transform {
 const base={x:c.x,y:c.y,scale:c.scale,rotation:c.rotation,opacity:c.opacity};
 const ks=[...c.keyframes].sort((a,b)=>a.time-b.time);if(!ks.length)return base;
 const left=ks.filter(k=>k.time<=t).at(-1)??{...base,time:0},right=ks.find(k=>k.time>t);
 if(!right)return {...left};const f=clamp((t-left.time)/(right.time-left.time),0,1);
 return Object.fromEntries((Object.keys(base) as (keyof Transform)[]).map(k=>[k,left[k]+(right[k]-left[k])*f])) as Transform;
}
export function envelope(t:number,d:number,fi:number,fo:number){return Math.min(1,fi>0?t/fi:1,fo>0?(d-t)/fo:1);}
export function timecode(s:number,fps=30){const f=Math.max(0,Math.floor(s*fps+1e-5));return [Math.floor(f/(fps*3600)),Math.floor(f/(fps*60))%60,Math.floor(f/fps)%60,f%fps].map(x=>String(x).padStart(2,'0')).join(':');}
export function parseSRT(s:string){
 const parse=(v:string)=>{const [h,m,sec]=v.trim().replace(',','.').split(':').map(Number);return h*3600+m*60+sec;};
 return s.trim().replace(/\r/g,'').split(/\n\s*\n/).flatMap(block=>{const lines=block.split('\n');const i=lines.findIndex(l=>l.includes('-->'));if(i<0)return [];const [a,b]=lines[i].split('-->');const start=parse(a),finish=parse(b.split(' ')[0]||b.trim().split(' ')[0]);const text=lines.slice(i+1).join('\n');return Number.isFinite(start)&&Number.isFinite(finish)&&finish>start&&start>=0&&text?[{start,duration:finish-start,text}]:[];});
}
export function formatSRT(clips:Clip[]){const fmt=(n:number)=>{const x=Math.round(n*1000);return [Math.floor(x/3600000),Math.floor(x/60000)%60,Math.floor(x/1000)%60].map(v=>String(v).padStart(2,'0')).join(':')+','+String(x%1000).padStart(3,'0');};return clips.filter(c=>c.kind==='text').sort((a,b)=>a.start-b.start).map((c,i)=>`${i+1}\n${fmt(c.start)} --> ${fmt(end(c))}\n${c.text}`).join('\n\n');}
/** Overlap two adjacent clips non-destructively; ripple following clips on the same track only.
 * A dedicated incoming lane above the original preserves the draw order of other tracks.
 */
export function overlapTransition(p:Project,id:string,seconds:number,style:'fade'|'slide'|'zoom'='fade'):Project{
 const a=p.clips.find(c=>c.id===id);if(!a)throw Error('Select the outgoing clip.');
 const track=p.tracks.find(t=>t.id===a.trackId);if(!track||track.locked)throw Error('Unlock the track first.');
 const b=p.clips.find(c=>c.id!==id&&c.trackId===a.trackId&&Math.abs(c.start-end(a))<.5/p.fps);
 if(!b)throw Error('A transition requires a directly adjacent next clip on the same track.');
 const d=frame(Math.min(seconds,a.duration/2,b.duration/2),p.fps);
 if(!Number.isFinite(d)||d<1/p.fps)throw Error('The clips are too short for this transition.');
 const incomingTrack=makeTrack(track.kind,p.tracks.filter(t=>t.kind===track.kind).length+1);incomingTrack.name='Transition';
 const index=p.tracks.findIndex(t=>t.id===track.id),tracks=[...p.tracks.slice(0,index),incomingTrack,...p.tracks.slice(index)];
 const out={...a,audioFadeOut:d};
 const incoming={...b,trackId:incomingTrack.id,start:end(a)-d,transition:style,fadeIn:track.kind==='visual'?d:b.fadeIn,audioFadeIn:d};
 const clips=p.clips.map(c=>c.id===a.id?out:c.id===b.id?incoming:c.trackId===track.id&&c.start>=end(b)-1e-5?{...c,start:c.start-d}:c);
 return {...p,tracks,clips};
}
