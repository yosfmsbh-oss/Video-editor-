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
 if(req.method==='GET'&&url.pathname==='/api/capabilities'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({ffmpeg:available}));return;}
 if(req.method==='POST'&&url.pathname==='/api/convert'){
   const format=url.searchParams.get('format'),cfg=formats[format];if(!available||!cfg){send(400,'Unsupported native format.');return;}
   if(active>=2){send(429,'Native processor is busy.');return;}
   const limit=1024*1024*1024;if(Number(req.headers['content-length']||0)>limit){send(413,'File exceeds the 1 GB native limit.');return;}
   active++;let temp,proc;
   const kill=()=>{if(proc&&!proc.killed)proc.kill('SIGKILL');};res.on('close',kill);
   try{
    temp=await mkdtemp(join(tmpdir(),'frameforge-'));const input=join(temp,'input'),output=join(temp,'result.'+cfg.ext);
    let bytes=0;await pipeline(req,new Transform({transform(chunk,_,cb){bytes+=chunk.length;if(bytes>limit)cb(Error('File exceeds the 1 GB native limit.'));else cb(null,chunk);}}),fs.createWriteStream(input));
    if(res.destroyed)return;
    await new Promise((ok,fail)=>{let stderr='';proc=spawn(ffmpeg,['-nostdin','-hide_banner','-loglevel','error','-y','-threads','2','-i',input,...cfg.args,'-threads','2',output],{stdio:['ignore','ignore','pipe']});proc.stderr.on('data',d=>{stderr=(stderr+d).slice(-2000);});proc.on('error',fail);proc.on('close',code=>code===0?ok():fail(Error(stderr||'Conversion cancelled or failed.')));});
    if(res.destroyed)return;const info=await stat(output);res.writeHead(200,{'Content-Type':cfg.type,'Content-Length':info.size,'Cache-Control':'no-store'});await pipeline(fs.createReadStream(output),res);
   }catch(e){send(500,e.message||'Native conversion failed.');}finally{active--;kill();if(temp)await rm(temp,{recursive:true,force:true});}return;
 }
 if(req.method!=='GET'&&req.method!=='HEAD'){send(405,'Method not allowed');return;}
 try{const local=resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));if(!local.startsWith(root+sep)){send(403,'Forbidden');return;}const info=await stat(local);if(!info.isFile()){send(404,'Not found');return;}res.writeHead(200,{'Content-Type':mimes[extname(local)]||'application/octet-stream','Content-Length':info.size,'X-Content-Type-Options':'nosniff'});if(req.method==='HEAD')res.end();else await pipeline(fs.createReadStream(local),res);}catch{send(404,'Not found; run npm run build first.');}
});
server.listen(port,'127.0.0.1',()=>console.log(`Frameforge: http://127.0.0.1:${server.address().port} · FFmpeg ${available?'available':'not installed'}`));
