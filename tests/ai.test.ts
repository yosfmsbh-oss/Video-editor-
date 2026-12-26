import {describe,it,expect} from 'vitest';
import {createProject,makeClip,addClip,sourceDelta,Asset} from '../src/model';
import {localTimeForSource,insertTranscript,trackingKeyframes,replaceWithProcessed} from '../src/ai';
const asset:Asset={id:'a',kind:'video',name:'source',duration:20,width:1920,height:1080,mime:'video/webm'};
function fixture(){const p={...createProject(),assets:[asset]};const c={...makeClip('video','',3,4,asset),inPoint:2,rate:.5,endRate:1.5};const n=addClip(p,c);return {p:n,c:n.clips[0]};}
describe('AI timeline integration',()=>{
 it('maps source timestamps through a speed ramp',()=>{const {c}=fixture();for(const t of [0,1,2,3,4])expect(localTimeForSource(c,sourceDelta(c,t))).toBeCloseTo(t,4);});
 it('inserts editable subtitles aligned to the selected source range',()=>{const {p,c}=fixture();const n=insertTranscript(p,c,{language:'ar',segments:[{start:sourceDelta(c,1),end:sourceDelta(c,3),text:'مرحبًا'}]});const title=n.clips.find(o=>o.kind==='text')!;expect(title.start).toBeCloseTo(4);expect(title.duration).toBeCloseTo(2);expect(title.text).toBe('مرحبًا');expect(n.tracks.findIndex(t=>t.id===title.trackId)).toBeLessThan(n.tracks.findIndex(t=>t.id===c.trackId));});
 it('generates valid and bounded vertical keyframes',()=>{const {p,c}=fixture();const frames=trackingKeyframes(p,c,asset,[{time:0,x:.9,y:.9,w:.1,h:.2},{time:2,x:.2,y:.5,w:.1,h:.2},{time:3.9,x:.1,y:.3,w:.1,h:.2}],true);expect(frames[0].time).toBe(0);expect(frames[0].scale).toBeGreaterThan(1);expect(frames.every(k=>k.time>=0&&k.time<=c.duration&&Math.abs(k.y)<.001)).toBe(true);});
 it('replaces a processed clip without deleting original media',()=>{const {p,c}=fixture();const n=replaceWithProcessed(p,c,{...asset,id:'processed',name:'Cutout',duration:4,alpha:true},'background');expect(n.assets.map(a=>a.id)).toEqual(['a','processed']);expect(n.clips[0]).toMatchObject({assetId:'processed',start:3,inPoint:0,duration:4,rate:.5,endRate:1.5});expect(p.clips[0].assetId).toBe('a');});
 it('denoises video on an independent synced audio track',()=>{const {p,c}=fixture();const n=replaceWithProcessed(p,c,{id:'denoised',kind:'audio',name:'Clean',duration:4,width:0,height:0,mime:'audio/wav'},'denoise');expect(n.clips.find(o=>o.id===c.id)?.muted).toBe(true);expect(n.clips.find(o=>o.kind==='audio')).toMatchObject({start:c.start,duration:c.duration,rate:c.rate,endRate:c.endRate});});
});
