import {Project,Clip,Asset,Track,sourceFits,end} from './model';
const validId=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=160;
const str=(x:unknown,max=500)=>typeof x==='string'&&x.length<=max;
const finite=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const distinct=(xs:{id:string}[])=>new Set(xs.map(x=>x.id)).size===xs.length;
export function validateProject(raw:unknown):Project{
 const p=raw as Project;
 const bad=(detail:string):never=>{throw Error('Invalid project archive: '+detail);};
 if(!p||p.version!==1||!validId(p.id)||!str(p.name)||!finite(p.width,64,4096)||!finite(p.height,64,4096)||!Number.isInteger(p.width)||!Number.isInteger(p.height)||!finite(p.fps,24,60)||!Number.isInteger(p.fps)||!Array.isArray(p.tracks)||!Array.isArray(p.assets)||!Array.isArray(p.clips)||p.tracks.length>256||p.assets.length>10000||p.clips.length>30000)bad('unsupported project metadata');
 if(p.tracks.some(t=>!t||!validId(t.id)||!str(t.name)||!['visual','audio'].includes(t.kind)||typeof t.locked!=='boolean'||typeof t.hidden!=='boolean'||typeof t.muted!=='boolean')||!distinct(p.tracks))bad('invalid or duplicate tracks');
 if(p.assets.some(a=>!a||!validId(a.id)||!str(a.name)||!['video','audio','image'].includes(a.kind)||!finite(a.duration,.001,86400)||!finite(a.width,0,32768)||!finite(a.height,0,32768)||!str(a.mime,200)||a.thumb!==undefined&&(!str(a.thumb,1000000)||!a.thumb.startsWith('data:image/'))||a.wave!==undefined&&(!Array.isArray(a.wave)||a.wave.length>2000||a.wave.some(v=>!finite(v,0,1))))||!distinct(p.assets))bad('invalid or duplicate media entries');
 const numbers:[keyof Clip,number,number][]=[['start',0,86400],['duration',1/p.fps-1e-6,86400],['inPoint',0,86400],['rate',.0625,16],['endRate',.0625,16],['x',-2000,2000],['y',-2000,2000],['scale',.001,100],['rotation',-10000,10000],['opacity',0,1],['volume',0,2],['fadeIn',0,86400],['fadeOut',0,86400],['audioFadeIn',0,86400],['audioFadeOut',0,86400],['brightness',0,500],['contrast',0,500],['saturation',0,500],['temperature',-100,100],['blur',0,500],['shake',0,1000],['noise',0,100],['crop',0,45],['chromaTolerance',0,350],['fontSize',1,2000]];
 const bools:(keyof Clip)[]=['freeze','flipX','flipY','muted','chroma','shadow','outline'];
 const tracks=new Map(p.tracks.map(t=>[t.id,t]));const assets=new Map(p.assets.map(a=>[a.id,a]));
 for(const c of p.clips){
  if(!c||!validId(c.id)||!str(c.name)||!['video','audio','image','text'].includes(c.kind)||!tracks.has(c.trackId)||tracks.get(c.trackId)?.kind!==(c.kind==='audio'?'audio':'visual')||numbers.some(([k,min,max])=>!finite(c[k],min,max))||bools.some(k=>typeof c[k]!=='boolean')||!str(c.text,200000)||!str(c.font,200)||!str(c.color,100)||!str(c.background,100)||!str(c.blend,50)||!str(c.align,20)||!/^#[0-9a-f]{6}$/i.test(c.chromaColor)||!['fade','slide','zoom'].includes(c.transition)||!['none','circle','rectangle'].includes(c.mask)||!Array.isArray(c.keyframes)||c.keyframes.length>20000)bad('invalid clip properties');
  if(c.kind!=='text'&&(!validId(c.assetId)||!assets.has(c.assetId)||!sourceFits(p,c)))bad('clip source missing or timeline exceeds source');
  if(c.keyframes.some(k=>!k||!finite(k.time,0,c.duration+1e-5)||!finite(k.x,-2000,2000)||!finite(k.y,-2000,2000)||!finite(k.scale,.001,100)||!finite(k.rotation,-10000,10000)||!finite(k.opacity,0,1)))bad('invalid keyframe');
  if(c.lut){const lut=c.lut;if(!str(lut.name)||!Number.isInteger(lut.size)||lut.size<2||lut.size>65||!Array.isArray(lut.values)||lut.values.length!==lut.size**3*3||lut.values.some(v=>!finite(v,-10000,10000))||!Array.isArray(lut.min)||!Array.isArray(lut.max)||lut.min.length!==3||lut.max.length!==3||lut.min.some((v,i)=>!finite(v,-10000,10000)||!finite(lut.max[i],-10000,10000)||v>=lut.max[i]))bad('invalid color lookup table');}
 }
 if(!distinct(p.clips))bad('duplicate clips');
 for(const t of p.tracks){const clips=p.clips.filter(c=>c.trackId===t.id).sort((a,b)=>a.start-b.start);if(clips.some((c,i)=>i>0&&end(clips[i-1])>c.start+1e-5))bad('overlapping clips on the same lane');}
 if(p.markers!==undefined&&(!Array.isArray(p.markers)||p.markers.length>100000||p.markers.some(m=>!finite(m,0,86400))))bad('invalid markers');
 return p;
}
