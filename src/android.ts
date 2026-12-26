/** Native shell is optional: desktop and browser builds use ordinary downloads. */
interface AndroidBridge {
 begin(name:string,mime:string,size:number):string;
 append(id:string,data:string):string;
 finish(id:string):string;
 abort(id:string):void;
}
declare global { interface Window { FrameforgeAndroid?:AndroidBridge; } }
export const isAndroidApp=()=>typeof window!=='undefined'&&typeof window.FrameforgeAndroid?.begin==='function';
function base64(blob:Blob):Promise<string>{return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',',2)[1]??'');reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});}
export async function saveAndroid(blob:Blob,name:string,signal?:AbortSignal):Promise<boolean>{
 const native=window.FrameforgeAndroid;if(!isAndroidApp()||!native)return false;
 const check=()=>{if(signal?.aborted)throw new DOMException('Cancelled','AbortError');};check();
 const id=native.begin(name,blob.type||'application/octet-stream',blob.size);if(id.startsWith('ERROR:'))throw Error(id.slice(6));
 try{for(let offset=0;offset<blob.size;offset+=256*1024){check();const part=await base64(blob.slice(offset,offset+256*1024));check();const result=native.append(id,part);if(result!=='OK')throw Error(result.replace(/^ERROR:/,''));}check();const result=native.finish(id);if(result!=='OK')throw Error(result.replace(/^ERROR:/,''));return true;}catch(error){native.abort(id);throw error;}
}
