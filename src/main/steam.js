'use strict';
// Bibliothèques Steam : téléchargements inachevés et caches de shaders.
const fsp = require('fs/promises');
const path = require('path');
const ps = require('./ps');
const { exists, sizeOf, driveOf } = require('./fsutil');

let libsCache = null;

async function steamPath() {
  const rows = await ps.json("$r=(Get-ItemProperty 'HKCU:\\Software\\Valve\\Steam').SteamPath");
  const p = rows[0];
  return p ? path.normalize(String(p)) : '';
}

// Lit libraryfolders.vdf pour trouver toutes les bibliothèques Steam.
function parseLibraries(vdfText) {
  const out = [];
  const re = /"path"\s+"([^"]+)"/g;
  let m;
  while ((m = re.exec(vdfText))) out.push(path.normalize(m[1].replace(/\\\\/g, '\\')));
  return out;
}

async function libraries() {
  if (libsCache) return libsCache;
  const root = await steamPath();
  const libs = new Set();
  if (root) {
    libs.add(root);
    try {
      const txt = await fsp.readFile(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const l of parseLibraries(txt)) libs.add(l);
    } catch (e) { /* pas de fichier */ }
  }
  libsCache = [...libs];
  return libsCache;
}

async function junkOnDrive(drive, running) {
  const libs = (await libraries()).filter((l) => driveOf(l) === drive);
  const result = { bytes: 0, targets: [], roots: [], running: running.has('steam') || running.has('steamwebhelper') };
  for (const lib of libs) {
    const apps = path.join(lib, 'steamapps');
    if (!(await exists(apps))) continue;
    result.roots.push(apps);
    for (const sub of ['downloading', 'temp', 'shadercache']) {
      const dir = path.join(apps, sub);
      let entries = [];
      try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { continue; }
      // on met de côté le contenu (un dossier par jeu), pas le dossier lui-même
      for (const ent of entries) {
        if (ent.isSymbolicLink()) continue;
        const full = path.join(dir, ent.name);
        const s = await sizeOf(full, { deadline: Date.now() + 10000 });
        if (s.bytes > 0) { result.targets.push({ path: full, size: s.bytes }); result.bytes += s.bytes; }
      }
    }
  }
  if (result.running) { result.targets = []; }
  return result;
}

module.exports = { libraries, junkOnDrive, parseLibraries };
