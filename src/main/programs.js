'use strict';
// Lancement interactif uniquement. Aucun shell cmd, aucun appel de désinstallation silencieuse.
const fs=require('fs');
const path=require('path').win32;
const {createHash}=require('crypto');
const ps=require('./ps');
const diag=require('./diagnostic');
const orphanEntry=require('./orphan-entry');
const PROTECTED = /visual c\+\+|\.net (runtime|framework|desktop)|microsoft \.net|windows sdk|webview2|directx|microsoft update health|pc health check|windows driver|pilote|nvidia (graphics|physx|hd audio|frameview)|nvidia app|amd (software|chipset)|radeon|intel\(r\)|intel (graphics|management|serial)|realtek|microsoft edge|microsoft gameinput|xbox|gaming services|microsoft visual studio installer|vcredist/i;
const SCRIPT = String.raw`
$sources=@(
 @{scope='machine64';key='HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'},
 @{scope='machine32';key='HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'},
 @{scope='user';key='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'})
$r=foreach($s in $sources){ Get-ItemProperty -Path $s.key -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -and -not $_.SystemComponent -and -not $_.ParentKeyName -and $_.UninstallString } | ForEach-Object {
 [pscustomobject]@{ id=$_.PSChildName; name=[string]$_.DisplayName; publisher=[string]$_.Publisher; version=[string]$_.DisplayVersion;
 installDate=[string]$_.InstallDate; sizeKb=[double]$_.EstimatedSize; uninstall=[string]$_.UninstallString; location=[string]$_.InstallLocation; scope=$s.scope; windowsInstaller=($_.WindowsInstaller -eq 1) } } }`;
