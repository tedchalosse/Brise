'use strict';
const { app, BrowserWindow, ipcMain, shell, Notification } = require('electron');
const path = require('path');
const P = require('./paths');
const ps = require('./ps');
const system = require('./system');
const cleaners = require('./cleaners');
const quarantine = require('./quarantine');
const msfs = require('./msfs');
const startup = require('./startup');
const programs = require('./programs');
const extensions = require('./extensions');
const files = require('./files');
const store = require('./store');
const schedule = require('./schedule');
const journal = require('./journal');
const diag = require('./diagnostic');
process.on('uncaughtExceptionMonitor', e => diag.log('ERROR', 'main:uncaught', {code:diag.errorCode(e)}));

const AUTO = process.argv.includes('--auto');
let win = null;
const lastCats = new Map(); // id -> catégorie complète (avec ses chemins)
let lastStartup = new Map();
let filesCancelled = false;

app.setAppUserModelId('fr.brise.nettoyeur');

const primary = app.requestSingleInstanceLock();
if (!primary) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
}

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

function throttle(fn, ms) {
  let last = 0;
  return (x) => { const now = Date.now(); if (now - last >= ms) { last = now; fn(x); } };
}

function publicCat(c) {
  const { targets, roots, ...rest } = c;
  return rest;
}

async function scanDrive(letter) {
  const info = await system.info();
  const running = await ps.runningProcesses();
  const cats = await cleaners.scanDrive(letter, { running, sid: info.sid, folders: info.folders });
  for (const c of cats) lastCats.set(c.id, c);
  return cats.map(publicCat);
}

// Nettoie les catégories choisies. Retourne ce qui a été fait, par type.
async function clean(ids, { silent = false } = {}) {
  const cats = [...new Set(ids)].map((id) => lastCats.get(id)).filter(Boolean);
  const result = { safetyBytes: 0, safetyBatch: null, skipped: 0, binBytes: 0, windowsFreed: 0, windowsRefused: false, problems: [] };
  journal.log('Nettoyage demandé :', cats.map((c) => c.id + ' (' + (c.bytes == null ? '?' : Math.round(c.bytes / 1048576) + ' Mo') + ')').join(', ') || 'rien');
  const progress = (step) => { if (!silent) send('clean:progress', step); };

  // 1. Corbeille de sécurité
  const toMove = [];
  for (const c of cats.filter((x) => x.mode === 'securite' && !x.blocked)) {
    const ok = cleaners.validTargets(c);
    if (ok.length < c.targets.length) journal.log('  ', c.id, ':', c.targets.length - ok.length, 'chemin(s) refusé(s) par le garde-fou');
    if (!ok.length && c.bytes) journal.log('  ', c.id, ': aucun fichier à déplacer (cibles :', c.targets.length, ', dossiers :', c.roots.join(' | '), ')');
    toMove.push(...ok.map((t) => ({ path: t.path, size: t.size, cat: c.id })));
  }
  if (toMove.length) {
    progress({ text: 'Mise en sécurité des fichiers…' });
    const label = 'Nettoyage du ' + new Date().toLocaleDateString('fr-FR') + ' à ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const r = await quarantine.putAway(toMove, label, (n, total) => progress({ text: 'Mise en sécurité… ' + n + ' / ' + total }));
    result.safetyBytes = r.bytes;
    result.safetyBatch = r.moved ? r.id : null;
    result.skipped = r.skipped;
    for (const c of cats) {
      const pc = r.perCat[c.id];
      if (pc && pc.skipped) result.problems.push({ title: c.title, bytes: pc.skippedBytes, count: pc.skipped, reason: Object.keys(pc.reasons).sort((a, b) => pc.reasons[b] - pc.reasons[a])[0] || '' });
    }
  }

  // 2. Corbeilles de Windows
  for (const c of cats.filter((x) => x.mode === 'corbeille')) {
    progress({ text: 'Vidage de la corbeille ' + c.drive + ':…' });
    const r = await ps.run('Clear-RecycleBin -DriveLetter ' + c.drive + ' -Force -ErrorAction Stop');
    journal.log('  Corbeille', c.drive + ':', r.code === 0 ? 'vidée' : 'erreur ' + r.err.slice(0, 200));
    if (r.code === 0) result.binBytes += c.bytes || 0;
  }

  // 3. Outils officiels de Windows (une seule demande d'autorisation)
  const winKeys = cats.filter((x) => x.mode === 'windows').map((x) => x.key);
  if (winKeys.length && !silent) {
    progress({ text: 'Windows nettoie les fichiers système (accepte la demande d’autorisation)…' });
    const r = await cleaners.runWindowsTools(winKeys, P.systemDrive);
    journal.log('  Outils Windows (' + winKeys.join(', ') + ') :', r);
    if (r && r.refused) result.windowsRefused = true;
    else if (r && r.freed > 0) result.windowsFreed = r.freed;
  }

  const total = result.safetyBytes + result.binBytes + result.windowsFreed;
  store.addHistory(total, silent ? 'auto' : 'manuel');
  for (const c of cats) lastCats.delete(c.id);
  return result;
}

