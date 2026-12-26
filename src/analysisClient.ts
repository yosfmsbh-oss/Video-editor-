import {analyzePCM,PCMAnalysis,QuietRange} from './analysis';
export async function analyzeAudio(b:AudioBuffer,kind:'silence',bins?:number):Promise<QuietRange[]>;
export async function analyzeAudio(b:AudioBuffer,kind:'waveform'|'onsets',bins?:number):Promise<number[]>;
export async function analyzeAudio(b:AudioBuffer,kind:PCMAnalysis,bins=160):Promise<number[]|QuietRange[]>{
 const channels=Array.from({length:kind==='silence'?b.numberOfChannels:1},(_,i)=>b.getChannelData(i).slice());
 if(typeof Worker==='undefined')return analyzePCM(kind,channels,b.sampleRate,bins);
 const worker=new Worker(new URL('./analysis.worker.ts',import.meta.url),{type:'module'});
 try{return await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Audio analysis timed out.')),120000);worker.onerror=e=>{clearTimeout(timeout);reject(Error(e.message||'Audio analysis worker failed.'));};worker.onmessage=e=>{clearTimeout(timeout);if(e.data.error)reject(Error(e.data.error));else resolve(e.data.result);};worker.postMessage({kind,channels,sampleRate:b.sampleRate,bins},channels.map(c=>c.buffer));});}
 finally{worker.terminate();}
}
