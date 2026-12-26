// Optional local native processing service. Only listens on loopback.
import http from 'node:http';
import fs from 'node:fs';
import {mkdtemp,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,extname,sep} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {spawn,spawnSync} from 'node:child_process';
const root=resolve('dist'),port=Number(process.env.PORT||4173),ffmpeg=process.env.FFMPEG_PATH||'ffmpeg';
const python=process.env.FRAMEFORGE_PYTHON||(fs.existsSync(resolve('.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python'))?resolve('.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python'):(process.platform==='win32'?'python':'python3'));
const worker=resolve('ai/processor.py');
const previewCapabilities=()=>{try{const r=spawnSync(python,[worker,'capabilities'],{encoding:'utf8',timeout:8000,windowsHide:true});return r.status===0?JSON.parse(r.stdout):{};}catch{return {};}};
const ai=previewCapabilities();
const jobs=new Map(),shutdownHandlers=new Set();let aiActive=false;
const available=spawnSync(ffmpeg,['-version'],{stdio:'ignore'}).status===0;
const formats={
  webm:{ext:'webm',type:'video/webm',args:['-map','0:v:0','-map','0:a:0?','-c','copy']},
  mp4:{ext:'mp4',type:'video/mp4',args:['-map','0:v:0','-map','0:a:0?','-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart']},
  mov:{ext:'mov',type:'video/quicktime',args:['-map','0:v:0','-map','0:a:0?','-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart']},
  wav:{ext:'wav',type:'audio/wav',args:['-map','0:a:0','-vn','-c:a','pcm_s16le']},
  proxy:{ext:'webm',type:'video/webm',args:['-map','0:v:0','-map','0:a:0?','-vf',"scale=960:540:force_original_aspect_ratio=decrease:force_divisible_by=2",'-c:v','libvpx-vp9','-deadline','realtime','-cpu-used','5','-b:v','700k','-c:a','libopus','-b:a','96k']}
};
const mimes={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
let active=0;
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 const send=(code,message)=>{if(!res.headersSent&&!res.destroyed){res.writeHead(code,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});res.end(message);}};
 // Reject cross-origin requests even on localhost. No CORS or public binding.
 const host=req.headers.host;if(!host||!/^((127\.0\.0\.1)|(localhost))(:\d+)?$/.test(host)){send(403,'Invalid Host');return;}
 if(req.headers.origin&&req.headers.origin!==`http://${host}`){send(403,'Cross-origin request rejected');return;}
 if(req.method==='GET'&&url.pathname==='/api/capabilities'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({ffmpeg:available,ai:available?ai:{}}));return;}
 if(req.method==='GET'&&url.pathname==='/api/progress'){
   const job=jobs.get(url.searchParams.get('job'));res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(job??{value:0,message:'Preparing'}));return;
 }
 if(req.method==='POST'&&url.pathname==='/api/process'){
   const task=url.searchParams.get('task'),job=url.searchParams.get('job');
   const language=url.searchParams.get('language')||'auto',translate=url.searchParams.get('translate')==='1',quality=url.searchParams.get('quality')||'tiny',image=url.searchParams.get('image')==='1';
   const kind=['transcribe','person','object','suggest'].includes(task)?['json','application/json']:['tts','denoise'].includes(task)?['wav','audio/wav']:image?['png','image/png']:['webm','video/webm'];
   const capability=task==='tts'?(language==='ar'?'ttsAr':'ttsEn'):task==='transcribe'?(translate?'translate':quality==='small'?'transcribeSmall':'transcribeTiny'):task;
   if(!available||!['transcribe','tts','background','person','object','enhance','suggest','denoise'].includes(task)||!ai[capability]){send(503,'Required local processor or model is unavailable. Follow the AI setup instructions.');return;}
   if(!job||!/^[-a-f0-9]{36}$/.test(job)||jobs.has(job)||!['auto','ar','en'].includes(language)||!['tiny','small'].includes(quality)){send(400,'Invalid job or language.');return;}
   if(aiActive){send(429,'Another AI job is running.');return;}
   const start=Number(url.searchParams.get('start')||0),length=Number(url.searchParams.get('length')||1),fps=Number(url.searchParams.get('fps')||30);
   const roi=(url.searchParams.get('roi')||'.25,.25,.5,.5').split(',').map(Number);
   if(!Number.isFinite(start)||start<0||start>86400||!Number.isFinite(length)||length<=0||length>900||!Number.isInteger(fps)||fps<1||fps>60||roi.length!==4||!roi.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||roi[0]+roi[2]>1.001||roi[1]+roi[3]>1.001||roi[2]<.02||roi[3]<.02){send(400,'Invalid media interval or object region.');return;}
   if(image&&!['background','enhance'].includes(task)){send(400,'This tool requires a video or audio clip.');return;}
   const limit=task==='tts'?16*1024:1024*1024*1024;if(Number(req.headers['content-length']||0)>limit){send(413,'Input exceeds the processing limit.');return;}
   aiActive=true;jobs.set(job,{value:.01,message:'Receiving media'});let temp,proc,timer;let cancelled=false;
   const kill=()=>{if(proc&&proc.exitCode===null){try{if(process.platform!=='win32')process.kill(-proc.pid,'SIGTERM');else proc.kill('SIGTERM');}catch{}const force=setTimeout(()=>{if(proc.exitCode===null)try{if(process.platform!=='win32')process.kill(-proc.pid,'SIGKILL');else proc.kill('SIGKILL');}catch{}},1500);force.unref();}};
   shutdownHandlers.add(kill);res.on('close',()=>{if(!res.writableFinished){cancelled=true;kill();}});
   try{
    temp=await mkdtemp(join(tmpdir(),'frameforge-ai-'));const input=join(temp,'source'),output=join(temp,'result.'+kind[0]);
    let bytes=0;await pipeline(req,new Transform({transform(chunk,_,cb){bytes+=chunk.length;if(bytes>limit)cb(Error('Input exceeds processing limit.'));else cb(null,chunk);}}),fs.createWriteStream(input));
    if(cancelled||res.destroyed)return;
    const args=[worker,task,'--input',input,'--output',output,'--start',String(start),'--length',String(length),'--fps',String(fps),'--language',language,'--quality',quality,'--roi',...roi.map(String),...(image?['--image']:[]),...(translate&&task==='transcribe'?['--translate']:[])];
    await new Promise((ok,fail)=>{
      let stderr='',partial='',error='';
      proc=spawn(python,args,{stdio:['ignore','ignore','pipe'],detached:process.platform!=='win32',windowsHide:true,env:{...process.env,OMP_NUM_THREADS:'2',OPENBLAS_NUM_THREADS:'2',MKL_NUM_THREADS:'2'}});
      timer=setTimeout(()=>{kill();fail(Error('Local processing exceeded 20 minutes. Try a shorter interval.'));},20*60*1000);timer.unref();
      proc.stderr.on('data',d=>{partial+=d.toString();let i;while((i=partial.indexOf('\n'))>=0){const line=partial.slice(0,i);partial=partial.slice(i+1);if(line.startsWith('PROGRESS ')){try{jobs.set(job,JSON.parse(line.slice(9)));}catch{}}else if(line.startsWith('ERROR '))error=line.slice(6);else stderr=(stderr+line+'\n').slice(-2000);}});
      proc.on('error',fail);proc.on('close',code=>code===0?ok():fail(Error(error||stderr||'Local processing stopped.')));
    });
    if(cancelled||res.destroyed)return;const info=await stat(output);jobs.set(job,{value:1,message:'Complete'});res.writeHead(200,{'Content-Type':kind[1],'Content-Length':info.size,'Cache-Control':'no-store'});await pipeline(fs.createReadStream(output),res);
   }catch(e){send(500,e.message||'Local processing failed.');}finally{clearTimeout(timer);shutdownHandlers.delete(kill);kill();aiActive=false;jobs.delete(job);if(temp)await rm(temp,{recursive:true,force:true});}return;
 }
 if(req.method==='POST'&&url.pathname==='/api/convert'){
   const format=url.searchParams.get('format'),cfg=formats[format];if(!available||!cfg){send(400,'Unsupported native format.');return;}
   if(active>=2){send(429,'Native processor is busy.');return;}
   const limit=1024*1024*1024;if(Number(req.headers['content-length']||0)>limit){send(413,'File exceeds the 1 GB native limit.');return;}
   active++;let temp,proc;
   const kill=()=>{if(proc&&!proc.killed)proc.kill('SIGKILL');};shutdownHandlers.add(kill);res.on('close',kill);
   try{
    temp=await mkdtemp(join(tmpdir(),'frameforge-'));const input=join(temp,'input'),output=join(temp,'result.'+cfg.ext);
    let bytes=0;await pipeline(req,new Transform({transform(chunk,_,cb){bytes+=chunk.length;if(bytes>limit)cb(Error('File exceeds the 1 GB native limit.'));else cb(null,chunk);}}),fs.createWriteStream(input));
    if(res.destroyed)return;
    await new Promise((ok,fail)=>{let stderr='';proc=spawn(ffmpeg,['-nostdin','-hide_banner','-loglevel','error','-y','-threads','2','-i',input,...cfg.args,'-threads','2',output],{stdio:['ignore','ignore','pipe']});proc.stderr.on('data',d=>{stderr=(stderr+d).slice(-2000);});proc.on('error',fail);proc.on('close',code=>code===0?ok():fail(Error(stderr||'Conversion cancelled or failed.')));});
    if(res.destroyed)return;const info=await stat(output);res.writeHead(200,{'Content-Type':cfg.type,'Content-Length':info.size,'Cache-Control':'no-store'});await pipeline(fs.createReadStream(output),res);
   }catch(e){send(500,e.message||'Native conversion failed.');}finally{active--;shutdownHandlers.delete(kill);kill();if(temp)await rm(temp,{recursive:true,force:true});}return;
 }
 if(req.method!=='GET'&&req.method!=='HEAD'){send(405,'Method not allowed');return;}
 try{const local=resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));if(!local.startsWith(root+sep)){send(403,'Forbidden');return;}const info=await stat(local);if(!info.isFile()){send(404,'Not found');return;}res.writeHead(200,{'Content-Type':mimes[extname(local)]||'application/octet-stream','Content-Length':info.size,'X-Content-Type-Options':'nosniff'});if(req.method==='HEAD')res.end();else await pipeline(fs.createReadStream(local),res);}catch{send(404,'Not found; run npm run build first.');}
});
server.listen(port,'127.0.0.1',()=>console.log(`Frameforge: http://127.0.0.1:${server.address().port} · FFmpeg ${available?'available':'not installed'} · local AI: ${Object.values(ai).filter(Boolean).length} tools`));

for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{for(const kill of shutdownHandlers)kill();server.close(()=>process.exit(0));server.closeAllConnections?.();setTimeout(()=>process.exit(0),3000).unref();});