// Mode automatique (tâche planifiée) : seulement ce qui est sûr, jamais pendant un vol.
async function autoClean() {
  const running = await ps.runningProcesses();
  if (msfs.isRunning(running)) return;
  await quarantine.purge();
  const info = await system.info();
  const ids = [];
  for (const d of info.drives.filter((x) => !x.external)) {
    const cats = await cleaners.scanDrive(d.letter, { running, sid: info.sid, folders: info.folders });
    for (const c of cats) {
      lastCats.set(c.id, c);
      if (c.mode === 'securite' && c.safe && c.defaultOn && !c.blocked && c.key !== 'msfs') ids.push(c.id);
    }
  }
  if (msfs.isRunning(await ps.runningProcesses())) return;
  const r = await clean(ids, { silent: true });
  if (r.safetyBytes > 100 * 1024 * 1024 && Notification.isSupported()) {
    new Notification({ title: 'Breathe', body: 'Nettoyage automatique : ' + (r.safetyBytes / 1024 ** 3).toFixed(1).replace('.', ',') + ' Go libérés.' }).show();
    await new Promise((res) => setTimeout(res, 4000));
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 880, minWidth: 980, minHeight: 640,
    backgroundColor: '#EEF4F5', title: 'Breathe', autoHideMenuBar: true, show: false,
    icon: path.join(__dirname, '..', 'renderer', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.on('render-process-gone', (_e, d) => diag.log('ERROR', 'renderer:gone', {reason:d.reason, exitCode:d.exitCode}));
  win.webContents.on('did-fail-load', (_e, code) => diag.log('ERROR', 'renderer:load', {code}));
  win.on('unresponsive', () => diag.log('WARN', 'renderer:unresponsive'));
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  // Les liens externes s'ouvrent dans le navigateur, jamais dans Breathe
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

function setupUpdates() {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = require('electron-updater');
    const channel = require('./update-channel').configure(autoUpdater, app.getVersion());
    diag.log('INFO', 'update:channel', {channel});
    let checking = false;
    const check = async () => {
      if (checking) return;
      checking = true;
      try { await autoUpdater.checkForUpdates(); }
      catch (e) { diag.log('ERROR', 'update:check', {code:diag.errorCode(e)}); }
      finally { checking = false; }
    };
    autoUpdater.on('update-available', info => diag.log('INFO', 'update:available', {version:info.version}));
    autoUpdater.on('update-not-available', () => diag.log('INFO', 'update:none'));
    autoUpdater.on('update-downloaded', (info) => send('update:ready', { version: info.version }));
    autoUpdater.on("error", e => { journal.log("Mise à jour :", e.message); diag.log("ERROR", "update:error", {code:diag.errorCode(e)}); });
    setTimeout(check, 15000).unref();
    setInterval(check, 6 * 60 * 60 * 1000).unref();
    ipcMain.handle('update:install', () => autoUpdater.quitAndInstall());
  } catch (e) { diag.log("ERROR", "update:setup", {code:diag.errorCode(e)}); }
}

function registerIpc() {
  const handle = (channel, fn) => ipcMain.handle(channel, diag.wrap(channel, fn));
  handle('app:info', () => ({ version: app.getVersion(), windows: process.platform === 'win32' }));
  handle('system:info', (e, force) => system.info(!!force));
  handle('scan:drive', (e, letter) => scanDrive(String(letter).toUpperCase().slice(0, 1)));
  handle('clean:run', (e, ids) => clean(Array.isArray(ids) ? ids.map(String) : []));

  handle('safety:list', () => quarantine.list());
  handle('safety:restore', (e, id) => quarantine.restore(String(id)));
  handle('safety:purge', (e, id) => quarantine.purge(String(id)));

  handle('msfs:details', async () => msfs.details(await ps.runningProcesses()));
  handle('msfs:clear', async (e, part) => {
    const t = await msfs.partTargets(part === 'rolling' ? 'rolling' : 'shaders', await ps.runningProcesses());
    const ok = t.targets.filter((x) => t.roots.some((r) => require('./fsutil').isInside(x.path, r)));
    if (!ok.length) return { bytes: 0 };
    const r = await quarantine.putAway(ok, part === 'rolling' ? 'Rolling cache MSFS' : 'Caches de shaders');
    if (part !== 'rolling') store.addHistory(r.bytes, 'msfs');
    const pc = r.perCat[''];
    r.reason = pc && pc.skipped ? Object.keys(pc.reasons)[0] : '';
    return r;
  });
  handle('msfs:mod', (e, name, park) => msfs.moveMod(String(name), !!park));

  handle('startup:list', async () => {
    const r = await startup.list();
    lastStartup = new Map(r.items.map((i) => [i.id, i]));
    return r;
  });
  handle('startup:set', (e, id, enabled) => {
    const entry = lastStartup.get(String(id));
    if (!entry || entry.protected) return { ok: false };
    return startup.setEnabled(entry, !!enabled);
  });

  handle('files:scan', async (e, drives) => {
    filesCancelled = false;
    const info = await system.info();
    const progress = throttle((p) => send('files:progress', p), 250);
    return files.scan({ drives: (drives || []).map((d) => String(d).toUpperCase().slice(0, 1)), folders: info.folders, onProgress: progress, isCancelled: () => filesCancelled });
  });
  handle('files:cancel', () => { filesCancelled = true; });
  handle('files:putAway', async (e, list) => {
    const targets = (Array.isArray(list) ? list : []).filter((t) => t && files.allowed(t.path)).map((t) => ({ path: t.path, size: Number(t.size) || 0 }));
    if (!targets.length) return { moved: 0, bytes: 0 };
    const r = await quarantine.putAway(targets, 'Fichiers choisis à la main');
    store.addHistory(r.bytes, 'fichiers');
    return r;
  });
  handle('shell:show', (e, p) => { if (typeof p === 'string' && /^[a-zA-Z]:\\/.test(p)) shell.showItemInFolder(p); });

  handle('programs:list', () => programs.list());
  handle('programs:uninstall', (e, id) => programs.uninstall(id));
  handle('programs:orphan-remove', (e, token) => programs.orphanRemove(token));
  handle('programs:orphan-backups', () => programs.orphanBackups());
  handle('programs:orphan-open', (e, id) => {const file=programs.orphanBackupPath(id);if(!file)return {ok:false};try{shell.showItemInFolder(file);return {ok:true};}catch(_){return {ok:false};}});
  handle('programs:orphan-prepare-restore', (e, id) => programs.orphanPrepareRestore(id));
  handle('programs:orphan-restore', (e, token) => programs.orphanRestore(token));
  handle('programs:settings', async () => {
    if(process.platform!=='win32')return {ok:false,error:'Windows uniquement.'};
    try{await shell.openExternal('ms-settings:appsfeatures');return {ok:true};}
    catch(_){return {ok:false,error:'Impossible d’ouvrir les Applications installées. Ouvre Paramètres → Applications dans Windows.'};}
  });
  handle('ext:list', () => extensions.list());
  handle('ext:open', (e, browser, id) => extensions.openPage(String(browser), String(id)));

  handle('settings:get', () => store.getSettings());
  handle('settings:auto', async (e, on) => {
    const exe = process.execPath;
    const r = on ? await schedule.enable(exe) : await schedule.disable();
    if (r.ok || !on) store.setSettings({ auto: !!on && r.ok });
    return store.getSettings();
  });
  handle('history:get', () => store.getHistory());
  handle('journal:open', () => shell.openPath(journal.file()));
}

app.whenReady().then(async () => {
  if (!primary) return;
  diag.log("INFO", "app:start", {version:app.getVersion(), platform:process.platform, auto:AUTO});
  if (AUTO) {
    try { await diag.wrap("auto:clean", autoClean)(); } catch (e) { /* déjà journalisé */ }
    app.quit();
    return;
  }
  registerIpc();
  createWindow();
  setupUpdates();
  ps.runningProcesses().then(r => { if (!msfs.isRunning(r)) return quarantine.purge(); }).catch(e => journal.log("Purge :", e.message));
  // Le programme a pu changer de dossier (Brise devenu Breathe) : on remet la tâche du dimanche à jour.
  if (store.getSettings().auto) schedule.enable(process.execPath).catch(() => {});
});

app.on('before-quit', () => { if (primary) diag.log('INFO', 'app:quit'); });
app.on('window-all-closed', () => app.quit());
