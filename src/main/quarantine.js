'use strict';
// Corbeille de sécurité : les fichiers nettoyés sont mis de côté 7 jours sur leur propre disque,
// puis effacés. On peut tout remettre en place avant.
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const P = require('./paths');
const { exists, moveSameDrive, removeTree, readJsonSync, writeJsonSync, driveOf } = require('./fsutil');

const KEEP_DAYS = 7;
const DAY = 24 * 3600 * 1000;
const indexFile = () => path.join(P.data, 'securite.json');

function load() { return readJsonSync(indexFile(), { batches: [] }); }
function save(idx) { writeJsonSync(indexFile(), idx); }

function newBatchId() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${Math.random().toString(36).slice(2, 6)}`;
}

async function hideFolder(dir) {
  if (process.platform !== 'win32') return;
  const { spawn } = require('child_process');
  try { spawn('attrib', ['+h', dir], { windowsHide: true }); } catch (e) { /* pas grave */ }
}

// Met une liste de chemins (fichiers ou dossiers) dans la corbeille de sécurité.
// Chaque chemin doit avoir été validé par l'appelant (dans un dossier autorisé).
async function putAway(targets, label, onProgress) {
  const id = newBatchId();
  const batch = { id, label, date: Date.now(), entries: [], bytes: 0, skipped: 0 };
  let n = 0;
  const preparedRoots = new Set();
  for (const t of targets) {
    n++;
    const drive = driveOf(t.path);
    if (!drive) { batch.skipped++; continue; }
    const root = P.safetyRoot(drive);
    if (!preparedRoots.has(root)) {
      try { await fsp.mkdir(root, { recursive: true }); await hideFolder(root); } catch (e) { /* on essaie quand même */ }
      preparedRoots.add(root);
    }
    const stored = path.join(root, id, String(n) + '_' + path.basename(t.path).slice(0, 80));
    try {
      await moveSameDrive(t.path, stored);
      batch.entries.push({ orig: t.path, stored, size: t.size || 0 });
      batch.bytes += t.size || 0;
    } catch (e) {
      batch.skipped++; // fichier utilisé ou protégé : on n'insiste pas
    }
    if (onProgress && n % 50 === 0) onProgress(n, targets.length);
  }
  if (batch.entries.length) {
    const idx = load();
    idx.batches.unshift(batch);
    save(idx);
  }
  return { id, moved: batch.entries.length, bytes: batch.bytes, skipped: batch.skipped };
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
    if (await exists(dest)) {
      const ext = path.extname(dest);
      dest = dest.slice(0, dest.length - ext.length) + ' (restauré)' + ext;
    }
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
    try { await removeTree(d); } catch (e) { /* rien */ }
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
      const dirs = new Set(b.entries.map((e) => path.dirname(e.stored)));
      for (const d of dirs) {
        if (path.basename(d) !== b.id) continue;
        try { await removeTree(d); } catch (e) { /* rien */ }
      }
      freed += b.bytes;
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

module.exports = { putAway, restore, purge, list, KEEP_DAYS };
