'use strict';
// Extensions des navigateurs Chrome, Edge et Brave. Breathe ne les supprime pas lui-même :
// il ouvre la bonne page du navigateur, qui est le seul endroit fiable pour les retirer.
const fsp = require('fs/promises');
const path = require('path');
const { spawn } = require('child_process');
const P = require('./paths');

const BROWSERS = [
  { name: 'Chrome', exe: 'chrome', page: 'chrome://extensions/?id=', base: () => path.join(P.local, 'Google', 'Chrome', 'User Data') },
  { name: 'Edge', exe: 'msedge', page: 'edge://extensions/?id=', base: () => path.join(P.local, 'Microsoft', 'Edge', 'User Data') },
  { name: 'Brave', exe: 'brave', page: 'brave://extensions/?id=', base: () => path.join(P.local, 'BraveSoftware', 'Brave-Browser', 'User Data') },
];
const BUILTIN = new Set(['nmmhkkegccagdldgiimedpiccmgmieda', 'ghbmnnjooekpmoecnnnilnnbdlolhkhi', 'mhjfbmdgcfjbbpaeojofohoefgiehjai', 'ahfgeienlihckogmohjhadlkjgocpleb', 'jmjflgjpcpepeafmmgdpfkogkghcpiha', 'neajdppkdcdipfabeoofebfddakdcjhd']);
const ALL_SITES = /^(<all_urls>|\*:\/\/\*\/\*|https?:\/\/\*\/\*|\*:\/\/\*\/|file:\/\/\/\*)$/;

async function readJson(file) {
  try { return JSON.parse((await fsp.readFile(file, 'utf8')).replace(/^﻿/, '')); } catch (e) { return null; }
}

async function localizedName(dir, manifest) {
  const raw = String(manifest.name || '');
  const m = /^__MSG_(.+)__$/.exec(raw);
  if (!m) return raw;
  const key = m[1].toLowerCase();
  for (const loc of ['fr', manifest.default_locale || 'en', 'en', 'en_US']) {
    const msgs = await readJson(path.join(dir, '_locales', loc, 'messages.json'));
    if (!msgs) continue;
    for (const k of Object.keys(msgs)) if (k.toLowerCase() === key && msgs[k].message) return msgs[k].message;
  }
  return raw;
}

async function list() {
  const out = [];
  for (const b of BROWSERS) {
    const base = b.base();
    let profiles = [];
    try { profiles = (await fsp.readdir(base, { withFileTypes: true })).filter((e) => e.isDirectory() && (e.name === 'Default' || /^Profile \d+$/.test(e.name))); } catch (e) { continue; }
    for (const prof of profiles) {
      const extRoot = path.join(base, prof.name, 'Extensions');
      let ids = [];
      try { ids = await fsp.readdir(extRoot, { withFileTypes: true }); } catch (e) { continue; }
      for (const id of ids) {
        if (!id.isDirectory() || id.name === 'Temp' || BUILTIN.has(id.name)) continue;
        let versions = [];
        try { versions = (await fsp.readdir(path.join(extRoot, id.name), { withFileTypes: true })).filter((v) => v.isDirectory()).map((v) => v.name).sort(); } catch (e) { continue; }
        if (!versions.length) continue;
        const dir = path.join(extRoot, id.name, versions[versions.length - 1]);
        const manifest = await readJson(path.join(dir, 'manifest.json'));
        if (!manifest || manifest.theme) continue;
        const perms = [...(manifest.permissions || []), ...(manifest.host_permissions || []), ...((manifest.content_scripts || []).flatMap((c) => c.matches || []))].map(String);
        const allSites = perms.some((p) => ALL_SITES.test(p));
        const sensitive = perms.filter((p) => ['history', 'webRequest', 'cookies', 'tabs', 'clipboardRead', 'downloads', 'management', 'proxy', 'nativeMessaging'].includes(p));
        const name = await localizedName(dir, manifest);
        let risk = 'ok';
        let note = 'Accès limité';
        if (allSites && sensitive.length) { risk = 'high'; note = 'Peut lire toutes les pages que tu visites et ' + (sensitive.includes('history') ? 'ton historique' : 'tes onglets'); } else if (allSites) { risk = 'medium'; note = 'Peut lire et modifier toutes les pages que tu visites'; }
        out.push({ id: id.name, browser: b.name, profile: prof.name, name: name || id.name, version: manifest.version || '', risk, note });
      }
    }
  }
  const order = { high: 0, medium: 1, ok: 2 };
  out.sort((a, b) => order[a.risk] - order[b.risk] || a.name.localeCompare(b.name, 'fr'));
  return out;
}

// Ouvre la page de l'extension dans son navigateur, pour la retirer en un clic.
function openPage(browserName, id) {
  const b = BROWSERS.find((x) => x.name === browserName);
  if (!b || !/^[a-p]{32}$/.test(id) || process.platform !== 'win32') return { ok: false };
  try {
    spawn('cmd.exe', ['/d', '/c', 'start', '""', b.exe, b.page + id], { windowsHide: true, detached: true });
    return { ok: true };
  } catch (e) { return { ok: false }; }
}

module.exports = { list, openPage };
