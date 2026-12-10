'use strict';
// Ce qui peut être nettoyé, disque par disque, et comment on le nettoie.
//  - mode "securite" : déplacé dans la corbeille de sécurité (annulable 7 jours)
//  - mode "corbeille" : vidage de la corbeille de Windows (pas d'annulation)
//  - mode "windows"  : outil officiel de Windows (Nettoyage de disque), en administrateur, pas d'annulation
const fsp = require('fs/promises');
const path = require('path');
const P = require('./paths');
const ps = require('./ps');
const { exists, sizeOf, isInside } = require('./fsutil');
const msfs = require('./msfs');
const steam = require('./steam');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

const BROWSERS = [
  { name: 'Chrome', proc: 'chrome', base: () => path.join(P.local, 'Google', 'Chrome', 'User Data') },
  { name: 'Edge', proc: 'msedge', base: () => path.join(P.local, 'Microsoft', 'Edge', 'User Data') },
  { name: 'Brave', proc: 'brave', base: () => path.join(P.local, 'BraveSoftware', 'Brave-Browser', 'User Data') },
];

// Indicateurs du "Nettoyage de disque" de Windows (cleanmgr /sagerun)
const WINDOWS_FLAGS = {
  winold: ['Previous Installations', 'Temporary Setup Files', 'Windows Upgrade Log Files', 'Windows ESD installation files'],
  updates: ['Update Cleanup', 'Delivery Optimization Files'],
  drivers: ['Device Driver Packages'],
  thumbs: ['Thumbnail Cache'],
  errors: ['Windows Error Reporting Files', 'Windows Error Reporting Archive Files', 'Windows Error Reporting Queue Files',
    'System error memory dump files', 'System error minidump files'],
};

function item(drive, key, fields) {
  return Object.assign({
    id: drive + ':' + key, key, drive, mode: 'securite', safe: true, defaultOn: true,
    bytes: 0, count: 0, targets: [], roots: [], blocked: '', note: '',
  }, fields);
}

async function chromiumCacheDirs(base) {
  const out = [];
  let entries = [];
  try { entries = await fsp.readdir(base, { withFileTypes: true }); } catch (e) { return out; }
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    if (ent.name === 'Default' || /^Profile \d+$/.test(ent.name) || ent.name === 'Guest Profile') {
      for (const sub of ['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache']) {
        out.push(path.join(base, ent.name, sub));
      }
    }
  }
  for (const sub of ['GrShaderCache', 'ShaderCache', 'GraphiteDawnCache']) out.push(path.join(base, sub));
  return out;
}

async function firefoxCacheDirs() {
  const base = path.join(P.local, 'Mozilla', 'Firefox', 'Profiles');
  const out = [];
  let entries = [];
  try { entries = await fsp.readdir(base, { withFileTypes: true }); } catch (e) { return out; }
  for (const ent of entries) {
    if (ent.isDirectory()) { out.push(path.join(base, ent.name, 'cache2')); out.push(path.join(base, ent.name, 'startupCache')); }
  }
  return out;
}

async function collectDirs(dirs) {
  const targets = [];
  let bytes = 0;
  for (const d of dirs) {
    if (!(await exists(d))) continue;
    const s = await sizeOf(d, { deadline: Date.now() + 20000 });
    if (s.bytes > 0) { targets.push({ path: d, size: s.bytes }); bytes += s.bytes; }
  }
  return { targets, bytes };
}