const string=(v,max=4096)=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v)?v.trim():'';
function parseDate(s){const m=/^(\d{4})(\d{2})(\d{2})$/.exec(String(s||''));return m?new Date(+m[1],+m[2]-1,+m[3]).getTime():null;}
function entry(x){
  const key=string(x?.id,512),scope=string(x?.scope,32),name=string(x?.name,512);
  if(!key||!['machine64','machine32','user'].includes(scope)||!name)return null;
  const id=createHash('sha256').update(scope+'\0'+key).digest('hex');
  return {id,key,scope,name,publisher:string(x.publisher,512),version:string(x.version,128),installed:parseDate(x.installDate),size:Number.isFinite(+x.sizeKb)&&+x.sizeKb>0?+x.sizeKb*1024:null,
    protected:PROTECTED.test(name),uninstall:string(x.uninstall),location:string(x.location),windowsInstaller:x.windowsInstaller===true};
}
function expand(v,env){
  const known={programfiles:env.ProgramFiles,'programfiles(x86)':env['ProgramFiles(x86)'],programw6432:env.ProgramW6432,localappdata:env.LOCALAPPDATA,systemroot:env.SystemRoot,windir:env.SystemRoot};
  let bad=false;const out=v.replace(/%([^%]+)%/g,(_m,k)=>{const a=known[k.toLowerCase()];if(typeof a!=='string'||!a){bad=true;return '';}return a;});
  return bad||out.includes('%')?'':out;
}
function splitCommand(text,env=process.env){
  if(typeof text!=='string'||!text.trim()||text.length>4096||/[\u0000-\u001f\u007f&|<>^]/.test(text))return null;
  const s=expand(text.trim(),env);if(!s)return null;
  let exe='',args='';
  if(s[0]==='"'){const close=s.indexOf('"',1);if(close<0||close+1<s.length&&!/\s/.test(s[close+1]))return null;exe=s.slice(1,close);args=s.slice(close+1).trim();}
  else{const match=/^(.+?\.exe)(?:\s+|$)/i.exec(s);if(!match)return null;exe=match[1];args=s.slice(match[0].length).trim();}
  if(!exe||exe.includes('"')||args.includes('"')||/[\u0000-\u001f\u007f&|<>^]/.test(exe+args))return null;
  return {exe,args};
}
function absolute(p){
  if(!/^[A-Za-z]:\\/.test(p)||/[<>:"/|?*\u0000-\u001f]/.test(p.slice(2)))return false;
  const seg=p.slice(3).split('\\');
  return seg.every(x=>x&&x!=='.'&&x!=='..'&&!/[. ]$/.test(x)&&!/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(x));
}
function inside(parent,child){const relative=path.relative(parent.toLowerCase(),child.toLowerCase());return !!relative&&!relative.startsWith('..\\')&&relative!=='..'&&!path.isAbsolute(relative);}
function real(p,fsApi){
  if(!absolute(p))return '';
  try{const x=fsApi.realpathSync(p);return absolute(x)?x:'';}catch(_){return '';}
}
function missingExecutable(p,env,fsApi){
  const cmd=splitCommand(p?.uninstall,env);
  if(!cmd||cmd.args&&!/^\/currentuser$/i.test(cmd.args)||!absolute(cmd.exe)||!/^(?:unins\d{3,5}|uninst|uninstall|uninstaller|uninstall [a-z0-9][a-z0-9 _.-]{0,80})\.exe$/i.test(path.basename(cmd.exe)))return false;
  try{fsApi.statSync(cmd.exe);return false;}catch(e){return e?.code==='ENOENT'||e?.code==='ENOTDIR';}
}
function planFor(p,env=process.env,fsApi=fs){
  if(!p||p.protected)return null;
  const parsed=splitCommand(p.uninstall,env);if(!parsed)return null;
  const exe=parsed.exe,args=parsed.args,base=path.basename(exe).toLowerCase();
  // MSI: product code must equal the official Windows Installer registry identifier.
  // /I uses the maintenance UI (Modify/Repair/Remove), /qf forces full UI. Never /quiet or /passive.
  const system=env.SystemRoot?path.join(env.SystemRoot,'System32','msiexec.exe'):'';
  if(base==='msiexec.exe'){
    const guid=/^\{[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\}$/i;
    const m=/^\/[ix]\s*(\{[0-9a-f-]+\})(?:\s+\/qf)?$/i.exec(args);
    const canonical=!!system&&(exe.toLowerCase()==='msiexec.exe'||exe.toLowerCase()===system.toLowerCase());
    if(!p.windowsInstaller||!canonical||!m||!guid.test(m[1])||m[1].toUpperCase()!==p.key.toUpperCase())return null;
    const actual=real(system,fsApi);if(!actual||actual.toLowerCase()!==system.toLowerCase())return null;
    try{if(!fsApi.statSync(actual).isFile())return null;}catch(_){return null;}
    return {kind:'msi',exe:actual,args:['/I',m[1].toUpperCase(),'/qf']};
  }
  // Recognised uninstaller executable only; no external arguments/commands.
  if(args||!/^(?:unins\d{3,5}|uninst|uninstall|uninstaller|uninstall [a-z0-9][a-z0-9 _.-]{0,80})\.exe$/i.test(base))return null;
  const loc=expand((p.location||'').replace(/^"([^"]+)"$/,'$1').replace(/\\+$/,''),env);
  const target=real(exe,fsApi),folder=real(loc,fsApi);
  const roots=[env.ProgramFiles,env['ProgramFiles(x86)'],env.ProgramW6432,env.LOCALAPPDATA&&path.join(env.LOCALAPPDATA,'Programs')].filter(Boolean).map(x=>real(x,fsApi)).filter(Boolean);
  if(!target||!folder||path.basename(target).toLowerCase()!==base||!inside(folder,target)||!roots.some(r=>inside(r,folder)&&inside(r,target)))return null;
  // Don't follow substituted executable symlinks or junctions, including directories.
  if(target.toLowerCase()!==path.normalize(exe).toLowerCase()||folder.toLowerCase()!==path.normalize(loc).toLowerCase())return null;
  try{if(!fsApi.statSync(target).isFile()||!fsApi.statSync(folder).isDirectory()||fsApi.lstatSync(target).isSymbolicLink())return null;}catch(_){return null;}
  return {kind:'exe',exe:target,args:[]};
}
// Constant script plus individually quoted literal path; Start-Process calls Windows ShellExecute,
// honors the executable manifest and standard UAC, and returns after launch, not after uninstallation.
async function shellExecute(plan,run=ps.run){
  const q=ps.q;
  const args=plan.args.length?' -ArgumentList '+q(plan.args.join(' ')):'';
  const script="try{$p=Start-Process -FilePath "+q(plan.exe)+" -WorkingDirectory "+q(path.dirname(plan.exe))+args+" -WindowStyle Normal -PassThru -ErrorAction Stop;"+
    "if($p){Start-Sleep -Milliseconds 500;try{$p.Refresh();if($p.HasExited){if($p.ExitCode -ne 0){@{status='failed';nativeCode=0}|ConvertTo-Json -Compress}else{@{status='uncertain'}|ConvertTo-Json -Compress}}else{@{status='launched'}|ConvertTo-Json -Compress}}catch{@{status='uncertain'}|ConvertTo-Json -Compress}}else{@{status='uncertain'}|ConvertTo-Json -Compress}}catch{$e=$_.Exception;$code=0;while($e){if($e -is [System.ComponentModel.Win32Exception]){$code=$e.NativeErrorCode;break};$e=$e.InnerException};if($code -eq 1223){@{status='refused'}|ConvertTo-Json -Compress}else{@{status='failed';nativeCode=[int]$code}|ConvertTo-Json -Compress}}";
  try{
    const r=await run(script,{timeout:90000});if(r.code!==0||!r.out)return {status:'uncertain'};
    const j=JSON.parse(r.out.replace(/^﻿/,''));
    return ['launched','refused','failed','uncertain'].includes(j?.status)?{status:j.status,nativeCode:Number.isSafeInteger(j.nativeCode)&&j.nativeCode>=0&&j.nativeCode<=65535?j.nativeCode:0}:{status:'uncertain'};
  }catch(_){return {status:'uncertain'};}
}
const result=(status,error,fallback=false)=>({ok:status==='launched',status,error,fallback});
function create({platform=process.platform,readRows=()=>ps.json(SCRIPT,{timeout:60000}),launch=shellExecute,env=process.env,fsApi=fs,logger=(level,status,nativeCode)=>diag.log(level,'programs:uninstall-result',{status,nativeCode}),orphanOptions={}}={}){
  let last=[],busy=false;
  async function rows(){return (await readRows()).map(entry).filter(Boolean);}
  const orphan=orphanEntry.create({platform,env,fsApi,readRows:rows,...orphanOptions});
  async function list(){
    const seen=new Set();last=[];for(const p of await rows()){const k=(p.name+'|'+p.version).toLowerCase();if(seen.has(k))continue;seen.add(k);last.push(p);}
    last.sort((a,b)=>a.name.localeCompare(b.name,'fr'));
    return last.map(({key,scope,uninstall,location,windowsInstaller,...rest})=>rest);
  }
  async function uninstall(id){
    const done=(status,message,fallback=false,nativeCode=0)=>{try{logger(status==='launched'?'INFO':'WARN',status,nativeCode);}catch(_){}return result(status,message,fallback);};
    if(platform!=='win32')return done('unsupported','Windows uniquement.');
    if(busy)return done('busy','Une ouverture est déjà en cours.');
    const saved=typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)?last.find(p=>p.id===id):null;
    if(!saved)return done('missing','Programme introuvable. Actualise la liste.');
    if(saved.protected)return done('protected','Programme protégé.');
    busy=true;
    try{
      const all=await rows(),matches=all.filter(x=>x.id===saved.id);
      if(matches.length!==1)return done('changed','Entrée de désinstallation non confirmée. Utilise les Applications installées de Windows.',true);
      const p=matches[0];
      if(p.protected||['name','publisher','version','uninstall','location','windowsInstaller'].some(k=>p[k]!==saved[k]))return done('changed','L’entrée de désinstallation a changé. Actualise la liste ou utilise les Applications installées.',true);
      if(missingExecutable(p,env,fsApi)){
        const repair=await orphan.inspect(p,all);
        return {...done('missing-exe','Le programme figure encore dans Windows, mais son désinstallateur est introuvable. Breathe ne retire ni l’entrée ni les fichiers sans confirmation.',true),repair};
      }
      const plan=planFor(p,env,fsApi);
      if(!plan)return done('unsafe','Breathe ne peut pas vérifier ce désinstallateur officiel. Ouvre les Applications installées de Windows.',true);
      const r=await launch(plan);
      if(r?.status==='launched')return done('launched','Le désinstallateur a été lancé. Termine ou annule ses étapes dans Windows.');
      if(r?.status==='refused')return done('refused','L’autorisation Windows a été refusée. Aucun désinstallateur confirmé.');
      if(r?.status==='failed')return done('failed','Windows n’a pas pu lancer le désinstallateur. Essaie les Applications installées.',true,r.nativeCode||0);
      return done('uncertain','Ouverture non confirmée. Vérifie les fenêtres Windows et la demande d’autorisation avant de réessayer.');
    }catch(_){return done('failed','Impossible de vérifier ou d’ouvrir le désinstallateur. Utilise les Applications installées.',true);}
    finally{busy=false;}
  }
  async function exclusive(fn){if(busy)return {ok:false,status:'busy',error:'Une opération de programme est déjà en cours.'};busy=true;try{return await fn();}finally{busy=false;}}
  return {list,uninstall,orphanRemove:token=>exclusive(()=>orphan.remove(token)),orphanBackups:()=>orphan.backups(),orphanBackupPath:id=>orphan.backupPath(id),
    orphanPrepareRestore:id=>orphan.prepareRestore(id),orphanRestore:token=>exclusive(()=>orphan.restore(token))};
}
module.exports={...create(),create,splitCommand,planFor,shellExecute};
