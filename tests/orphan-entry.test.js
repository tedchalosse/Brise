'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const {candidate,pathCheck,snapshotMatches,processClear,conflicts,verifyReg,create}=require('../src/main/orphan-entry');
const env={LOCALAPPDATA:'C:\\BreatheQA\\Local'};
const folder=env.LOCALAPPDATA+'\\Programs\\Air Caraibe Virtual',exe=folder+'\\Uninstall Air Caraibe Virtual.exe';
const entry={key:'4153dcb2-b38d-5f10-9770-c2289f9e50ef',scope:'user',name:'Air Caraibe Virtual 0.1.13-beta.2',version:'',publisher:'QA',windowsInstaller:false,protected:false,location:'',uninstall:'"'+exe+'" /currentuser'};
const parentList=['C:\\','C:\\BreatheQA','C:\\BreatheQA\\Local','C:\\BreatheQA\\Local\\Programs'];
const mkError=code=>Object.assign(new Error(code),{code});
const fakeFs={...fs,lstatSync(p){if(parentList.includes(p))return {isDirectory:()=>true,isSymbolicLink:()=>false};if(p===folder||p===exe)throw mkError('ENOENT');return fs.lstatSync(p);},realpathSync(p){return parentList.includes(p)?p:fs.realpathSync(p);}};
const vals=[['DisplayName',entry.name],['Publisher',entry.publisher],['UninstallString',entry.uninstall]].map(([name,data])=>({name,kind:'String',data}));
const snapshot={status:'ok',subkeys:0,values:vals};snapshot.raw=JSON.stringify(snapshot);
const regBytes=key=>Buffer.concat([Buffer.from([255,254]),Buffer.from('Windows Registry Editor Version 5.00\r\n\r\n[HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\'+key+']\r\n"DisplayName"="QA"\r\n','utf16le')]);
const c=candidate(entry,env);
test('strict NSIS currentuser, exact suffix, missing paths vs denial',()=>{
 assert.equal(c.folder,folder);assert.ok(pathCheck(c,fakeFs));
 for(const p of [{...entry,scope:'machine64'},{...entry,windowsInstaller:true},{...entry,protected:true},{...entry,name:'Shared 0.1.13-beta.2'},{...entry,name:'Air Caraibe Virtual'},{...entry,uninstall:'"'+exe+'" /S'},{...entry,uninstall:'"'+exe+'"'},{...entry,location:env.LOCALAPPDATA+'\\Programs'},{...entry,uninstall:'"'+folder+'\\..\\uninstall.exe" /currentuser'},{...entry,uninstall:'"%TEMP%\\Uninstall Air Caraibe Virtual.exe" /currentuser'}])assert.equal(candidate(p,env),null);
 assert.equal(pathCheck(c,{...fakeFs,lstatSync(p){if(p===folder)throw mkError('EACCES');return fakeFs.lstatSync(p);}}),null);
 assert.equal(pathCheck(c,{...fakeFs,lstatSync(p){if(p===folder)return {isDirectory:()=>true,isSymbolicLink:()=>true};return fakeFs.lstatSync(p);}}),null);
 assert.equal(snapshotMatches(entry,c,snapshot,env),true);assert.equal(snapshotMatches(entry,c,{...snapshot,subkeys:1},env),false);
 assert.equal(snapshotMatches(entry,c,{...snapshot,values:[...vals,{name:'WindowsInstaller',kind:'DWord',data:1}]},env),false);
 assert.equal(processClear(c,{ok:false}),false);assert.equal(processClear(c,{ok:true,list:[{name:'Air Caraibe Virtual.exe',path:''}]}),false);
 assert.equal(conflicts(entry,c,[entry,{...entry,key:'other'}],env),true);assert.equal(verifyReg(regBytes(entry.key),entry.key),true);assert.equal(verifyReg(regBytes('other'),entry.key),false);
});
function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'breathe-orphan-qa-'));let state=snapshot,removed=0,imports=0,failExport=false,changeExport=false,createConflict=false;
 const db={read:async()=>state,ancestors:async()=>true,processes:async()=>({ok:true,list:[{name:'unrelated.exe',path:''}]}),
 export:async(k,file)=>{if(failExport)return false;fs.writeFileSync(file,regBytes(k));if(changeExport)state={...snapshot,raw:'changed'};return true;},
 remove:async(k,raw)=>{if(raw!==state.raw)return false;removed++;state={status:'missing'};return true;},
 createEmpty:async()=>{if(createConflict||state.status!=='missing')return false;state={status:'ok',subkeys:0,values:[],raw:'empty'};return true;},
 import:async()=>{imports++;state=snapshot;return true;}};
 const rows=async()=>state.status==='ok'&&state.values?.length?[entry]:[];
 const api=create({platform:'win32',env,fsApi:fakeFs,readRows:rows,db,backupRoot:root,logger:()=>{}});
 return {api,root,stats:()=>({removed,imports,state}),fail:()=>failExport=true,change:()=>changeExport=true,conflict:()=>createConflict=true};
}
test('cancel, durable backup, one deletion and guarded restore',async()=>{
 const x=fixture();try{const r=await x.api.inspect(entry,[entry]);assert.ok(r?.token);assert.equal(x.stats().removed,0);assert.equal((await x.api.remove('invalid')).ok,false);const out=await x.api.remove(r.token);assert.equal(out.ok,true);assert.equal(x.stats().removed,1);assert.equal(x.api.backups().length,1);assert.ok(fs.existsSync(x.api.backupPath(out.backup.id)));assert.equal((await x.api.remove(r.token)).ok,false);const prep=await x.api.prepareRestore(out.backup.id);assert.equal(prep.ok,true);assert.equal(x.stats().imports,0);assert.equal((await x.api.restore(prep.token)).ok,true);assert.equal(x.stats().imports,1);assert.equal((await x.api.prepareRestore(out.backup.id)).ok,false);}finally{fs.rmSync(x.root,{recursive:true,force:true});}
});
test('failed export, changed snapshot and new key conflict never mutate past proof',async()=>{
 for(const mode of ['fail','change']){const x=fixture();try{const r=await x.api.inspect(entry,[entry]);x[mode]();assert.equal((await x.api.remove(r.token)).ok,false);assert.equal(x.stats().removed,0);}finally{fs.rmSync(x.root,{recursive:true,force:true});}}
 const x=fixture();try{const r=await x.api.inspect(entry,[entry]);const out=await x.api.remove(r.token);const prep=await x.api.prepareRestore(out.backup.id);x.conflict();assert.equal((await x.api.restore(prep.token)).ok,false);assert.equal(x.stats().imports,0);}finally{fs.rmSync(x.root,{recursive:true,force:true});}
});
