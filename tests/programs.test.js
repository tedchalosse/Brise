'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {create,splitCommand,planFor,shellExecute}=require('../src/main/programs');
const env={SystemRoot:'C:\\Windows',ProgramFiles:'C:\\Program Files','ProgramFiles(x86)':'C:\\Program Files (x86)',LOCALAPPDATA:'C:\\Users\\QA\\AppData\\Local'};
const location='C:\\Program Files (x86)\\Cockpit2Ground',exe=location+'\\unins000.exe',guid='{12345678-1234-1234-1234-1234567890AB}';
const p={id:'fixture-app',name:'Cockpit2Ground',publisher:'Fixture',version:'1',scope:'machine32',location,uninstall:'"'+exe+'"',sizeKb:1024};
const fsApi={realpathSync:x=>x,statSync:x=>({isFile:()=>x.toLowerCase().endsWith('.exe'),isDirectory:()=>!x.toLowerCase().endsWith('.exe')}),lstatSync:()=>({isSymbolicLink:()=>false})};
test('quoted, unquoted, spaces, official MSI full-interactive maintenance',()=>{
  assert.deepEqual(splitCommand(p.uninstall,env),{exe,args:''});
  assert.deepEqual(splitCommand(exe,env),{exe,args:''});
  assert.deepEqual(planFor(p,env,fsApi),{kind:'exe',exe,args:[]});
  assert.deepEqual(planFor({...p,uninstall:exe},env,fsApi),{kind:'exe',exe,args:[]});
  assert.deepEqual(planFor({...p,key:guid,windowsInstaller:true,uninstall:'MsiExec.exe /X'+guid},env,fsApi),{kind:'msi',exe:'C:\\Windows\\System32\\msiexec.exe',args:['/I',guid,'/qf']});
  assert.deepEqual(planFor({...p,key:guid,windowsInstaller:true,uninstall:'MsiExec.exe /I '+guid+' /qf'},env,fsApi).args,['/I',guid,'/qf']);
});
test('rejects arbitrary executable, shell, silent and unknown arguments, wrong registry identity',()=>{
  for(const cmd of ['cmd.exe /c anything','powershell.exe -command x','"'+exe+'" /S','"'+exe+'" /quiet','"'+exe+'" /silent','"'+exe+'" --uninstall','"'+exe+'" & whoami','"'+exe+'" ^x','"'+exe+'" | more','"'+exe+'"x','"'+location+'\\random.exe"','"C:\\Windows\\System32\\uninstall.exe"','"C:\\Program Files (x86)\\Other\\unins000.exe"','"\\\\server\\share\\unins000.exe"','"'+location+'\\..\\unins000.exe"','"%TEMP%\\unins000.exe"','"'+exe+':stream"'])assert.equal(planFor({...p,uninstall:cmd},env,fsApi),null,cmd);
  for(const cmd of ['MsiExec.exe /X'+guid+' /qn','MsiExec.exe /X'+guid+' /passive','C:\\Fake\\msiexec.exe /X'+guid,'MsiExec.exe /X{00000000-0000-0000-0000-000000000000}'])assert.equal(planFor({...p,key:guid,windowsInstaller:true,uninstall:cmd},env,fsApi),null);
  assert.equal(planFor({...p,key:guid,windowsInstaller:false,uninstall:'MsiExec.exe /X'+guid},env,fsApi),null);
  assert.equal(planFor({...p,location:''},env,fsApi),null);
  assert.equal(planFor(p,env,{...fsApi,realpathSync:x=>x===exe?'C:\\Other\\unins000.exe':x}),null);
});
test('opaque id, fresh registry re-read, protected and no double launch',async()=>{
  let entries=[p,{...p,id:'runtime',name:'Microsoft Visual C++'}],launches=0;
  let finish;
  const api=create({platform:'win32',readRows:async()=>entries,launch:()=>{launches++;return new Promise(resolve=>{finish=resolve;});},env,fsApi,logger:()=>{}});
  const list=await api.list(),r=list.find(x=>x.name===p.name);
  assert.match(r.id,/^[a-f0-9]{64}$/);assert.equal(r.uninstall,undefined);assert.equal(r.location,undefined);
  assert.equal((await api.uninstall('cmd.exe')).status,'missing');
  assert.equal((await api.uninstall(list.find(x=>x.protected).id)).status,'protected');
  entries=[{...p,uninstall:'"'+exe+'" /S'}];assert.equal((await api.uninstall(r.id)).status,'changed');assert.equal(launches,0);
  entries=[p];const first=api.uninstall(r.id);await new Promise(r=>setImmediate(r));assert.equal((await api.uninstall(r.id)).status,'busy');finish({status:'launched'});assert.equal((await first).ok,true);assert.equal(launches,1);
});
test('Windows refusal/failure/uncertain are never success, fallback is explicit',async()=>{
  for(const state of ['refused','failed','uncertain']){
    const api=create({platform:'win32',readRows:async()=>[p],launch:async()=>({status:state,nativeCode:1223}),env,fsApi,logger:()=>{}});
    const result=await api.uninstall((await api.list())[0].id);
    assert.equal(result.ok,false);assert.equal(result.status,state);assert.equal(result.fallback,state==='failed');
  }
  const api=create({platform:'win32',readRows:async()=>[{...p,uninstall:'cmd.exe /c x'}],launch:()=>{throw Error('must not launch');},env,fsApi,logger:()=>{}});
  assert.equal((await api.uninstall((await api.list())[0].id)).status,'unsafe');
});
test('PowerShell uses literal executable with spaces/apostrophe, no shell or silent or administrative verb',async()=>{
  let script='';
  const r=await shellExecute({kind:'exe',exe:"C:\\Program Files\\O'Brien\\unins000.exe",args:[]},async(s,o)=>{script=s;assert.equal(o.timeout,90000);return {code:0,out:'{"status":"launched"}'};});
  assert.equal(r.status,'launched');assert.match(script,/O''Brien/);assert.match(script,/Start-Process -FilePath/);assert.doesNotMatch(script,/-Verb RunAs|cmd\.exe|\/quiet|\/qn| -Wait /i);
  assert.equal((await shellExecute({exe,args:[]},async()=>({code:0,out:'{"status":"refused"}'}))).status,'refused');
  assert.equal((await shellExecute({exe,args:[]},async()=>({code:0,out:'{"status":"failed","nativeCode":193}'}))).nativeCode,193);
  assert.equal((await shellExecute({exe,args:[]},async()=>({code:1,out:''}))).status,'uncertain');
});

test('orphaned uninstall executable is distinct from failure; no cleanup or launch',async()=>{
  const missingFs={...fsApi,statSync:x=>{if(x===exe){const e=new Error('missing');e.code='ENOENT';throw e;}return fsApi.statSync(x);}};
  const api=create({platform:'win32',readRows:async()=>[p],launch:()=>{throw Error('must never launch');},env,fsApi:missingFs,logger:()=>{}});
  const result=await api.uninstall((await api.list())[0].id);
  assert.equal(result.status,'missing-exe');assert.equal(result.ok,false);assert.equal(result.fallback,true);assert.match(result.error,/introuvable/);
});
