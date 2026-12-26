export type PCMAnalysis='waveform'|'silence'|'onsets';
export type QuietRange={start:number;end:number};
export function analyzePCM(kind:PCMAnalysis,channels:Float32Array[],sampleRate:number,bins=160):number[]|QuietRange[]{
 const data=channels[0]??new Float32Array();if(!data.length)return [];
 if(kind==='waveform'){const out:number[]=[];for(let i=0;i<bins;i++){let max=0;const start=Math.floor(i*data.length/bins),end=Math.floor((i+1)*data.length/bins);for(let j=start;j<end;j+=Math.max(1,Math.floor((end-start)/600)))max=Math.max(max,Math.abs(data[j]));out.push(max);}return out;}
 if(kind==='silence'){const block=Math.round(sampleRate*.05),ranges:QuietRange[]=[];let start=-1;for(let i=0;i<data.length;i+=block){let sum=0;const size=Math.min(block,data.length-i);for(const d of channels)for(let j=i;j<i+size;j++)sum+=d[j]*d[j];const quiet=Math.sqrt(sum/(size*channels.length))<.025;if(quiet&&start<0)start=i/sampleRate;if(!quiet&&start>=0){if(i/sampleRate-start>=.35)ranges.push({start,end:i/sampleRate});start=-1;}}if(start>=0&&data.length/sampleRate-start>=.35)ranges.push({start,end:data.length/sampleRate});return ranges;}
 const hop=Math.max(1,Math.round(sampleRate*.02)),env:number[]=[];for(let i=0;i<data.length;i+=hop){let e=0;for(let j=i;j<Math.min(data.length,i+hop);j++)e+=data[j]*data[j];env.push(Math.sqrt(e/hop));}
 const beats:number[]=[];let last=-20;for(let i=4;i<env.length-1;i++){const win=env.slice(Math.max(0,i-24),i),avg=win.reduce((a,b)=>a+b,0)/win.length;if(i-last>=10&&env[i]>.025&&env[i]>avg*1.65&&env[i]>env[i-1]*1.3){beats.push(i*hop/sampleRate);last=i;}}return beats;
}
