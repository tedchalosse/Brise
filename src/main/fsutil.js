'use strict';
// Outils fichiers : parcours de dossiers sans suivre les liens, tailles, déplacements.
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

async function exists(p) {
  try { await fsp.lstat(p); return true; } catch (e) { return false; }
}

async function lstatSafe(p) {
  try { return await fsp.lstat(p); } catch (e) { return null; }
}

// Parcourt un dossier. Ne suit jamais les liens symboliques ni les jonctions.
// onFile(fullPath, stat) ; skipDir(fullPath, name) => true pour ignorer un dossier.
// Renvoie { files, partial } ; partial = vrai si la limite a été atteinte.
async function walk(root, onFile, opts = {}) {
  const { skipDir = null, maxFiles = Infinity, deadline = Infinity, onProgress = null, isCancelled = null } = opts;
  const rootStat = await lstatSafe(root);
  if (!rootStat || !rootStat.isDirectory() || rootStat.isSymbolicLink()) return { files: 0, partial: false };
  const stack = [root];
  let files = 0;
  let partial = false;
  while (stack.length) {
    if ((isCancelled && isCancelled()) || Date.now() > deadline || files >= maxFiles) { partial = true; break; }
    const dir = stack.pop();
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { continue; }
    const fileEntries = [];
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        if (skipDir && skipDir(full, ent.name)) continue;
        stack.push(full);
      } else if (ent.isFile()) {
        fileEntries.push(full);
      }
    }
    // stat par paquets pour aller plus vite
    for (let i = 0; i < fileEntries.length; i += 64) {
      if ((isCancelled && isCancelled()) || Date.now() > deadline || files >= maxFiles) return { files, partial: true };
      const chunk = fileEntries.slice(i, i + Math.min(64, maxFiles - files));
      if (chunk.length < Math.min(64, fileEntries.length - i)) partial = true;
      const stats = await Promise.all(chunk.map(lstatSafe));
      for (let j = 0; j < chunk.length; j++) {
        const st = stats[j];
        if ((isCancelled && isCancelled()) || Date.now() > deadline || files >= maxFiles) return { files, partial: true };
        if (!st || !st.isFile()) continue;
        files++;
        await onFile(chunk[j], st);
      }
    }
    if (onProgress) onProgress(dir, files);
  }
  return { files, partial };
}

// Taille d'un dossier (ou d'un fichier). Options : olderThanMs pour ne compter que les vieux fichiers.
async function sizeOf(target, opts = {}) {
  const st = await lstatSafe(target);
  if (!st || st.isSymbolicLink()) return { bytes: 0, count: 0, files: [] };
  if (st.isFile()) {
    if ((opts.isCancelled && opts.isCancelled()) || Date.now() > (opts.deadline ?? Infinity) || (opts.maxFiles ?? Infinity) <= 0) return { bytes: 0, count: 0, files: [], partial: true };
    if ((opts.olderThanMs && Date.now() - st.mtimeMs < opts.olderThanMs) || (opts.filter && !opts.filter(target, st))) return { bytes: 0, count: 0, files: [], partial: false };
    return { bytes: st.size, count: 1, files: [{ path: target, size: st.size, mtime: st.mtimeMs }], partial: false };
  }
  const { olderThanMs = 0, keepList = false, filter = null } = opts;
  const now = Date.now();
  let bytes = 0;
  let count = 0;
  const files = [];
  const result = await walk(target, (p, s) => {
    if (olderThanMs && now - s.mtimeMs < olderThanMs) return;
    if (filter && !filter(p, s)) return;
    bytes += s.size;
    count++;
    if (keepList) files.push({ path: p, size: s.size, mtime: s.mtimeMs });
  }, opts);
  return { bytes, count, files, partial: result.partial };
}

// Vérifie qu'un chemin est bien à l'intérieur d'un dossier racine (garde-fou avant tout déplacement).
function isInside(child, root) {
  const rel = path.relative(path.resolve(root), path.resolve(child));
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

function driveOf(p) {
  const m = /^([a-zA-Z]):/.exec(path.resolve(p));
  if (m) return m[1].toUpperCase();
  return process.env.BRISE_TEST_DRIVE || ''; // tests hors Windows uniquement
}

// Déplacement sur le même disque (instantané). Ne copie jamais : si ça échoue, on laisse le fichier.
async function moveSameDrive(from, to) {
  await fsp.mkdir(path.dirname(to), { recursive: true });
  await fsp.rename(from, to);
}

async function removeTree(p) {
  await fsp.rm(p, { recursive: true, force: true, maxRetries: 2 });
}

function readJsonSync(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch (e) { return fallback; }
}

function writeJsonSync(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

module.exports = { exists, lstatSafe, walk, sizeOf, isInside, driveOf, moveSameDrive, removeTree, readJsonSync, writeJsonSync };
