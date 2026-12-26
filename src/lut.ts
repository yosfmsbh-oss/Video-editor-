import {clamp} from './model';
export type LUT={name:string;size:number;values:number[];min:number[];max:number[]};
export function parseCube(text:string,name='Custom LUT'):LUT {
 let size=0,min=[0,0,0],max=[1,1,1];const values:number[]=[];
 for(const raw of text.split(/\r?\n/)){const row=raw.split('#')[0].trim();if(!row)continue;const parts=row.split(/\s+/),tag=parts[0];if(tag==='TITLE'){name=row.slice(5).trim().replace(/^"|"$/g,'');continue;}if(tag==='LUT_3D_SIZE'){size=Number(parts[1]);if(!Number.isInteger(size)||size<2||size>65)throw Error('LUT_3D_SIZE must be 2–65.');continue;}if(tag==='LUT_1D_SIZE')throw Error('Only 3D .cube LUTs are supported.');if(tag==='DOMAIN_MIN'||tag==='DOMAIN_MAX'){const v=parts.slice(1).map(Number);if(v.length!==3||!v.every(Number.isFinite))throw Error('Invalid LUT domain.');if(tag==='DOMAIN_MIN')min=v;else max=v;continue;}const rgb=parts.map(Number);if(rgb.length!==3||!rgb.every(Number.isFinite))throw Error('Invalid LUT value.');values.push(...rgb);}
 if(!size||values.length!==size**3*3||min.some((n,i)=>n>=max[i]))throw Error('Invalid or incomplete 3D LUT.');
 return {name,size,values,min,max};
}
// Red changes fastest in the .cube format. Trilinear interpolation.
export function applyLUT(data:Uint8ClampedArray,lut:LUT,strength:number){const {size,values,min,max}=lut;const n=size-1,f=clamp(strength,0,1);if(!f)return;
 for(let i=0;i<data.length;i+=4){if(data[i+3]===0)continue;const r=clamp((data[i]/255-min[0])/(max[0]-min[0]),0,1)*n,g=clamp((data[i+1]/255-min[1])/(max[1]-min[1]),0,1)*n,b=clamp((data[i+2]/255-min[2])/(max[2]-min[2]),0,1)*n;const r0=Math.floor(r),g0=Math.floor(g),b0=Math.floor(b),r1=Math.min(n,r0+1),g1=Math.min(n,g0+1),b1=Math.min(n,b0+1),fr=r-r0,fg=g-g0,fb=b-b0;const at=(r:number,g:number,b:number,k:number)=>values[(r+size*(g+size*b))*3+k];const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
 for(let k=0;k<3;k++){const a=lerp(lerp(at(r0,g0,b0,k),at(r1,g0,b0,k),fr),lerp(at(r0,g1,b0,k),at(r1,g1,b0,k),fr),fg),z=lerp(lerp(at(r0,g0,b1,k),at(r1,g0,b1,k),fr),lerp(at(r0,g1,b1,k),at(r1,g1,b1,k),fr),fg);data[i+k]=lerp(data[i+k],clamp(lerp(a,z,fb),0,1)*255,f);}
 }}
