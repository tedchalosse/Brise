'use strict';
// Corbeille de sécurité : les fichiers nettoyés sont mis de côté 7 jours sur leur propre disque,
// puis effacés. On peut tout remettre en place avant.
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const P = require('./paths');
const { exists, moveSameDrive, removeTree, readJsonSync, writeJsonSync, driveOf } = require('./fsutil');
const { log } = require('./journal');

const KEEP_DAYS = 7;
const DAY = 24 * 3600 * 1000;
const indexFile = () => path.join(P.data, 'securite.json');

function load() {
  try { const idx = JSON.parse(fs.readFileSync(indexFile(), "utf8")); if (!Array.isArray(idx.batches)) throw new Error("Index invalide"); return idx; }
  catch (e) { if (e.code === "ENOENT") return { batches: [] }; throw e; }
}
function save(idx) { writeJsonSync(indexFile(), idx); }

function newBatchId() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${Math.random().toString(36).slice(2, 6)}`;
}

async function hideFolder(dir) {
  if (process.platform !== 'win32') return;
  const { spawn } = require('child_process');
  try { spawn('attrib.exe', ['+h', dir], { windowsHide: true }).on('error', () => {}); } catch (e) { /* pas grave */ }
}

const REASONS = {
  EBUSY: 'fichier utilisé par un programme',
  EPERM: 'fichier utilisé ou protégé par Windows',
  EACCES: 'accès refusé',
  ENOENT: 'fichier déjà disparu',
  EXDEV: 'pas sur le même disque',
};

// Prépare un dossier de mise de côté sur le même disque que le fichier.
// D'abord la corbeille de sécurité habituelle, sinon un dossier « Breathe-Securite » à côté du fichier.
async function prepareRoot(drive, filePath, cache) {
  const main = P.safetyRoot(drive);
  if (!cache.has(main)) {
    try { await fsp.mkdir(main, { recursive: true }); await hideFolder(main); cache.set(main, true); } catch (e) {
      cache.set(main, false);
      log('Corbeille de sécurité impossible à créer :', main, e.code || e.message);
    }
  }
  if (cache.get(main)) return main;
  const local = path.join(path.dirname(filePath), 'Breathe-Securite');
  if (!cache.has(local)) {
    try { await fsp.mkdir(local, { recursive: true }); await hideFolder(local); cache.set(local, true); } catch (e) { cache.set(local, false); }
  }
  return cache.get(local) ? local : main;
}

// Met une liste de chemins (fichiers ou dossiers) dans la corbeille de sécurité.
// Chaque chemin doit avoir été validé par l'appelant (dans un dossier autorisé).
// t.cat (facultatif) permet de rendre un bilan par catégorie.
async function putAway(targets, label, onProgress) {
  const id = newBatchId();
  const batch = { id, label, date: Date.now(), entries: [], bytes: 0, skipped: 0 };
  const idx = load();
  idx.batches.unshift(batch);
  const perCat = Object.create(null);
  const roots = new Map();
  let n = 0;
  log('Mise en sécurité :', label, '-', targets.length, 'élément(s)');
  for (const t of targets) {
    n++;
    const key = t.cat || '';
    if (!perCat[key]) perCat[key] = { moved: 0, bytes: 0, skipped: 0, skippedBytes: 0, reasons: {} };
    const pc = perCat[key];
    const drive = driveOf(t.path);
    let error = null;
    if (!drive) error = { code: 'EXDEV' };
    else {
      const root = await prepareRoot(drive, t.path, roots);
      const stored = path.join(root, id, String(n) + '_' + path.basename(t.path).slice(0, 80));
      try {
        const entry = { orig: t.path, stored, size: t.size || 0 };
        batch.entries.push(entry);
        batch.bytes += entry.size;
        save(idx); // journal avant déplacement
        try { await moveSameDrive(t.path, stored); } catch (e) {
          batch.entries.pop(); batch.bytes -= entry.size; save(idx); throw e;
        }
        pc.moved++;
        pc.bytes += t.size || 0;
      } catch (e) { error = e; }
    }
    if (error) {
      batch.skipped++;
      pc.skipped++;
      pc.skippedBytes += t.size || 0;
      const reason = REASONS[error.code] || 'erreur ' + (error.code || '');
      pc.reasons[reason] = (pc.reasons[reason] || 0) + 1;
      if ((t.size || 0) > 50 * 1024 * 1024 || pc.skipped <= 5) log('  Pas déplacé :', t.path, '-', reason, error.message ? '(' + error.message + ')' : '');
    }
    if (onProgress && n % 50 === 0) onProgress(n, targets.length);
  }
  if (!batch.entries.length) idx.batches = idx.batches.filter(b => b.id !== id);
  save(idx);
  log('  Bilan :', batch.entries.length, 'déplacé(s),', batch.skipped, 'laissé(s),', Math.round(batch.bytes / 1048576), 'Mo');
  return { id, moved: batch.entries.length, bytes: batch.bytes, skipped: batch.skipped, perCat };
}

async function restore(batchId) {
  const idx = load();
  const batch = idx.batches.find((b) => b.id === batchId);
  if (!batch) return { ok: false, error: 'Introuvable' };
  let restored = 0;
  let failed = 0;
  const left = [];
  for (const e of batch.entries) {
    let dest = e.orig;
    const ext = path.extname(dest);
    const base = dest.slice(0, dest.length - ext.length);
    let n = 0;
    while (await exists(dest)) { n++; dest = base + (n === 1 ? " (restauré)" : ` (restauré ${n})`) + ext; }
    try { await moveSameDrive(e.stored, dest); restored++; } catch (err) { failed++; left.push(e); }
  }
  if (left.length) { batch.entries = left; batch.bytes = left.reduce((a, x) => a + x.size, 0); } else {
    idx.batches = idx.batches.filter((b) => b.id !== batchId);
    await cleanupBatchFolders(batch);
  }
  save(idx);
  return { ok: failed === 0, restored, failed };
}

async function cleanupBatchFolders(batch) {
  const dirs = new Set(batch.entries.map((e) => path.dirname(e.stored)));
  for (const d of dirs) {
    if (path.basename(d) !== batch.id) continue; // garde-fou : on ne supprime que le dossier du lot
    try { await fsp.rmdir(d); } catch (e) { /* ne jamais supprimer des fichiers non référencés */ }
  }
}

// Efface définitivement un lot (ou tous les lots expirés si batchId est absent).
async function purge(batchId) {
  const idx = load();
  const now = Date.now();
  const keep = [];
  let freed = 0;
  for (const b of idx.batches) {
    const expired = now - b.date > KEEP_DAYS * DAY;
    if (batchId ? b.id === batchId : expired) {
      // disque externe débranché : on attend qu'il revienne
      const drives = new Set(b.entries.map((e) => driveOf(e.stored)));
      let available = true;
      for (const d of drives) { if (!fs.existsSync(d + ':\\') && process.platform === 'win32') available = false; }
      if (!available) { keep.push(b); continue; }
      const left = [];
      for (const e of b.entries) {
        if (path.basename(path.dirname(e.stored)) !== b.id) { left.push(e); continue; }
        try { await fsp.lstat(e.stored); await removeTree(e.stored); freed += e.size; }
        catch (err) { if (err.code !== 'ENOENT') left.push(e); }
      }
      await cleanupBatchFolders(b);
      if (left.length) { b.entries = left; b.bytes = left.reduce((a,e) => a + e.size, 0); keep.push(b); }
    } else {
      keep.push(b);
    }
  }
  idx.batches = keep;
  save(idx);
  return { freed };
}

function list() {
  const idx = load();
  return idx.batches.map((b) => ({
    id: b.id, label: b.label, date: b.date, bytes: b.bytes, count: b.entries.length,
    expires: b.date + KEEP_DAYS * DAY,
    sample: b.entries.slice(0, 5).map((e) => e.orig),
  }));
}

let queue = Promise.resolve();
function serial(fn) { return (...args) => { const task = queue.then(() => fn(...args)); queue = task.catch(() => {}); return task; }; }
module.exports = { putAway: serial(putAway), restore: serial(restore), purge: serial(purge), list, KEEP_DAYS };
