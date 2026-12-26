// Native processing is available only through the optional loopback service.
export async function nativeAvailable():Promise<boolean>{if(!['localhost','127.0.0.1'].includes(location.hostname))return false;try{const r=await fetch('./api/capabilities');return r.ok&&(await r.json()).ffmpeg===true;}catch{return false;}}
export async function convertNative(blob:Blob,format:'webm'|'mp4'|'mov'|'wav'|'proxy',signal?:AbortSignal):Promise<Blob>{
 if(!await nativeAvailable())throw Error('Start the local FFmpeg service using npm start.');
 const r=await fetch('./api/convert?format='+format,{method:'POST',body:blob,signal,headers:{'Content-Type':'application/octet-stream'}});if(!r.ok)throw Error(await r.text());return r.blob();
}
