'use strict';
// Module Microsoft Flight Simulator 2024 : caches et dossier Community.
const fsp = require('fs/promises');
const path = require('path');
const P = require('./paths');
const { exists, lstatSafe, sizeOf } = require('./fsutil');

const SIM_PROCS = ['flightsimulator2024', 'flightsimulator'];
const MONTH = 30 * 24 * 3600 * 1000;

function isRunning(running) {
  return SIM_PROCS.some((p) => running.has(p));
}

async function readCfg(file) {
  try {
    const txt = await fsp.readFile(file, 'utf8');
    const m = /InstalledPackagesPath\s+"([^"]+)"/i.exec(txt);
    return m ? path.normalize(m[1]) : '';
  } catch (e) { return null; }
}

async function installs() {
  const candidates = [
    { kind: 'Microsoft Store / Xbox', dir: path.join(P.local, 'Packages', 'Microsoft.Limitless_8wekyb3d8bbwe', 'LocalCache') },
    { kind: 'Steam', dir: path.join(P.roaming, 'Microsoft Flight Simulator 2024') },
  ];
  const out = [];
  for (const c of candidates) {
    const pkg = await readCfg(path.join(c.dir, 'UserCfg.opt'));
    if (pkg === null) continue;
    out.push({ kind: c.kind, cfgDir: c.dir, packagesPath: pkg, community: pkg ? path.join(pkg, 'Community') : '' });
  }
  return out;
}

async function filesMatching(dir, re) {
  const out = [];
  let entries = [];
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const ent of entries) {
    if (ent.isFile() && re.test(ent.name)) {
      const st = await lstatSafe(path.join(dir, ent.name));
      if (st) out.push({ path: path.join(dir, ent.name), size: st.size });
    }
  }
  return out;
}

async function rolling(list) {
  const targets = [];
  const roots = [];
  for (const i of list) {
    for (const dir of [i.cfgDir, i.packagesPath].filter(Boolean)) {
      roots.push(dir);
      targets.push(...(await filesMatching(dir, /\.ccc$/i)));
    }
  }
  return { targets, roots, bytes: targets.reduce((a, t) => a + t.size, 0) };
}

async function shaders(list) {
  const dirs = [];
  for (const i of list) dirs.push(path.join(i.cfgDir, 'Shaders'));
  dirs.push(
    path.join(P.local, 'D3DSCache'),
    path.join(P.local, 'NVIDIA', 'DXCache'),
    path.join(P.local, 'AMD', 'DxCache'),
    path.join(P.local, 'AMD', 'DxcCache'),
    path.join(P.local, 'Intel', 'ShaderCache'),
  );
  const targets = [];
  const roots = [];
  for (const d of new Set(dirs.map(d => path.normalize(d)))) {
    const rootStat = await lstatSafe(d);
    if (!rootStat || !rootStat.isDirectory() || rootStat.isSymbolicLink()) continue;
    roots.push(d);
    // on met de côté le contenu du dossier, le dossier lui-même reste
    let entries = [];
    try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch (e) { continue; }
    for (const ent of entries) {
      if (ent.isSymbolicLink()) continue;
      const full = path.join(d, ent.name);
      const s = await sizeOf(full, { deadline: Date.now() + 8000 });
      if (s.bytes && !s.partial) targets.push({ path: full, size: s.bytes });
    }
  }
  return { targets, roots, bytes: targets.reduce((a, t) => a + t.size, 0) };
}

// Pour l'accueil : seulement les caches de shaders. Le rolling cache n'y est pas, car le simulateur
// le recrée à la taille choisie dans ses options : le vider ne rend pas de place.
async function cacheTargets(running) {
  const list = await installs();
  if (!list.length) return { found: false, bytes: 0, targets: [], roots: [] };
  const s = await shaders(list);
  const run = isRunning(running);
  return { found: true, running: run, bytes: s.bytes, targets: run ? [] : s.targets, roots: s.roots };
}

function versionValue(v) {
  return String(v || '0').split('.').map((n) => parseInt(n, 10) || 0).reduce((a, n) => a * 1000 + n, 0);
}

