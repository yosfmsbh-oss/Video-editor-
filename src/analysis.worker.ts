import {analyzePCM,type PCMAnalysis} from './analysis';
self.onmessage=(event:MessageEvent<{kind:PCMAnalysis;channels:Float32Array[];sampleRate:number;bins:number}>)=>{try{const {kind,channels,sampleRate,bins}=event.data;self.postMessage({result:analyzePCM(kind,channels,sampleRate,bins)});}catch(e){self.postMessage({error:(e as Error).message});}};