// ---------- Disque système ----------
async function scanSystem(ctx) {
  const D = P.systemDrive;
  const list = [];
  const running = ctx.running;

  // 1. Fichiers temporaires (plus vieux qu'un jour, pour ne pas gêner un programme ouvert)
  {
    // garde-fou : on n'accepte que de vrais dossiers « Temp » (jamais la racine d'un disque)
    const roots = [P.temp, path.join(P.windir, 'Temp')].filter((r) => /[\\/]temp$/i.test(path.resolve(r)) && path.resolve(r).split(/[\\/]/).filter(Boolean).length >= 2);
    const targets = [];
    let bytes = 0;
    for (const r of roots) {
      const s = await sizeOf(r, { olderThanMs: DAY, keepList: true, deadline: Date.now() + 30000 });
      for (const f of s.files) targets.push({ path: f.path, size: f.size });
      bytes += s.bytes;
    }
    list.push(item(D, 'temp', { title: 'Fichiers temporaires Windows', desc: 'Restes d’installations et de logiciels, plus vieux d’un jour', icon: 'temp', color: 'teal', bytes, count: targets.length, targets, roots }));
  }

  // 2. Caches des navigateurs
  {
    const found = [];
    const closedDirs = [];
    const roots = [];
    const blockedNames = [];
    for (const b of BROWSERS) {
      const base = b.base();
      if (!(await exists(base))) continue;
      found.push(b.name);
      roots.push(base);
      if (running.has(b.proc)) { blockedNames.push(b.name); continue; }
      closedDirs.push(...(await chromiumCacheDirs(base)));
    }
    const ff = await firefoxCacheDirs();
    if (ff.length) {
      found.push('Firefox');
      roots.push(path.join(P.local, 'Mozilla', 'Firefox', 'Profiles'));
      if (running.has('firefox')) blockedNames.push('Firefox'); else closedDirs.push(...ff);
    }
    if (found.length) {
      const c = await collectDirs(closedDirs);
      list.push(item(D, 'browsers', {
        title: 'Cache des navigateurs', icon: 'web', color: 'amber',
        desc: found.join(', ') + ' · tes mots de passe et ton historique ne sont pas touchés',
        bytes: c.bytes, count: c.targets.length, targets: c.targets, roots,
        blocked: blockedNames.length ? 'Ferme ' + blockedNames.join(' et ') + ' pour nettoyer son cache' : '',
      }));
    }
  }

  // 3. Caches de Microsoft Flight Simulator 2024
  {
    const m = await msfs.cacheTargets(running);
    if (m.found) {
      list.push(item(D, 'msfs', {
        title: 'Caches de shaders (MSFS et carte graphique)', icon: 'plane', color: 'violet', safe: false, tag: 'Simu fermé',
        desc: 'Se recréent au besoin. Le rolling cache est dans le module MSFS',
        bytes: m.bytes, count: m.targets.length, targets: m.targets, roots: m.roots,
        blocked: m.running ? 'Ferme le simulateur pour vider ses caches' : '',
      }));
    }
  }

  // 4. Ancien Windows (Windows.old)
  {
    const dirs = [path.join(D + ':\\', 'Windows.old'), path.join(D + ':\\', '$WINDOWS.~BT'), path.join(D + ':\\', '$Windows.~WS')];
    let bytes = 0;
    let present = false;
    for (const d of dirs) {
      if (await exists(d)) { present = true; bytes += (await sizeOf(d, { deadline: Date.now() + 25000 })).bytes; }
    }
    if (present) {
      list.push(item(D, 'winold', {
        title: 'Ancien Windows (Windows.old)', icon: 'win', color: 'blue', mode: 'windows',
        desc: 'Sert seulement à revenir à l’ancienne version de Windows', bytes: bytes || null,
      }));
    }
  }

  // 5. Anciennes mises à jour Windows
  {
    const s = await sizeOf(path.join(P.windir, 'SoftwareDistribution', 'Download'), { deadline: Date.now() + 15000 });
    list.push(item(D, 'updates', {
      title: 'Anciennes mises à jour Windows', icon: 'maj', color: 'blue', mode: 'windows',
      desc: 'Fichiers gardés après les mises à jour déjà installées', bytes: s.bytes || null,
    }));
  }

  // 6. Points de restauration (on garde toujours le plus récent)
  {
    const rows = await ps.json(
      "$v=(Get-CimInstance Win32_Volume -Filter \"DriveLetter='" + D + ":'\").DeviceID;" +
      '$sc=@(Get-CimInstance Win32_ShadowCopy | Where-Object { $_.VolumeName -eq $v });' +
      '$st=Get-CimInstance Win32_ShadowStorage | Where-Object { $_.Volume.DeviceID -eq $v } | Select-Object -First 1;' +
      '$r=[pscustomobject]@{ count=$sc.Count; used=[double]$st.UsedSpace; known=[bool]$v }');
    const r = rows[0] || {};
    const count = Number(r.count || 0);
    const used = Number(r.used || 0);
    if (count > 1) {
      list.push(item(D, 'restore', {
        title: 'Anciens points de restauration', icon: 'restore', color: 'teal', mode: 'windows',
        desc: count + ' points trouvés : on garde le plus récent, au cas où',
        bytes: used ? Math.round(used * (count - 1) / count) : null,
      }));
    } else if (count === 0 && !used) {
      // Windows n'a pas donné l'information sans droits administrateur
      list.push(item(D, 'restore', {
        title: 'Anciens points de restauration', icon: 'restore', color: 'teal', mode: 'windows', defaultOn: false,
        desc: 'On garde toujours le plus récent. Windows calculera la place libérée', bytes: null,
      }));
    }
  }

  // 7. Anciens pilotes
  list.push(item(D, 'drivers', {
    title: 'Anciens pilotes', icon: 'chip', color: 'violet', mode: 'windows',
    desc: 'Vieilles versions de pilotes que Windows garde : il ne retire que celles qui ne servent plus', bytes: null,
  }));

  // 8. Cache des miniatures
  {
    const dir = path.join(P.local, 'Microsoft', 'Windows', 'Explorer');
    const s = await sizeOf(dir, { filter: (p) => /^(thumbcache|iconcache)_.*\.db$/i.test(path.basename(p)) });
    if (s.bytes) {
      list.push(item(D, 'thumbs', {
        title: 'Cache des miniatures', icon: 'image', color: 'pink', mode: 'windows',
        desc: 'Aperçus des photos et vidéos, se recrée tout seul', bytes: s.bytes,
      }));
    }
  }

  // 9. Rapports d'erreur
  {
    let bytes = 0;
    for (const d of [path.join(P.programData, 'Microsoft', 'Windows', 'WER'), path.join(P.local, 'CrashDumps'), path.join(P.local, 'Microsoft', 'Windows', 'WER')]) {
      bytes += (await sizeOf(d, { deadline: Date.now() + 10000 })).bytes;
    }
    if (bytes) {
      list.push(item(D, 'errors', {
        title: 'Rapports d’erreur et journaux', icon: 'alert', color: 'amber', mode: 'windows', safe: false, defaultOn: false,
        tag: 'À vérifier', desc: 'Utiles seulement pour dépanner un plantage récent', bytes,
      }));
    }
  }

  // 10. Vieux fichiers de Téléchargements (plus de 6 mois) : c'est toi qui décides
  {
    const dl = ctx.folders && ctx.folders.downloads;
    if (dl && (await exists(dl))) {
      const s = await sizeOf(dl, { olderThanMs: 180 * DAY, keepList: true, deadline: Date.now() + 20000 });
      if (s.count) {
        list.push(item(D, 'downloads', {
          title: 'Vieux fichiers de Téléchargements', icon: 'folder', color: 'amber', safe: false, defaultOn: false, tag: 'À vérifier',
          desc: s.count + ' fichier' + (s.count > 1 ? 's' : '') + ' de plus de 6 mois',
          bytes: s.bytes, count: s.count, targets: s.files.map((f) => ({ path: f.path, size: f.size })), roots: [dl],
          preview: s.files.sort((a, b) => b.size - a.size).slice(0, 40).map((f) => ({ path: f.path, size: f.size })),
        }));
      }
    }
  }
  return list;
}