async function readManifest(dir) {
  try { return JSON.parse((await fsp.readFile(path.join(dir, 'manifest.json'), 'utf8')).replace(/^﻿/, '')); } catch (e) { return null; }
}

async function scanModsIn(dir, parked) {
  const mods = [];
  let entries = [];
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { return mods; }
  for (const ent of entries) {
    if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
    const full = path.join(dir, ent.name);
    const st = await lstatSafe(full);
    const linked = ent.isSymbolicLink();
    const manifest = await readManifest(full);
    const hasLayout = await exists(path.join(full, 'layout.json'));
    const measured = linked ? null : await sizeOf(full, { deadline: Date.now() + 15000 });
    const size = measured && !measured.partial ? measured.bytes : null;
    mods.push({
      name: ent.name, parked, linked, size,
      title: manifest && manifest.title ? String(manifest.title) : '',
      creator: manifest && manifest.creator ? String(manifest.creator) : '',
      version: manifest && manifest.package_version ? String(manifest.package_version) : '',
      modified: st ? st.mtimeMs : 0,
      broken: !manifest ? 'Cassé : manifest.json manquant' : (!hasLayout ? 'Cassé : layout.json manquant' : ''),
    });
  }
  return mods;
}

async function details(running) {
  const list = await installs();
  const run = isRunning(running);
  const r = list.length ? await rolling(list) : { bytes: 0, targets: [] };
  const s = list.length ? await shaders(list) : { bytes: 0, targets: [] };
  const inst = list.find((i) => i.community) || null;
  let mods = [];
  if (inst) {
    mods = [
      ...(await scanModsIn(inst.community, false)),
      ...(await scanModsIn(path.join(inst.packagesPath, 'Community_desactive'), true)),
    ];
    // doublons : même titre + même créateur (ou même nom sans numéro de version)
    const groups = new Map();
    for (const m of mods.filter((x) => !x.parked)) {
      const key = m.title && m.creator ? (m.title + '|' + m.creator).toLowerCase() : m.name.toLowerCase();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    }
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      g.sort((a, b) => versionValue(b.version) - versionValue(a.version) || b.modified - a.modified);
      for (const m of g.slice(1)) m.duplicate = 'Doublon potentiel : version plus récente dans « ' + g[0].name + ' »';
    }
    const now = Date.now();
    for (const m of mods) {
      const months = Math.floor((now - m.modified) / MONTH);
      if (!m.parked && months >= 6) m.old = 'Pas modifié depuis ' + months + ' mois';
    }
  }
  return {
    found: list.length > 0,
    installs: list.map((i) => ({ kind: i.kind, packagesPath: i.packagesPath })),
    running: run,
    rolling: { bytes: r.bytes, files: r.targets.length },
    shaders: { bytes: s.bytes, items: s.targets.length },
    communityPath: inst ? inst.community : '',
    mods,
  };
}

function safeName(name) {
  return typeof name === 'string' && name && !/[\\/:]/.test(name) && name !== '.' && name !== '..';
}

// Met un mod de côté (Community_desactive) ou le remet dans Community. Rien n'est supprimé.
async function moveMod(name, park) {
  if (!safeName(name)) return { ok: false, error: 'Nom invalide' };
  const inst = (await installs()).find((i) => i.community);
  if (!inst) return { ok: false, error: 'Dossier Community introuvable' };
  const parkedDir = path.join(inst.packagesPath, 'Community_desactive');
  const from = park ? path.join(inst.community, name) : path.join(parkedDir, name);
  const to = park ? path.join(parkedDir, name) : path.join(inst.community, name);
  if (await exists(to)) return { ok: false, error: 'Un mod du même nom existe déjà' };
  try {
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.rename(from, to);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'Impossible de déplacer ce mod (le simulateur est-il ouvert ?)' };
  }
}

async function partTargets(part, running) {
  const list = await installs();
  if (!list.length || isRunning(running)) return { targets: [], roots: [] };
  if (part === 'rolling') return rolling(list);
  if (part === 'shaders') return shaders(list);
  return { targets: [], roots: [] };
}

module.exports = { installs, cacheTargets, details, moveMod, partTargets, isRunning };
