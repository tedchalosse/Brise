'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const call = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);
const on = (ch) => (fn) => { const h = (e, data) => fn(data); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); };

contextBridge.exposeInMainWorld('brise', {
  appInfo: call('app:info'),
  systemInfo: call('system:info'),
  scanDrive: call('scan:drive'),
  clean: call('clean:run'),
  onCleanProgress: on('clean:progress'),
  safetyList: call('safety:list'),
  safetyRestore: call('safety:restore'),
  safetyPurge: call('safety:purge'),
  msfsDetails: call('msfs:details'),
  msfsClear: call('msfs:clear'),
  msfsMod: call('msfs:mod'),
  startupList: call('startup:list'),
  startupSet: call('startup:set'),
  filesScan: call('files:scan'),
  filesCancel: call('files:cancel'),
  filesPutAway: call('files:putAway'),
  onFilesProgress: on('files:progress'),
  showInFolder: call('shell:show'),
  programsList: call('programs:list'),
  programsUninstall: call('programs:uninstall'),
  programsOrphanRemove: call('programs:orphan-remove'),
  programsOrphanBackups: call('programs:orphan-backups'),
  programsOrphanOpen: call('programs:orphan-open'),
  programsOrphanPrepareRestore: call('programs:orphan-prepare-restore'),
  programsOrphanRestore: call('programs:orphan-restore'),
  programsSettings: call('programs:settings'),
  extList: call('ext:list'),
  extOpen: call('ext:open'),
  settings: call('settings:get'),
  setAuto: call('settings:auto'),
  history: call('history:get'),
  openJournal: call('journal:open'),
  onUpdateReady: on('update:ready'),
  installUpdate: call('update:install'),
});
