import {describe,it,expect} from 'vitest';
import {createProject,makeClip,addClip,splitClip,trimClip,mergeNext,replaceClip,sourceTime,sourceDelta,rateAt,snapTime,transformAt,parseSRT,formatSRT,duration,Asset} from '../src/model';
const asset:Asset={id:'a',kind:'video',name:'test.webm',duration:10,width:320,height:180,mime:'video/webm'};
function fixture(){const p={...createProject(),assets:[asset]};const c=makeClip('video',p.tracks[0].id,0,10,asset);return {p:addClip(p,c),c};}
describe('non-destructive timeline',()=>{
 it('trims source time without modifying media',()=>{const {p,c}=fixture();const n=trimClip(p,c.id,'left',2);expect(n.clips[0].inPoint).toBe(2);expect(n.clips[0].duration).toBe(8);expect(p.clips[0].duration).toBe(10);expect(n.assets[0]).toBe(asset);});
 it('splits and rejoins continuous media',()=>{const {p,c}=fixture();const n=splitClip(p,c.id,4);expect(n.clips).toHaveLength(2);expect(n.clips[1].inPoint).toBe(4);expect(mergeNext(n,c.id).clips[0].duration).toBe(10);});
 it('preserves source mapping at a ramp split',()=>{const {p,c}=fixture();const ramp={...c,rate:.5,endRate:1.5};const n=splitClip({...p,clips:[ramp]},c.id,4);expect(n.clips[1].inPoint).toBeCloseTo(sourceTime(ramp,4));expect(sourceTime(n.clips[1],3)).toBeCloseTo(sourceTime(ramp,7));expect(rateAt(n.clips[0],4)).toBeCloseTo(rateAt(ramp,4));});
 it('rejects source overrun, overlap, and locked edits',()=>{const {p,c}=fixture();expect(()=>replaceClip(p,{...c,duration:12})).toThrow();const b=makeClip('video',c.trackId,11,2,asset);const n=addClip(p,b,c.trackId);expect(()=>replaceClip(n,{...b,start:9})).toThrow();expect(()=>replaceClip({...p,tracks:p.tracks.map(t=>({...t,locked:true}))},{...c,start:1})).toThrow();});
 it('snaps boundaries and calculates duration',()=>{const {p}=fixture();expect(snapTime(p,9.96,.1)).toBe(10);expect(duration(p)).toBe(10);});
 it('interpolates keyframes',()=>{const {c}=fixture();expect(transformAt({...c,keyframes:[{time:4,x:40,y:20,scale:2,opacity:.5,rotation:90}]},2)).toMatchObject({x:20,y:10,scale:1.5,opacity:.75,rotation:45});});
 it('imports and exports Arabic SRT',()=>{const s='1\n00:00:01,000 --> 00:00:03,500\nمرحبًا بالعالم\n';const r=parseSRT(s);expect(r).toEqual([{start:1,duration:2.5,text:'مرحبًا بالعالم'}]);expect(formatSRT([{...makeClip('text','t',r[0].start,r[0].duration),text:r[0].text}])).toBe(s.trim());});
});
import {parseCube,applyLUT} from '../src/lut';
describe('color LUT',()=>{
 it('trilinearly applies identity and inverse cubes',()=>{const identity=parseCube('LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1');const pixels=new Uint8ClampedArray([32,100,212,255]);applyLUT(pixels,identity,1);expect([...pixels]).toEqual([32,100,212,255]);const inverse={...identity,values:identity.values.map(v=>1-v)};applyLUT(pixels,inverse,1);expect([...pixels]).toEqual([223,155,43,255]);});
 it('rejects malformed or incomplete LUTs',()=>expect(()=>parseCube('LUT_3D_SIZE 2\n0 0 0')).toThrow());
});
describe('layer stacking',()=>{
 it('places overlapping text above a source video so it is visible',()=>{const {p,c}=fixture();const text=makeClip('text','',2,3);const n=addClip(p,text);expect(n.tracks.findIndex(t=>t.id===n.clips.find(o=>o.id===text.id)!.trackId)).toBeLessThan(n.tracks.findIndex(t=>t.id===c.trackId));});
 it('rejects drops onto occupied explicit tracks rather than silently moving elsewhere',()=>{const {p,c}=fixture();expect(()=>addClip(p,makeClip('video','',1,2,asset),c.trackId)).toThrow();});
});
import {overlapTransition} from '../src/model';
describe('real overlap transitions',()=>{
 it('creates an upper incoming track, audio crossfade and ripple without altering original media',()=>{const {p,c}=fixture();const b=makeClip('video',c.trackId,10,5,asset),later=makeClip('video',c.trackId,15,2,asset);const n=addClip(addClip(p,b,c.trackId),later,c.trackId);const r=overlapTransition(n,c.id,1,'fade');const outgoing=r.clips.find(o=>o.id===c.id)!,incoming=r.clips.find(o=>o.id===b.id)!;expect(outgoing.audioFadeOut).toBe(1);expect(incoming).toMatchObject({start:9,fadeIn:1,audioFadeIn:1,duration:5});expect(r.tracks.findIndex(t=>t.id===incoming.trackId)).toBeLessThan(r.tracks.findIndex(t=>t.id===c.trackId));expect(r.clips.find(o=>o.id===later.id)?.start).toBe(14);expect(p.clips[0].duration).toBe(10);});
});
