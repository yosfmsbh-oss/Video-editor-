const {app,BrowserWindow,dialog,session}=require('electron');
const {spawn}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs');
let server,mainWindow,quitting=false;
const runtime=app.isPackaged?path.join(process.resourcesPath,'runtime'):path.resolve(__dirname,'..');
const port=Number(process.env.FRAMEFORGE_DESKTOP_PORT||4174);
if(process.env.FRAMEFORGE_DESKTOP_DATA_DIR&&!app.isPackaged)app.setPath('userData',process.env.FRAMEFORGE_DESKTOP_DATA_DIR);
const origin='http://127.0.0.1:'+port;
function sameOrigin(url){try{return new URL(url).origin===origin;}catch{return false;}}
function startServer(){return new Promise((resolve,reject)=>{
 const env={...process.env,ELECTRON_RUN_AS_NODE:'1',PORT:String(port)};
 if(app.isPackaged){
  const models=path.join(app.getPath('userData'),'models');fs.mkdirSync(models,{recursive:true});
  env.FRAMEFORGE_MODELS||=models;
  const py=path.join(app.getPath('userData'),'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
  if(fs.existsSync(py))env.FRAMEFORGE_PYTHON||=py;
 }
 server=spawn(process.execPath,[path.join(runtime,'server.mjs')],{cwd:runtime,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
 let output='',errors='';const timer=setTimeout(()=>reject(Error('Local editor service did not start. '+errors)),20000);
 server.stdout.on('data',d=>{output+=String(d);if(output.includes('Frameforge: '+origin)){clearTimeout(timer);resolve();}});
 server.stderr.on('data',d=>{errors=(errors+String(d)).slice(-1600);});
 server.on('error',e=>{clearTimeout(timer);reject(e);});
 server.on('exit',code=>{clearTimeout(timer);if(!quitting){if(mainWindow&&!mainWindow.isDestroyed())dialog.showErrorBox('Frameforge service stopped',errors||'Local processing service exited ('+code+').');reject(Error(errors||'Could not start Frameforge service. Port '+port+' may already be in use.'));}});
 });}
async function createWindow(){
 await startServer();
 const partition='persist:frameforge',ses=session.fromPartition(partition);
 ses.setPermissionRequestHandler((webContents,permission,callback,details)=>callback(sameOrigin(webContents.getURL())&&permission==='media'&&Array.isArray(details.mediaTypes)&&details.mediaTypes.length>0&&details.mediaTypes.every(t=>t==='audio')));
 ses.setPermissionCheckHandler((webContents,permission,requestingOrigin,details)=>sameOrigin(requestingOrigin)&&permission==='media'&&details.mediaType==='audio');
 ses.on('will-download',(_event,item)=>{const file=item.getFilename();const ext=path.extname(file);const result=dialog.showSaveDialogSync(mainWindow,{defaultPath:path.join(app.getPath('downloads'),file),filters:ext?[{name:ext.slice(1).toUpperCase(),extensions:[ext.slice(1)]}]:undefined});if(result)item.setSavePath(result);else item.cancel();});
 mainWindow=new BrowserWindow({width:1440,height:940,minWidth:900,minHeight:620,backgroundColor:'#14161f',show:false,title:'Frameforge Video Studio',autoHideMenuBar:true,webPreferences:{partition,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,allowRunningInsecureContent:false}});
 mainWindow.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 mainWindow.webContents.on('will-navigate',(e,url)=>{if(!sameOrigin(url))e.preventDefault();});
 mainWindow.on('ready-to-show',()=>mainWindow?.show());
 mainWindow.on('closed',()=>{mainWindow=null;});
 await mainWindow.loadURL(origin);
 if(process.env.FRAMEFORGE_DESKTOP_SMOKE==='1'&&!app.isPackaged){const result=await mainWindow.webContents.executeJavaScript("({title:document.title,secure:isSecureContext,nodeIntegration:typeof process!=='undefined',url:location.origin})");console.log('DESKTOP_SMOKE '+JSON.stringify(result));if(result.title.includes('Frameforge')&&result.secure&&!result.nodeIntegration&&result.url===origin)app.exit(0);else app.exit(1);}
}
if(process.env.FRAMEFORGE_DESKTOP_SMOKE!=='1'&&!app.requestSingleInstanceLock())app.quit();else{
 app.on('second-instance',()=>{if(mainWindow){if(mainWindow.isMinimized())mainWindow.restore();mainWindow.focus();}});
 app.whenReady().then(createWindow).catch(e=>{console.error(e.message);if(!process.env.FRAMEFORGE_DESKTOP_SMOKE)dialog.showErrorBox('Could not launch Frameforge',e.message);app.exit(1);});
 app.on('window-all-closed',()=>app.quit());
}
app.on('before-quit',()=>{quitting=true;if(server&&server.exitCode===null)server.kill('SIGTERM');});
app.on('will-quit',()=>{quitting=true;if(server&&server.exitCode===null)server.kill('SIGTERM');});
process.on('exit',()=>{if(server&&server.exitCode===null)server.kill('SIGTERM');});
