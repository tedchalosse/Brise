'use strict';
// Gros fichiers et doublons, dans tes dossiers personnels et sur tes autres disques.
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const P = require('./paths');
const { walk } = require('./fsutil');

const SKIP_DIRS = new Set(['windows', 'program files', 'program files (x86)', 'programdata', '$recycle.bin', 'system volume information',
  'steamlibrary', 'steamapps', 'xboxgames', 'windowsapps', 'wpsystem', 'brise-securite', 'breathe-securite', 'community', 'community_desactive', 'official',
  'onestore', 'node_modules', '.git', 'appdata', 'recovery', '$windows.~bt', '$windows.~ws', 'windows.old', 'msocache', 'config.msi']);
const SYSTEM_FILES = /^(pagefile|hiberfil|swapfile)\.sys$/i;
const BIG = 500 * 1024 * 1024;
const MIN_DUP = 1024 * 1024;

let lastAllowed = new Set();

function skipDir(full, name) {
  const n = name.toLowerCase();
  return SKIP_DIRS.has(n) || n.startsWith('$');
}

function hashFile(file, limit, stop = () => false) {
  return new Promise((resolve) => {
    const h = crypto.createHash('sha256');
    const opts = limit ? { start: 0, end: limit - 1 } : {};
    const s = fs.createReadStream(file, opts);
    s.on('data', (d) => { if (stop()) { s.destroy(); resolve(null); } else h.update(d); });
    s.on('error', () => resolve(null));
    s.on('end', () => resolve(h.digest('hex')));
  });
}

async function scan({ drives = [], folders = {}, onProgress, isCancelled }) {
  const roots = [];
  for (const d of drives) {
    if (d === P.systemDrive) {
      for (const k of ['desktop', 'documents', 'downloads', 'pictures', 'videos', 'music']) if (folders[k]) roots.push(folders[k]);
    } else {
      roots.push(d + ':\\');
    }
  }
  const uniqueRoots = [...new Set(roots.map((r) => path.resolve(r)))];
  const big = [];
  const bySize = new Map();
  let scanned = 0;
  let partial = false;
  const deadline = Date.now() + 8 * 60 * 1000;
  for (const root of uniqueRoots) {
    const res = await walk(root, (p, st) => {
      scanned++;
      if (SYSTEM_FILES.test(path.basename(p))) return;
      if (st.size >= BIG) big.push({ path: p, size: st.size, mtime: st.mtimeMs });
      if (st.size >= MIN_DUP) {
        if (!bySize.has(st.size)) bySize.set(st.size, []);
        bySize.get(st.size).push({ path: p, mtime: st.mtimeMs });
      }
    }, {
      skipDir, deadline, maxFiles: 1500000, isCancelled,
      onProgress: (dir) => { if (onProgress) onProgress({ phase: 'Lecture', dir, scanned }); },
    });
    if (res.partial) partial = true;
  }
  // doublons : même taille, puis même début de fichier, puis même contenu complet
  const duplicates = [];
  let hashedBytes = 0;
  const groups = [...bySize.entries()].filter(([, l]) => l.length > 1).sort((a, b) => b[0] * b[1].length - a[0] * a[1].length);
  const stop = () => (isCancelled && isCancelled()) || Date.now() > deadline;
  outer: for (const [size, list] of groups) {
    if ((isCancelled && isCancelled()) || Date.now() > deadline || hashedBytes > 60 * 1024 ** 3) { partial = true; break; }
    const head = new Map();
    for (const f of list) {
      if (stop()) { partial = true; break outer; }
      const h = await hashFile(f.path, 65536, stop);
      if (!h) continue;
      if (!head.has(h)) head.set(h, []);
      head.get(h).push(f);
    }
    for (const same of head.values()) {
      if (same.length < 2) continue;
      const full = new Map();
      for (const f of same) {
        if (stop() || hashedBytes + size > 60 * 1024 ** 3) { partial = true; break outer; }
        const h = await hashFile(f.path, 0, stop);
        hashedBytes += size;
        if (!h) continue;
        if (!full.has(h)) full.set(h, []);
        full.get(h).push(f);
      }
      for (const g of full.values()) if (g.length > 1) duplicates.push({ size, files: g.sort((a, b) => b.mtime - a.mtime) });
    }
    if (onProgress) onProgress({ phase: 'Comparaison', scanned, groups: duplicates.length });
  }
  big.sort((a, b) => b.size - a.size);
  const bigTop = big.slice(0, 40);
  lastAllowed = new Set([...bigTop.map((f) => f.path), ...duplicates.slice(0, 300).flatMap((g) => g.files.map((f) => f.path))]);
  return { roots: uniqueRoots, scanned, partial, bigFiles: bigTop, duplicates: duplicates.slice(0, 300) };
}

// Seuls les fichiers trouvés par la dernière analyse peuvent être mis en sécurité.
function allowed(p) { return lastAllowed.has(p); }

module.exports = { scan, allowed };
