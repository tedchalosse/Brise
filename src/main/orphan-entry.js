'use strict';
// Deliberately limited repair of a single orphan HKCU desktop uninstall entry.
// No file deletion, no generic registry cleanup, no elevation, no uninstall execution.
const fs=require('fs'),path=require('path'),win=path.win32,crypto=require('crypto');
const {spawn}=require('child_process');
const ps=require('./ps'),P=require('./paths'),diag=require('./diagnostic');
const PARENT='Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
const KEY=/^[A-Za-z0-9][A-Za-z0-9_. {}()-]{0,127}$/;
const UUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const clean=x=>typeof x==='string'?x.trim():'';
const equal=(a,b)=>a.toLowerCase()===b.toLowerCase();
const norm=x=>clean(x).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const shared=/^(?:windows|microsoft|system|common|shared|runtime|programs|app|apps|bin|steam|drivers?|installer|installers|temp|packages)$/i;
const abs=p=>typeof p==='string'&&/^[A-Za-z]:\\/.test(p)&&!/[<>:"/|?*\u0000-\u001f]/.test(p.slice(2))&&p.slice(3).split('\\').every(x=>x&&x!=='.'&&x!=='..'&&!/[. ]$/.test(x)&&!/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(x));
const inside=(a,b)=>{const r=win.relative(a.toLowerCase(),b.toLowerCase());return !!r&&r!=='..'&&!r.startsWith('..\\')&&!win.isAbsolute(r);};
function expandLocal(s,env){
  if(typeof s!=='string'||/[\u0000-\u001f\u007f]/.test(s))return '';
  const out=s.replace(/%LOCALAPPDATA%/gi,env.LOCALAPPDATA||'');return out.includes('%')?'':out;
}
function parseCommand(s,env){
  s=expandLocal(clean(s),env);if(!s||/[&|<>^]/.test(s))return null;
  let m=s.match(/^"([^"]+\.exe)"(?:\s+(\/currentuser))?$/i);
  if(!m)m=s.match(/^([^"]+?\.exe)(?:\s+(\/currentuser))?$/i);
  return m&&abs(m[1])?{exe:m[1],currentUser:!!m[2]}:null;
}
function implicitVersion(p){return !clean(p.version)?clean(p.name).match(/\s+(\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?)$/)?.[1]||'':'';}
function appName(p){
  let name=clean(p.name),version=clean(p.version)||implicitVersion(p);
  if(version&&name.toLowerCase().endsWith((' '+version).toLowerCase()))name=name.slice(0,-version.length-1).trim();
  return name;
}
function candidate(p,env=process.env){
  if(!p||p.scope!=='user'||p.windowsInstaller!==false||p.protected||!KEY.test(p.key||'')||!clean(p.name)||!clean(p.version)&&!implicitVersion(p))return null;
  const local=expandLocal(clean(env.LOCALAPPDATA),env);
  if(!abs(local))return null;
  const root=win.join(local,'Programs'),cmd=parseCommand(p.uninstall,env);
  if(!cmd)return null;
  const folder=win.dirname(cmd.exe),stem=win.basename(folder),app=appName(p);
  if(!equal(win.dirname(folder),root)||!abs(folder)||shared.test(stem)||norm(stem).length<4||norm(stem)!==norm(app))return null;
  const filename=win.basename(cmd.exe),explicit=expandLocal(clean(p.location).replace(/^"([^"]+)"$/,'$1').replace(/\\+$/,''),env);
  const nsis=equal(filename,'Uninstall '+stem+'.exe')&&cmd.currentUser;
  // Empty InstallLocation allowed only for the unmistakable per-user NSIS pattern.
  if(p.location&&!explicit||explicit&&(!abs(explicit)||!equal(explicit,folder))||!explicit&&!nsis||!clean(p.version)&&!nsis)return null;
  if(!nsis&&!/^(?:unins\d{3,5}|uninst|uninstall|uninstaller)\.exe$/i.test(filename)&&!equal(filename,'Uninstall '+stem+'.exe'))return null;
  if(cmd.currentUser&&!nsis)return null;
  return {key:p.key,name:p.name,version:p.version,folder,exe:cmd.exe,root,local,app,stem};
}
function absent(p,fsApi){
  try{fsApi.lstatSync(p);return false;}catch(e){return e?.code==='ENOENT';}
}
function ancestors(root){
  const list=[];let p=root;
  for(let n=0;n<40;n++){list.push(p);const next=win.dirname(p);if(equal(next,p))return list.reverse();p=next;}
  return [];
}
function pathCheck(c,fsApi){
  const parents=ancestors(c.root);
  if(!parents.length)return null;
  try{
    for(const p of parents){const st=fsApi.lstatSync(p);if(!st.isDirectory()||st.isSymbolicLink()||!equal(fsApi.realpathSync(p),p))return null;}
  }catch(_){return null;}
  // Distinguish missing from access denied, dangling junctions, files and uncertain states.
  return absent(c.folder,fsApi)&&absent(c.exe,fsApi)?parents:null;
}
function conflicts(p,c,rows,env){
  if(!Array.isArray(rows)||rows.filter(x=>x.scope==='user'&&equal(x.key||'',p.key)).length!==1)return true;
  return rows.some(x=>{
    if(x.scope==='user'&&equal(x.key||'',p.key))return false;
    if(equal(x.key||'',p.key)||norm(appName(x))===norm(c.app))return true;
    const loc=expandLocal(clean(x.location).replace(/^"([^"]+)"$/,'$1').replace(/\\+$/,''),env);
    const cmd=parseCommand(x.uninstall,env),f=cmd&&win.dirname(cmd.exe);
    return [loc,f].some(v=>v&&abs(v)&&(equal(v,c.folder)||inside(v,c.folder)||inside(c.folder,v)));
  });
}
function valuesOf(s){
  if(s?.status!=='ok'||s.subkeys!==0||!Array.isArray(s.values))return null;
  const v=new Map();
  for(const x of s.values){if(typeof x?.name!=='string'||v.has(x.name.toLowerCase())||!['String','ExpandString','DWord','QWord','MultiString','Binary','None'].includes(x.kind))return null;v.set(x.name.toLowerCase(),x.data);}
  return v;
}
function snapshotMatches(p,c,s,env){
  const v=valuesOf(s);if(!v)return false;
  const val=k=>v.get(k.toLowerCase());
  if(clean(val('DisplayName'))!==clean(p.name)||clean(val('DisplayVersion'))!==clean(p.version)||clean(val('Publisher'))!==clean(p.publisher)||clean(val('UninstallString'))!==clean(p.uninstall)||clean(val('InstallLocation'))!==clean(p.location))return false;
  for(const k of ['WindowsInstaller','SystemComponent','NoRemove','IsFramework','AppxPackage','PackageFamilyName','ParentKeyName','ReleaseType','BundleProviderKey','BundleUpgradeCode']){const x=val(k);if(x!==undefined&&x!==null&&x!==false&&x!==0&&x!==''&&x!=='0')return false;}
  // DisplayIcon and optional quiet command may be NSIS remnants in the same absent app folder, never elsewhere.
  const icon=clean(val('DisplayIcon'));if(icon){const q=expandLocal(icon.replace(/,\s*-?\d+$/,'').replace(/^"([^"]+)"$/,'$1'),env);if(!abs(q)||!inside(c.folder,q))return false;}
  const quiet=clean(val('QuietUninstallString'));if(quiet){const q=expandLocal(quiet,env);const m=q.match(/^"([^"]+\.exe)"\s+(?:\/currentuser\s+\/S|\/S\s+\/currentuser|\/S)$/i);if(!m||!equal(m[1],c.exe))return false;}
  return true;
}
function processClear(c,result){
  if(result?.ok!==true||!Array.isArray(result.list)||!result.list.length)return false;
  const app=norm(c.app),exe=norm(win.basename(c.exe,'.exe'));
  for(const p of result.list){
    if(typeof p?.name!=='string'||!p.name)return false;
    const n=norm(p.name.replace(/\.exe$/i,''));
    if(n===app||n===exe||n.startsWith(app)&&n.length<=app.length+32)return false;
    if(typeof p.path==='string'&&abs(p.path)&&(equal(p.path,c.exe)||inside(c.folder,p.path)))return false;
  }
  return true;
}
const snapScript=String.raw`
function ReadSnapshot($k) {
 $values=@(foreach($name in ($k.GetValueNames()|Sort-Object)) {
  [ordered]@{name=$name;kind=$k.GetValueKind($name).ToString();data=$k.GetValue($name,$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)}
 })
 [ordered]@{status='ok';subkeys=$k.SubKeyCount;values=$values}|ConvertTo-Json -Compress -Depth 12
}
`;
async function psObject(script){
  try{const r=await ps.run("$ErrorActionPreference='Stop';"+script,{timeout:45000});if(r.code!==0||!r.out)return null;const raw=r.out.replace(/^﻿/,'').trim();return {data:JSON.parse(raw),raw};}catch(_){return null;}
}
function safeRegExe(env,fsApi){
  const p=win.join(env.SystemRoot||'','System32','reg.exe');
  try{return abs(p)&&equal(fsApi.realpathSync(p),p)&&fsApi.statSync(p).isFile()?p:'';}catch(_){return '';}
}
function command(exe,args){
  return new Promise(resolve=>{
    let done=false,timeout;
    const finish=ok=>{if(done)return;done=true;clearTimeout(timeout);resolve(ok);};
    try{const cp=spawn(exe,args,{shell:false,windowsHide:true,stdio:'ignore'});cp.once('error',()=>finish(false));cp.once('close',code=>finish(code===0));timeout=setTimeout(()=>{try{cp.kill();}catch(_){}finish(false);},30000);}catch(_){finish(false);}
  });
}
function adapter(env=process.env,fsApi=fs){
  const q=ps.q,relative=k=>PARENT+'\\'+k,full=k=>'HKCU\\'+relative(k);
  return {
    async read(k){
      if(!KEY.test(k))return {status:'invalid'};
      const r=await psObject(snapScript+"try{$k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("+q(relative(k))+",$false);if($null -eq $k){'{\"status\":\"missing\"}'}else{try{ReadSnapshot $k}finally{$k.Dispose()}}}catch{'{\"status\":\"access\"}'}");
      return r?{...r.data,raw:r.raw}:{status:'access'};
    },
    async ancestors(list){
      const r=await psObject("try{$ok=$true;foreach($p in @("+list.map(q).join(',')+")){$i=Get-Item -LiteralPath $p -Force -ErrorAction Stop;if(-not $i.PSIsContainer -or ($i.Attributes -band [IO.FileAttributes]::ReparsePoint)){$ok=$false}};@{ok=$ok}|ConvertTo-Json -Compress}catch{'{\"ok\":false}'}");
      return r?.data?.ok===true;
    },
    async processes(){
      const r=await psObject("try{$list=@(Get-CimInstance Win32_Process -ErrorAction Stop|ForEach-Object{@{name=[string]$_.Name;path=[string]$_.ExecutablePath}});@{ok=$true;list=$list}|ConvertTo-Json -Compress -Depth 4}catch{'{\"ok\":false}'}");
      return r?.data||{ok:false};
    },
    async export(k,file){const exe=safeRegExe(env,fsApi);return KEY.test(k)&&exe?command(exe,['export',full(k),file]):false;},
    async remove(k,expectedRaw){
      if(!KEY.test(k)||typeof expectedRaw!=='string')return false;
      // DeleteSubKey (not DeleteSubKeyTree) refuses any newly present child key.
      const r=await psObject(snapScript+"try{$p=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("+q(PARENT)+",$true);if($null -eq $p){'{\"ok\":false}'}else{try{$k=$p.OpenSubKey("+q(k)+",$false);if($null -eq $k){'{\"ok\":false}'}else{try{$raw=ReadSnapshot $k;$valid=($raw -ceq "+q(expectedRaw)+" -and $k.SubKeyCount -eq 0)}finally{$k.Dispose()};if($valid){$p.DeleteSubKey("+q(k)+",$true);'{\"ok\":true}'}else{'{\"ok\":false}'}}}finally{$p.Dispose()}}}catch{'{\"ok\":false}'}");
      return r?.data?.ok===true;
    },
    async createEmpty(k){
      if(!KEY.test(k))return false;
      // Atomic creation disposition: never import over a key already created by another program.
      const cs='using System; using System.Runtime.InteropServices; public class BreatheRegistry { [DllImport("advapi32.dll",CharSet=CharSet.Unicode)] public static extern int RegCreateKeyExW(IntPtr key,string sub,int reserved,string cls,int options,int access,IntPtr security,out IntPtr result,out int disposition); [DllImport("advapi32.dll")] public static extern int RegCloseKey(IntPtr key); }';
      const r=await psObject("try{Add-Type -TypeDefinition "+q(cs)+" -ErrorAction Stop;$h=[IntPtr]::Zero;$d=0;$code=[BreatheRegistry]::RegCreateKeyExW([IntPtr](-2147483647),"+q(relative(k))+",0,$null,0,131103,[IntPtr]::Zero,[ref]$h,[ref]$d);if($h -ne [IntPtr]::Zero){[void][BreatheRegistry]::RegCloseKey($h)};@{ok=($code -eq 0 -and $d -eq 1)}|ConvertTo-Json -Compress}catch{'{\"ok\":false}'}");
      return r?.data?.ok===true;
    },
    async import(k,file){const exe=safeRegExe(env,fsApi);return KEY.test(k)&&exe?command(exe,['import',file]):false;}
  };
}
function verifyReg(bytes,key){
  if(!Buffer.isBuffer(bytes)||bytes.length<80||bytes.length>2*1024*1024||bytes[0]!==255||bytes[1]!==254)return false;
  const t=bytes.subarray(2).toString('utf16le');
  const sections=t.split(/\r?\n/).filter(x=>x.trim().startsWith('['));
  return t.startsWith('Windows Registry Editor Version 5.00')&&sections.length===1&&equal(sections[0].trim(),'[HKEY_CURRENT_USER\\'+PARENT+'\\'+key+']')&&!/^\s*(?:"(?:[^"\\]|\\.)*"|@)\s*=\s*-\s*$/m.test(t);
}
const subset=p=>({key:p.key,scope:p.scope,name:p.name,version:p.version,publisher:p.publisher,location:p.location,uninstall:p.uninstall,windowsInstaller:p.windowsInstaller,protected:p.protected});
const failure=(status,error)=>({ok:false,status,error});
function create({platform=process.platform,env=process.env,fsApi=fs,readRows,db=adapter(env,fsApi),backupRoot=path.join(P.data,'Sauvegardes-registre'),now=Date.now,logger=(status)=>diag.log('INFO','programs:orphan',{status})}={}){
  const pending=new Map(),restores=new Map();let busy=false;
  const report=(status,error)=>{try{logger(status);}catch(_){}return failure(status,error);};
  async function check(p,all,expectedRaw){
    const c=candidate(p,env),parents=c&&pathCheck(c,fsApi);
    if(platform!=='win32'||!c||!parents||conflicts(p,c,all,env))return null;
    const s=await db.read(c.key);
    if(!snapshotMatches(p,c,s,env)||typeof s.raw!=='string'||expectedRaw!==undefined&&s.raw!==expectedRaw)return null;
    if(!await db.ancestors(parents)||!processClear(c,await db.processes())||!pathCheck(c,fsApi))return null;
    return {c,s};
  }
  async function inspect(p,all){
    try{
      const checked=await check(p,all);
      if(!checked)return null;
      pending.clear();const token=crypto.randomUUID();pending.set(token,{p:subset(p),raw:checked.s.raw,at:now()});
      return {token,name:p.name,version:p.version};
    }catch(_){return null;}
  }
  function dirReady(){
    try{
      fsApi.mkdirSync(backupRoot,{recursive:true});
      const st=fsApi.lstatSync(backupRoot);
      return st.isDirectory()&&!st.isSymbolicLink()&&equal(fsApi.realpathSync(backupRoot),path.resolve(backupRoot));
    }catch(_){return false;}
  }
  function files(id){return UUID.test(id||'')?{reg:path.join(backupRoot,id+'.reg'),json:path.join(backupRoot,id+'.json')}:null;}
  function durable(file,data){const fd=fsApi.openSync(file,'wx');try{fsApi.writeFileSync(fd,data);fsApi.fsyncSync(fd);}finally{fsApi.closeSync(fd);}}
  function loadBackup(id){
    const f=files(id);if(!f||!dirReady())return null;
    try{
      for(const x of [f.reg,f.json]){const st=fsApi.lstatSync(x);if(!st.isFile()||st.isSymbolicLink()||!equal(fsApi.realpathSync(x),path.resolve(x)))return null;}
      const m=JSON.parse(fsApi.readFileSync(f.json,'utf8')),bytes=fsApi.readFileSync(f.reg);
      if(m.schema!==1||m.id!==id||!KEY.test(m.entry?.key||'')||!candidate(m.entry,env)||sha(bytes)!==m.sha256||!verifyReg(bytes,m.entry.key)||typeof m.snapshotHash!=='string')return null;
      return {f,m};
    }catch(_){return null;}
  }
  async function remove(token){
    const request=pending.get(token);pending.delete(token);
    if(!request||now()-request.at>5*60000||now()<request.at||busy)return report('invalid','Confirmation expirée ou indisponible. Recommence la vérification.');
    busy=true;
    try{
      // Fresh exact list and complete registry value snapshot before creating backup.
      const all=await readRows(),p=all.find(x=>x.scope==='user'&&equal(x.key,request.p.key));
      if(!p||JSON.stringify(subset(p))!==JSON.stringify(request.p)||!await check(p,all,request.raw))return report('changed','L’entrée ou l’état du programme a changé. Rien n’a été retiré.');
      if(!dirReady())return report('backup-failed','Impossible de créer une sauvegarde sûre. Rien n’a été retiré.');
      const id=crypto.randomUUID(),f=files(id);
      if(!absent(f.reg,fsApi)||!absent(f.json,fsApi)||!await db.export(p.key,f.reg))return report('backup-failed','Export du registre impossible. Rien n’a été retiré.');
      let bytes;try{const st=fsApi.lstatSync(f.reg);if(!st.isFile()||st.isSymbolicLink())throw Error('file');bytes=fsApi.readFileSync(f.reg);if(!verifyReg(bytes,p.key))throw Error('export');const fd=fsApi.openSync(f.reg,'r+');try{fsApi.fsyncSync(fd);}finally{fsApi.closeSync(fd);}
        durable(f.json,JSON.stringify({schema:1,id,createdAt:new Date(now()).toISOString(),entry:subset(p),sha256:sha(bytes),snapshotHash:sha(request.raw)}));
      }catch(_){return report('backup-failed','Sauvegarde non vérifiée. Rien n’a été retiré.');}
      if(!loadBackup(id))return report('backup-failed','Sauvegarde non relisible. Rien n’a été retiré.');
      // Re-read every field, path, process and unique registry identity after the durable export.
      const second=await readRows(),current=second.find(x=>x.scope==='user'&&equal(x.key,p.key));
      if(!current||JSON.stringify(subset(current))!==JSON.stringify(request.p)||!await check(current,second,request.raw))return report('changed','État modifié après sauvegarde. Rien n’a été retiré.');
      if(!await db.remove(p.key,request.raw))return report('remove-failed','Retrait non confirmé. La sauvegarde est conservée.');
      if((await db.read(p.key)).status!=='missing')return report('uncertain','Retrait non confirmé par Windows. Ne recommence pas ; la sauvegarde est conservée.');
      logger('removed');return {ok:true,status:'removed',backup:{id,name:p.name,version:p.version},message:'Entrée retirée de la liste Windows. Aucun fichier ni programme supprimé.'};
    }catch(_){return report('failed','Opération interrompue ; vérifie les Applications installées. Toute sauvegarde créée est conservée.');}
    finally{busy=false;}
  }
  function backups(){
    if(!dirReady())return [];
    try{return fsApi.readdirSync(backupRoot).filter(n=>n.endsWith('.json')).map(n=>loadBackup(n.slice(0,-5))).filter(Boolean).map(({m})=>({id:m.id,name:m.entry.name,version:m.entry.version,createdAt:m.createdAt})).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}catch(_){return [];}
  }
  function backupPath(id){return loadBackup(id)?.f?.reg||null;}
  async function prepareRestore(id){
    const b=loadBackup(id);if(!b)return failure('backup-invalid','Sauvegarde introuvable ou non vérifiée.');
    try{
      const c=candidate(b.m.entry,env),parents=c&&pathCheck(c,fsApi),key=await db.read(b.m.entry.key);
      if(!parents||key.status!=='missing'||!await db.ancestors(parents)||!processClear(c,await db.processes()))return failure('conflict','Entrée réinstallée, présente ou état non confirmé. Aucun écrasement autorisé.');
      if((await readRows()).some(x=>equal(x.key||'',c.key)||norm(appName(x))===norm(c.app)))return failure('conflict','Un programme correspondant existe déjà. Aucun écrasement autorisé.');
      restores.clear();const token=crypto.randomUUID();restores.set(token,{id,at:now()});return {ok:true,token,name:b.m.entry.name,version:b.m.entry.version};
    }catch(_){return failure('conflict','Restauration impossible à vérifier.');}
  }
  async function restore(token){
    const request=restores.get(token);restores.delete(token);
    if(!request||busy||now()-request.at>5*60000||now()<request.at)return failure('invalid','Confirmation expirée.');
    busy=true;
    try{
      const b=loadBackup(request.id);if(!b)return failure('backup-invalid','Sauvegarde non vérifiée.');
      // Re-evaluate conditions and require atomic creation of a new empty key.
      const c=candidate(b.m.entry,env),parents=c&&pathCheck(c,fsApi);
      if(!parents||(await db.read(c.key)).status!=='missing'||!await db.ancestors(parents)||!processClear(c,await db.processes())||(await readRows()).some(x=>equal(x.key||'',c.key)||norm(appName(x))===norm(c.app)))return failure('conflict','Le programme ou l’entrée existe déjà. Aucun écrasement effectué.');
      if(!await db.createEmpty(c.key))return failure('conflict','Impossible de créer une nouvelle entrée vide. Aucun import effectué.');
      const empty=await db.read(c.key);if(empty.status!=='ok'||empty.subkeys!==0||empty.values.length!==0)return failure('uncertain','Entrée modifiée pendant la restauration. Aucun import effectué.');
      if(!loadBackup(request.id)||!await db.import(c.key,b.f.reg))return failure('uncertain','Import non confirmé. Sauvegarde conservée ; vérifie l’entrée avant toute autre tentative.');
      const after=await db.read(c.key);
      if(after.status!=='ok'||sha(after.raw)!==b.m.snapshotHash)return failure('uncertain','Restauration non confirmée. Sauvegarde conservée.');
      logger('restored');return {ok:true,status:'restored',message:'Entrée de liste Windows restaurée. Aucun programme réinstallé.'};
    }catch(_){return failure('uncertain','Restauration non confirmée. Sauvegarde conservée.');}
    finally{busy=false;}
  }
  return {inspect,remove,backups,backupPath,prepareRestore,restore};
}
module.exports={create,candidate,pathCheck,conflicts,snapshotMatches,processClear,verifyReg,adapter};
