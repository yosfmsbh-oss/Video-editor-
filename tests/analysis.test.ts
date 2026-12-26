import {describe,it,expect} from 'vitest';
import {analyzePCM} from '../src/analysis';
describe('audio worker DSP',()=>{
 it('detects silence with real PCM samples',()=>{const rate=1000,d=new Float32Array(2000);d.fill(.3,500,1300);const ranges=analyzePCM('silence',[d],rate);expect(ranges).toEqual([{start:0,end:.5},{start:1.3,end:2}]);});
 it('generates amplitude bins from samples',()=>{expect(analyzePCM('waveform',[new Float32Array([0,.25,.5,.75])],1000,2)).toEqual([.25,.75]);});
});