// ---------- Tous les disques ----------
async function scanCommon(drive, ctx) {
  const list = [];
  // Corbeille de Windows de ce disque
  if (ctx.sid) {
    const bin = drive + ':\\$Recycle.Bin\\' + ctx.sid;
    const s = await sizeOf(bin, { deadline: Date.now() + 15000, filter: (p) => !/desktop\.ini$/i.test(p) });
    if (s.bytes) {
      list.push(item(drive, 'bin', {
        title: 'Corbeille', icon: 'bin', color: 'pink', mode: 'corbeille', bytes: s.bytes, count: s.count,
        desc: s.count + ' fichier' + (s.count > 1 ? 's' : '') + ' déjà supprimé' + (s.count > 1 ? 's' : '') + ' (la corbeille est vidée pour de bon)',
      }));
    }
  }
  // Steam : téléchargements inachevés et caches
  const st = await steam.junkOnDrive(drive, ctx.running);
  if (st.bytes) {
    list.push(item(drive, 'steam', {
      title: 'Téléchargements Steam inachevés et caches', icon: 'dl', color: 'blue',
      desc: 'Mises à jour interrompues et caches de shaders des jeux, recréés au besoin',
      bytes: st.bytes, count: st.targets.length, targets: st.targets, roots: st.roots,
      blocked: st.running ? 'Ferme Steam pour le nettoyer' : '',
    }));
  }
  return list;
}

