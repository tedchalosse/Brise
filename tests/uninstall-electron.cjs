'use strict';
// Actual renderer and preload in a safe Electron fixture. No real registry, cleanup or uninstall.
const {app,BrowserWindow,ipcMain}=require('electron');
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const {create}=require('../src/main/programs');
const orphanAdapter=require('../src/main/orphan-entry').adapter();
const fixture=process.env.BREATHE_FIXTURE_DIR;
if(process.platform!=='win32'||!fixture)throw Error('Windows fixture required');
const marker=path.join(fixture,'started.txt'),exe=path.join(fixture,'unins000.exe');
let launches=0,settings=0,mode='real';
const original={id:'fixture',scope:'user',name:'Cockpit2Ground (fixture)',version:'1',publisher:'Test only',location:fixture,uninstall:exe,sizeKb:1000};
const invalid={id:'bad',scope:'user',name:'Impossible (fixture)',version:'1',publisher:'Test only',location:fixture,uninstall:'cmd.exe /c echo fixture',sizeKb:200};
const orphanKey=process.env.BREATHE_ORPHAN_KEY,neighborKey=process.env.BREATHE_NEIGHBOR_KEY,orphanName=process.env.BREATHE_ORPHAN_NAME;
if(!orphanKey||!neighborKey||!orphanName)throw Error('Missing orphan fixture');
async function rowFor(k){const s=await orphanAdapter.read(k);if(s.status!=='ok')return null;const v=Object.fromEntries(s.values.map(x=>[x.name,x.data]));return {id:k,scope:'user',name:v.DisplayName,version:v.DisplayVersion||'',publisher:v.Publisher||'',location:v.InstallLocation||'',uninstall:v.UninstallString,sizeKb:100,windowsInstaller:false};}
const programs=create({readRows:async()=>[original,invalid,await rowFor(orphanKey),await rowFor(neighborKey)].filter(Boolean),orphanOptions:{backupRoot:path.join(fixture,'orphan backups'),logger:()=>{}},launch:async(plan)=>{launches++;if(mode==='refused')return {status:'refused'};if(mode==='failed')return {status:'failed',nativeCode:193};return require('../src/main/programs').shellExecute(plan);},logger:()=>{}});
let win;
function handle(ch,v){ipcMain.handle(ch,typeof v==='function'?v:()=>v);}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){const end=Date.now()+45000;while(Date.now()<end){if(await fn())return;await wait(100);}throw Error('Timeout: '+label);}
async function js(code){return win.webContents.executeJavaScript(code);}
async function click(sel){assert.equal(await js('(()=>{const e=document.querySelector('+JSON.stringify(sel)+');if(!e)return false;e.click();return true})()'),true,sel);}
async function choose(title){assert.equal(await js('Array.from(document.querySelectorAll("[data-act=uninstall]")).find(e=>e.closest(".row").textContent.includes('+JSON.stringify(title)+')).click()'),undefined);}
async function modalText(){return js("document.querySelector('#modal').hidden?'':document.querySelector('#modal').innerText");}
app.whenReady().then(async()=>{
  handle('app:info',{version:'1.2.0-test.6',windows:true});handle('settings:get',{auto:false});handle('history:get',[]);handle('safety:list',[]);
  handle('system:info',{drives:[]});handle('startup:list',{items:[]});handle('ext:list',[]);handle('msfs:details',{found:false,mods:[]});
  handle('programs:list',()=>programs.list());handle('programs:uninstall',(_e,id)=>programs.uninstall(id));
  handle('programs:orphan-remove',(_e,t)=>programs.orphanRemove(t));handle('programs:orphan-backups',()=>programs.orphanBackups());handle('programs:orphan-open',(_e,id)=>({ok:!!programs.orphanBackupPath(id)}));handle('programs:orphan-prepare-restore',(_e,id)=>programs.orphanPrepareRestore(id));handle('programs:orphan-restore',(_e,t)=>programs.orphanRestore(t));handle('programs:settings',()=>{settings++;return {ok:true};});
  win=new BrowserWindow({width:1100,height:800,show:false,webPreferences:{preload:path.resolve(__dirname,'../src/main/preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:false}});
  await win.loadFile(path.resolve(__dirname,'../src/renderer/index.html'));
  await until(async()=>await js("Boolean(document.querySelector('[data-go=programs]'))"),'nav');
  await click('[data-go=programs]');
  await until(async()=>await js("document.querySelector('[data-act=uninstall]')!==null"),'fixture list');
  await choose('Cockpit2Ground');assert.match(await modalText(),/Ouvrir le désinstallateur/);
  await click('#modal [data-act=modal-close]');await wait(300);assert.equal(launches,0);assert.equal(fs.existsSync(marker),false);
  await choose('Cockpit2Ground');await click('#modal [data-act=uninstall-go]');
  await until(()=>fs.existsSync(marker),'benign Windows EXE actual launch');
  await until(async()=>/Désinstallateur lancé/.test(await modalText()),'success modal');
  assert.equal(launches,1);await click('#modal [data-act=modal-close]');
  await choose('Impossible');await click('#modal [data-act=uninstall-go]');
  await until(async()=>/Applications installées/.test(await modalText()),'safe fallback');
  assert.equal(launches,1);assert.equal(settings,0);await click('#modal [data-act=uninstall-settings]');await until(()=>settings===1,'explicit fallback');
  mode='refused';await choose('Cockpit2Ground');await click('#modal [data-act=uninstall-go]');await until(async()=>/refusée/.test(await modalText()),'refusal modal');
  assert.equal(await js("Boolean(document.querySelector('#modal [data-act=uninstall-settings]'))"),false);await click('#modal [data-act=modal-close]');
  mode='failed';await choose('Cockpit2Ground');await click('#modal [data-act=uninstall-go]');await until(async()=>/n’a pas pu lancer/.test(await modalText()),'launch failure visible');
  assert.equal(launches,3);assert.equal(settings,1);
  await click('#modal [data-act=modal-close]');
  const originalKey=await orphanAdapter.read(orphanKey),neighborBefore=await orphanAdapter.read(neighborKey);
  assert.equal(originalKey.status,'ok');assert.equal(neighborBefore.status,'ok');
  async function orphanConfirm(){await choose(orphanName);await click('#modal [data-act=uninstall-go]');await until(async()=>await js("Boolean(document.querySelector('#modal [data-act=orphan-confirm]'))"),'orphan eligible');await click('#modal [data-act=orphan-confirm]');}
  await orphanConfirm();assert.match(await modalText(),/Sauvegarder et retirer/);await click('#modal [data-act=modal-close]');
  assert.equal((await orphanAdapter.read(orphanKey)).raw,originalKey.raw);assert.equal(programs.orphanBackups().length,0);
  await orphanConfirm();await click('#modal [data-act=orphan-remove]');
  await until(async()=>/Entrée obsolète retirée/.test(await modalText()),'orphan removed');
  assert.equal((await orphanAdapter.read(orphanKey)).status,'missing');assert.equal((await orphanAdapter.read(neighborKey)).raw,neighborBefore.raw);
  assert.equal(programs.orphanBackups().length,1);assert.equal(launches,3);assert.equal(fs.existsSync(process.env.BREATHE_ORPHAN_FOLDER),false);
  await click('#modal [data-act=orphan-backup-open]');await click('#modal [data-act=modal-close]');
  async function prepareRestore(){await click('[data-act=orphan-backups]');await until(async()=>await js("Boolean(document.querySelector('#modal [data-act=orphan-restore-prepare]'))"),'backup list');await click('#modal [data-act=orphan-restore-prepare]');await until(async()=>await js("Boolean(document.querySelector('#modal [data-act=orphan-restore]'))"),'restore confirmation');}
  await prepareRestore();await click('#modal [data-act=modal-close]');assert.equal((await orphanAdapter.read(orphanKey)).status,'missing');
  await prepareRestore();await click('#modal [data-act=orphan-restore]');await until(async()=>/Entrée restaurée/.test(await modalText()),'exact registry restore');
  assert.equal((await orphanAdapter.read(orphanKey)).raw,originalKey.raw);assert.equal((await orphanAdapter.read(neighborKey)).raw,neighborBefore.raw);
  assert.equal((await programs.orphanPrepareRestore(programs.orphanBackups()[0].id)).ok,false);
  console.log('PASS real renderer/preload IPC, safe launch, cancel, orphan HKCU export and exact deletion, neighbor unchanged, guarded restore and conflict refusal.');
  win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
setTimeout(()=>{console.error('Timeout overall');app.exit(1);},180000).unref();
