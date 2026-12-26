import {uid,type Project,type Asset} from './model';
function db():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const r=indexedDB.open('frameforge-v1',1);r.onupgradeneeded=()=>{r.result.createObjectStore('projects',{keyPath:'id'});r.result.createObjectStore('media');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function query<T>(store:string,mode:IDBTransactionMode,run:(s:IDBObjectStore)=>IDBRequest):Promise<T>{const d=await db();return new Promise((res,rej)=>{const tx=d.transaction(store,mode),r=run(tx.objectStore(store));let value:T;r.onsuccess=()=>{value=r.result;};tx.oncomplete=()=>{d.close();res(value);};tx.onerror=tx.onabort=()=>{d.close();rej(tx.error??r.error);};});}
export const saveProject=(p:Project)=>query('projects','readwrite',s=>s.put(p));
export const listProjects=()=>query<Project[]>('projects','readonly',s=>s.getAll());
export const putBlob=(id:string,b:Blob)=>query('media','readwrite',s=>s.put(b,id));
export const getBlob=(id:string)=>query<Blob|undefined>('media','readonly',s=>s.get(id));
const urls=new Map<string,string>();
export async function mediaURL(id:string){if(!urls.has(id)){const b=await getBlob(id);if(!b)throw Error('Media is missing from this device.');if(!urls.has(id))urls.set(id,URL.createObjectURL(b));}return urls.get(id)!;}
export function download(blob:Blob,name:string){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function dataURL(b:Blob):Promise<string>{return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=()=>reject(r.error);r.readAsDataURL(b);});}
export async function exportProject(p:Project){const media=await Promise.all(p.assets.map(async a=>{const b=await getBlob(a.id);if(!b)throw Error('Missing media: '+a.name);return {id:a.id,data:await dataURL(b)};}));download(new Blob([JSON.stringify({project:p,media})],{type:'application/json'}),p.name+'.frameforge.json');}
export async function importProject(f:File):Promise<Project>{const data=JSON.parse(await f.text());const p=data.project as Project;if(p?.version!==1||!Array.isArray(p.assets)||!Array.isArray(p.clips)||!Array.isArray(p.tracks)||!Number.isFinite(p.width)||!Number.isFinite(p.height)||p.width<64||p.height<64||p.width>4096||p.height>4096||!Number.isFinite(p.fps))throw Error('Invalid project file.');
 const ids=new Map<string,string>();
 for(const a of p.assets as Asset[]){const m=data.media.find((m:{id:string;data:string})=>m.id===a.id);if(!m||typeof m.data!=='string'||!m.data.startsWith('data:'))throw Error('Missing embedded media '+a.name);const newId=uid();ids.set(a.id,newId);await putBlob(newId,await (await fetch(m.data)).blob());}
 return {...p,id:uid(),assets:p.assets.map(a=>({...a,id:ids.get(a.id)!,proxy:false})),clips:p.clips.map(c=>({...c,assetId:c.assetId?ids.get(c.assetId):undefined})),updated:Date.now()};}