async function scanDrive(drive, ctx) {
  const out = [];
  if (drive === P.systemDrive) out.push(...(await scanSystem(ctx)));
  out.push(...(await scanCommon(drive, ctx)));
  return out;
}

// ---------- Nettoyage ----------
function validTargets(cat) {
  // Garde-fou : chaque chemin doit être dans un des dossiers prévus pour cette catégorie.
  return cat.targets.filter((t) => cat.roots.some((r) => isInside(t.path, r)));
}

async function runWindowsTools(keys, drive) {
  const flags = [];
  for (const k of keys) if (WINDOWS_FLAGS[k]) flags.push(...WINDOWS_FLAGS[k]);
  const doRestore = keys.includes('restore');
  const doUpdates = keys.includes('updates');
  const flagList = flags.map((f) => ps.q(f)).join(',');
  const script =
    "$base='HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VolumeCaches';" +
    "$before=(Get-Volume -DriveLetter '" + drive + "').SizeRemaining;" +
    '$flags=@(' + flagList + ');' +
    'Get-ChildItem $base | ForEach-Object { Remove-ItemProperty -Path $_.PSPath -Name StateFlags0777 -ErrorAction SilentlyContinue };' +
    '$n=0; foreach($f in $flags){ if(Test-Path (Join-Path $base $f)){ Set-ItemProperty -Path (Join-Path $base $f) -Name StateFlags0777 -Value 2 -Type DWord; $n++ } };' +
    "if($n -gt 0){ Start-Process cleanmgr.exe -ArgumentList '/sagerun:777' -Wait -WindowStyle Hidden };" +
    // Fichiers de mises à jour déjà installées : méthode habituelle de Microsoft (service arrêté, dossier Download vidé, service relancé)
    (doUpdates
      ? "Stop-Service wuauserv,bits -Force -ErrorAction SilentlyContinue;" +
        "Get-ChildItem -LiteralPath (Join-Path $env:windir 'SoftwareDistribution\\Download') -Force | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue;" +
        'Start-Service bits,wuauserv -ErrorAction SilentlyContinue;'
      : '') +
    'Get-ChildItem $base | ForEach-Object { Remove-ItemProperty -Path $_.PSPath -Name StateFlags0777 -ErrorAction SilentlyContinue };' +
    (doRestore
      ? "$v=(Get-CimInstance Win32_Volume -Filter \"DriveLetter='" + drive + ":'\").DeviceID;" +
        '$sc=@(Get-CimInstance Win32_ShadowCopy | Where-Object { $_.VolumeName -eq $v } | Sort-Object InstallDate);' +
        'if($sc.Count -gt 1){ $sc | Select-Object -First ($sc.Count-1) | Remove-CimInstance; $out.restoreDeleted=$sc.Count-1 };'
      : '') +
    "$after=(Get-Volume -DriveLetter '" + drive + "').SizeRemaining; $out.freed=[double]($after-$before);";
  return ps.elevated(script);
}

module.exports = { scanDrive, validTargets, runWindowsTools, WINDOWS_FLAGS };
