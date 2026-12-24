'use strict';
/* Interface de Breathe */
const api = window.brise;

// ---------- État ----------
const S = {
  page: 'home',
  version: '',
  info: null,               // disques, dossiers
  scans: {},                // lettre -> { status: 'idle'|'scanning'|'done', cats: [] }
  lastScanAt: null,
  sel: new Set(),           // catégories cochées
  drive: 'all',
  cleaning: null,           // texte de progression
  result: null,             // dernier nettoyage
  history: [],
  settings: { auto: false },
  safety: [],
  startup: null,
  msfs: null, msfsLoading: false, msfsFilter: 'issues', msfsBusy: '',
  files: null, filesScanning: false, filesProgress: '', filesDrives: null, fileSel: new Map(),
  programs: null, ext: null, progFilter: 'big', progBusy: '', progPending: '', progSettingsAllowed: false, orphanRequest:null, orphanStage:'', orphanRestore:null,
  update: null,
};

// ---------- Outils ----------
const $ = (s) => document.querySelector(s);
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmt(bytes) {
  if (bytes == null) return '?';
  const go = bytes / 1024 ** 3;
  if (go >= 1000) return (go / 1024).toFixed(1).replace('.', ',') + ' To';
  if (go >= 100) return Math.round(go) + ' Go';
  if (go >= 1) return go.toFixed(1).replace('.', ',') + ' Go';
  const mo = bytes / 1024 ** 2;
  if (mo >= 1) return Math.round(mo) + ' Mo';
  return bytes > 0 ? '< 1 Mo' : '0 Mo';
}
function plural(n, one, many) { return n + ' ' + (n > 1 ? many : one); }
function dateFr(ms) { return new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); }
function timeFr(ms) { return new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); }

const ICONS = {
  home: 'M3 11l9-8 9 8v10H3z',
  plane: 'M2 16l20-6-3-2-6 2-5-6H6l3 7-5 2-2-2z',
  power: 'M12 2v10M5.6 6.6a8 8 0 1 0 12.8 0',
  apps: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  temp: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3 2',
  bin: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  web: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM3 12h18M12 3c3 3 3 15 0 18c-3-3-3-15 0-18',
  maj: 'M20 11a8 8 0 0 0-14-5l-2 2M4 4v4h4M4 13a8 8 0 0 0 14 5l2-2M20 20v-4h-4',
  win: 'M3 5l8-1v8H3zM13 4l8-1v9h-8zM3 13h8v7l-8-1zM13 13h8v8l-8-1z',
  restore: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  chip: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15 9h.01',
  folder: 'M3 6h6l2 2h10v11H3zM12 11v5M9.5 13.5L12 16l2.5-2.5',
  alert: 'M12 3l10 18H2zM12 10v4M12 17v1',
  dl: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  disk: 'M3 6h18v12H3zM7 14h.01M11 14h6',
  usb: 'M9 3h6v6H9zM7 9h10v8a5 5 0 0 1-10 0z',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5h4',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  file: 'M14 3H6v18h12V7zM14 3v4h4',
  puzzle: 'M9 3h6v4a2 2 0 1 0 4 0h2v6h-4a2 2 0 1 0 0 4h4v4H3V7h6z',
  refresh: 'M20 11a8 8 0 0 0-14-5l-2 2M4 4v4h4M4 13a8 8 0 0 0 14 5l2-2M20 20v-4h-4',
  spark: 'M12 3l1.8 4.8L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.7zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  cal: 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4',
  check: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM8 12l3 3 5-6',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z',
};
const COLORS = {
  teal: ['#2FD3A7', '#DDF4EC', '#0B7A61'], blue: ['#3BA7F0', '#E1EEFB', '#1F6FB8'], violet: ['#8B7CF6', '#ECE9FE', '#5B46D6'],
  amber: ['#F5A524', '#FDF0D5', '#8A5A00'], pink: ['#EC6FA6', '#FCE6F0', '#A8326B'],
};
const SHORT = { temp: 'Temporaires', browsers: 'Navigateurs', msfs: 'Shaders', winold: 'Ancien Windows', updates: 'Mises à jour', restore: 'Restauration', drivers: 'Pilotes', thumbs: 'Miniatures', errors: 'Rapports d\u2019erreur', downloads: 'Téléchargements', bin: 'Corbeilles', steam: 'Steam' };
function svg(name, stroke = 'currentColor', size = 20, width = 2) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[name] || ''}"/></svg>`;
}

function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 4500);
}

function modal(html) {
  const m = $('#modal');
  m.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  m.hidden = false;
  const first = m.querySelector('button.btn-main, button.btn-dark, button');
  if (first) first.focus();
}
function closeModal() { S.progPending=''; S.progSettingsAllowed=false; S.orphanRequest=null; S.orphanStage=''; S.orphanRestore=null; $('#modal').hidden = true; $('#modal').innerHTML = ''; }

// ---------- Calculs ----------
function allCats() {
  return Object.values(S.scans).flatMap((s) => s.cats || []);
}
function scopeCats() {
  return S.drive === 'all' ? allCats() : ((S.scans[S.drive] || {}).cats || []);
}
function selectable(c) { return !c.blocked && (c.mode === 'windows' || (c.bytes || 0) > 0); }
function systemDrive() { return S.info ? (S.info.drives.find((d) => d.system) || null) : null; }
function junkTotal() { return allCats().reduce((a, c) => a + (c.bytes || 0), 0); }

// Détail de la note de santé : ce qui fait perdre des points, et comment les regagner.
function healthDetails() {
  const parts = [];
  const sys = systemDrive();
  if (sys) {
    const pct = sys.used / sys.size;
    const steps = [[0.9, 30], [0.85, 20], [0.75, 10], [0.6, 4]];
    const hit = steps.find(([t]) => pct > t);
    const lost = hit ? hit[1] : 0;
    let tip = 'Ton disque a de la marge, rien à faire.';
    if (hit) {
      const need = sys.used - sys.size * hit[0];
      const next = steps[steps.indexOf(hit) + 1];
      tip = 'Libère environ ' + fmt(need) + ' pour passer sous ' + Math.round(hit[0] * 100) + ' % et gagner ' + (lost - (next ? next[1] : 0)) + ' points.';
    }
    const actions = [];
    if (hit) {
      if (S.safety.length) actions.push({ go: 'safety', label: 'Vider la corbeille de sécurité (' + fmt(S.safety.reduce((a, b) => a + b.bytes, 0)) + ')' });
      actions.push({ go: 'programs', label: 'Désinstaller des programmes' });
      actions.push({ go: 'files', label: 'Voir les gros fichiers' });
    }
    parts.push({ title: 'Remplissage du disque ' + sys.letter + ':', detail: Math.round(pct * 100) + ' % rempli (' + fmt(sys.used) + ' sur ' + fmt(sys.size) + ')', lost, tip, actions,
      note: hit ? 'Un nettoyage ne règle pas ça : ce sont tes programmes, tes jeux et tes fichiers.' : '' });
  }
  // tes vieux fichiers personnels (« À vérifier », non cochés d'office) ne font pas baisser la note
  const junk = allCats().filter((c) => c.defaultOn).reduce((x, c) => x + (c.bytes || 0), 0);
  const gb = junk / 1024 ** 3;
  const jl = gb > 30 ? 20 : gb > 15 ? 14 : gb > 5 ? 8 : gb > 1 ? 3 : 0;
  parts.push({ title: 'Fichiers inutiles', detail: fmt(junk) + ' à nettoyer', lost: jl, tip: jl ? 'Un clic sur « Nettoyer maintenant » règle ça.' : 'Parfait, ton PC est propre.', actions: jl ? [{ go: 'home', label: 'Nettoyer' }] : [] });
  if (S.startup) {
    const on = S.startup.items.filter((i) => i.enabled).length;
    const heavy = S.startup.items.filter((i) => i.enabled && i.impact === 'Élevé').length;
    const sl = on > 10 ? 10 : on > 6 ? 5 : 0;
    const target = sl === 10 ? 10 : 6;
    parts.push({ title: 'Programmes au démarrage', detail: plural(on, 'programme actif', 'programmes actifs') + (heavy ? ', dont ' + heavy + ' à impact élevé' : ''), lost: sl,
      tip: sl ? 'Désactives-en ' + (on - target) + ' pour gagner 5 points (6 ou moins : aucun point perdu).' : 'Démarrage léger, rien à faire.', actions: sl ? [{ go: 'files', label: 'Gérer le démarrage' }] : [] });
  }
  if (S.ext) {
    const high = S.ext.filter((x) => x.risk === 'high').length;
    const el = Math.min(12, high * 4);
    parts.push({ title: 'Extensions de navigateur', detail: high ? plural(high, 'extension à surveiller', 'extensions à surveiller') : 'Rien d\u2019inquiétant', lost: el,
      tip: el ? 'Chaque extension « À surveiller » retirée rend 4 points.' : 'Rien à faire.', actions: el ? [{ go: 'programs', label: 'Voir les extensions' }] : [] });
  }
  const score = Math.max(30, Math.min(100, 100 - parts.reduce((a, p) => a + p.lost, 0)));
  return { score, parts };
}

function healthScore() { return healthDetails().score; }

function showHealth() {
  const { score, parts } = healthDetails();
  const rows = parts.map((p) => `<div style="display:flex;flex-direction:column;gap:6px;padding:12px 0;border-top:1px solid var(--line)">
    <div style="display:flex;justify-content:space-between;gap:12px;align-items:baseline"><strong>${esc(p.title)}</strong><span class="tag ${p.lost ? (p.lost >= 10 ? 't-bad' : 't-warn') : 't-ok'}">${p.lost ? '−' + p.lost + ' points' : 'OK'}</span></div>
    <div class="sub">${esc(p.detail)}</div>
    <div style="font-size:14px">${esc(p.tip)}</div>${p.note ? `<div class="sub">${esc(p.note)}</div>` : ''}
    ${p.actions.length ? `<div class="actions" style="justify-content:flex-start">${p.actions.map((a) => `<button type="button" class="btn btn-sm btn-line" data-health-go="${a.go}">${esc(a.label)}</button>`).join('')}</div>` : ''}</div>`).join('');
  modal(`<h2>Pourquoi ${score} sur 100 ?</h2><p class="sub" style="margin:0">On part de 100 et on enlève des points pour ce qui encombre ou ralentit ton PC.</p>${rows}<div class="actions"><button type="button" class="btn btn-dark" data-act="modal-close">Fermer</button></div>`);
}

// ---------- Chargement ----------
async function scanDrive(letter) {
  S.scans[letter] = { status: 'scanning', cats: (S.scans[letter] || {}).cats || [] };
  render();
  try {
    const cats = await api.scanDrive(letter);
    for (const c of cats) if (c.defaultOn && selectable(c)) S.sel.add(c.id); else S.sel.delete(c.id);
    S.scans[letter] = { status: 'done', cats };
  } catch (e) {
    S.scans[letter] = { status: 'done', cats: [] };
  }
  S.lastScanAt = Date.now();
  render();
}

async function scanAll() {
  S.info = await api.systemInfo(true);
  for (const d of S.info.drives) {
    if (d.external && !(S.scans[d.letter] && S.scans[d.letter].status === 'done')) { if (!S.scans[d.letter]) S.scans[d.letter] = { status: 'idle', cats: [] }; continue; }
    await scanDrive(d.letter);
  }
}

async function refreshSide() {
  S.history = await api.history();
  S.safety = await api.safetyList();
  render();
}

async function init() {
  const info = await api.appInfo();
  S.version = info.version;
  if (!info.windows) toast('Breathe fonctionne sous Windows : ici, rien ne sera trouvé.');
  S.settings = await api.settings();
  api.onCleanProgress((p) => { S.cleaning = p.text; render(); });
  api.onFilesProgress((p) => { S.filesProgress = p.phase === 'Comparaison' ? 'Comparaison des fichiers… ' + plural(p.groups, 'doublon trouvé', 'doublons trouvés') : 'Lecture… ' + plural(p.scanned, 'fichier', 'fichiers') + ' · ' + (p.dir || ''); render(); });
  api.onUpdateReady((u) => { S.update = u; render(); });
  await refreshSide();
  await scanAll();
  // en arrière-plan, pour la note de santé et les tuiles
  api.startupList().then((r) => { S.startup = r; render(); }).catch(() => {});
  api.extList().then((r) => { S.ext = r; render(); }).catch(() => {});
  api.programsList().then((r) => { S.programs = r; render(); }).catch(() => {});
  loadMsfs();
}

async function loadMsfs() {
  S.msfsLoading = true; render();
  try { S.msfs = await api.msfsDetails(); } catch (e) { S.msfs = { found: false, mods: [] }; }
  S.msfsLoading = false; render();
}

// ---------- Rendu : barre latérale ----------
const NAV = [
  { id: 'home', label: 'Accueil et nettoyage', icon: 'home' },
  { id: 'msfs', label: 'Module MSFS 2024', icon: 'plane' },
  { id: 'files', label: 'Démarrage et fichiers', icon: 'power' },
  { id: 'programs', label: 'Programmes', icon: 'apps' },
  { id: 'safety', label: 'Corbeille de sécurité', icon: 'shield' },
];

function renderSide() {
  $('#version').textContent = S.version ? 'Version ' + S.version : 'Nettoyeur de PC';
  $('#nav').innerHTML = NAV.map((n) => `<button type="button" data-go="${n.id}" ${S.page === n.id ? 'aria-current="page"' : ''}>${svg(n.icon)}${esc(n.label)}</button>`).join('');
  const score = healthScore();
  $('#healthMini').innerHTML = `<div class="row"><strong>Santé du PC</strong><span class="val">${score}</span></div><div class="bar"><span style="width:${score}%"></span></div><div class="sub">${score >= 85 ? 'Très bien, rien d\u2019urgent.' : score >= 65 ? 'Quelques choses à améliorer.' : 'Plusieurs choses à améliorer.'}</div><button type="button" class="tip-link" style="align-self:flex-start" data-act="health">Pourquoi ${score} ?</button>`;
  const total = S.safety.reduce((a, b) => a + b.bytes, 0);
  $('#safetyMini').innerHTML = `<strong>Corbeille de sécurité</strong>${S.safety.length ? fmt(total) + ' mis de côté, annulable 7 jours' : 'Tout ce que tu nettoies peut être annulé pendant 7 jours.'}`;
}

function updateBanner() {
  if (!S.update) return '';
  return `<div class="banner banner-ok"><span><strong>Une nouvelle version de Breathe est prête</strong> (${esc(S.update.version)}).</span><button type="button" class="btn btn-dark btn-sm" data-act="install-update">Redémarrer pour l\u2019installer</button></div>`;
}

// ---------- Page Accueil ----------
function renderHome() {
  const hour = new Date().getHours();
  const hello = hour < 18 && hour >= 5 ? 'Bonjour' : 'Bonsoir';
  const scanning = Object.values(S.scans).some((s) => s.status === 'scanning');
  const cats = scopeCats();
  const selCats = cats.filter((c) => S.sel.has(c.id) && selectable(c));
  const total = selCats.reduce((a, c) => a + (c.bytes || 0), 0);
  const unknown = selCats.filter((c) => c.bytes == null).length;
  const score = healthScore();
  const drives = S.info ? S.info.drives : [];
  const scoped = drives.filter((d) => S.drive === 'all' ? (S.scans[d.letter] && S.scans[d.letter].status !== 'idle') : d.letter === S.drive);
  const used = scoped.reduce((a, d) => a + d.used, 0);
  const size = scoped.reduce((a, d) => a + d.size, 0);
  const scopeLabel = S.drive === 'all' ? 'tous les disques' : 'disque ' + S.drive + ':';
  const allJunk = junkTotal();
  const title = scanning && !S.lastScanAt ? 'Analyse de ton PC…' : allJunk > 2 * 1024 ** 3 ? 'Ton PC peut respirer un peu mieux' : 'Ton PC est déjà bien propre';

  // répartition
  const groups = {};
  for (const c of selCats) {
    if (!c.bytes) continue;
    const k = c.key === 'bin' ? 'bin' : c.key;
    if (!groups[k]) groups[k] = { name: SHORT[c.key] || c.title, bytes: 0, color: COLORS[c.color] ? COLORS[c.color][0] : '#8FA5B0' };
    groups[k].bytes += c.bytes;
  }
  const segs = Object.values(groups).sort((a, b) => b.bytes - a.bytes);
  const ringOffset = (439.8 * (1 - score / 100)).toFixed(1);

  let h = `<div class="page">${updateBanner()}
  <div class="head"><div><div class="eyebrow">${hello}${S.lastScanAt ? ' · dernière analyse à ' + timeFr(S.lastScanAt) : ''}</div><h1>${esc(title)}</h1></div>
  <div class="actions"><span class="pill verre">${svg('cal', '#0B7A61', 16)}${S.settings.auto ? 'Auto : chaque dimanche 20:00' : 'Nettoyage automatique désactivé'}</span>
  <button type="button" class="btn verre" data-act="rescan" ${scanning ? 'disabled' : ''}>${svg('refresh', 'currentColor', 16, 2.2)}Relancer l\u2019analyse</button></div></div>`;

  if (scanning) {
    const cur = Object.entries(S.scans).find(([, s]) => s.status === 'scanning');
    h += `<div class="verre card card-pad" role="status" style="display:flex;flex-direction:column;gap:10px"><div style="display:flex;justify-content:space-between;gap:12px"><span class="pulse" style="font-weight:600">Analyse en cours…</span><span class="sub">disque ${esc(cur ? cur[0] : '')}:</span></div><div class="progress indet"><span></span></div></div>`;
  }
  if (S.cleaning) {
    h += `<div class="verre card card-pad" role="status" style="display:flex;flex-direction:column;gap:10px"><span class="pulse" style="font-weight:600">${esc(S.cleaning)}</span><div class="progress indet"><span></span></div></div>`;
  }

  h += `<section class="hero verre" aria-label="Résumé">
  <div style="display:flex;flex-direction:column;align-items:center;gap:8px;flex:none">
  <svg role="img" aria-label="Santé du PC : ${score} sur 100" width="168" height="168" viewBox="0 0 168 168" style="flex:none">
  <defs><linearGradient id="anneau" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2FD3A7"/><stop offset="1" stop-color="#3BA7F0"/></linearGradient></defs>
  <circle cx="84" cy="84" r="70" fill="none" stroke="rgba(19,32,42,0.08)" stroke-width="16"/>
  <circle cx="84" cy="84" r="70" fill="none" stroke="url(#anneau)" stroke-width="16" stroke-linecap="round" stroke-dasharray="439.8" stroke-dashoffset="${ringOffset}" transform="rotate(-90 84 84)"/>
  <text x="84" y="86" text-anchor="middle" fill="#13202A" font-family="Segoe UI, sans-serif" font-size="40" font-weight="700">${score}</text>
  <text x="84" y="110" text-anchor="middle" fill="#56687A" font-family="Segoe UI, sans-serif" font-size="13" font-weight="600">santé sur 100</text></svg>
  <button type="button" class="btn btn-sm btn-line" data-act="health">Pourquoi ${score} ?</button></div>
  <div class="hero-mid"><div style="font-size:14px;color:var(--ink-2);font-weight:600">Espace à libérer · ${esc(scopeLabel)}</div>
  <div style="display:flex;align-items:baseline;gap:14px;flex-wrap:wrap"><span class="big-num">${fmt(total)}</span><span style="font-size:14px;color:var(--ink-2)">${size ? fmt(used) + ' utilisés sur ' + fmt(size) : ''}${unknown ? ' · + ce que Windows calculera' : ''}</span></div>
  <div class="split" role="img" aria-label="Répartition de l\u2019espace à libérer">${segs.map((g) => `<span style="width:${total ? (g.bytes / total * 100).toFixed(2) : 0}%;background:${g.color}"></span>`).join('')}</div>
  <div class="legend">${segs.slice(0, 7).map((g) => `<span><span class="dot" style="background:${g.color}"></span>${esc(g.name)} <strong style="color:var(--ink)">${fmt(g.bytes)}</strong></span>`).join('')}</div></div>
  <div class="hero-cta"><button type="button" class="btn btn-main btn-big" data-act="clean" ${!selCats.length || S.cleaning || scanning ? 'disabled' : ''}>${svg('spark', 'currentColor', 20, 2.2)}Nettoyer maintenant</button>
  <div class="sub">Tes fichiers vont d\u2019abord dans la corbeille de sécurité : tu peux annuler pendant 7 jours.</div></div></section>`;

  if (S.result) h += resultBanner(S.result);

  // tuiles
  const startOn = S.startup ? S.startup.items.filter((i) => i.enabled).length : null;
  const progBytes = S.programs ? S.programs.filter((p) => !p.protected).reduce((a, p) => a + (p.size || 0), 0) : null;
  const safetyBytes = S.safety.reduce((a, b) => a + b.bytes, 0);
  const tiles = [
    { label: 'Fichiers inutiles', value: fmt(allJunk), sub: 'sur les disques analysés', icon: 'bin', c: 'teal', go: 'home' },
    { label: 'Démarrage du PC', value: startOn == null ? '…' : plural(startOn, 'programme', 'programmes'), sub: S.startup && S.startup.bootSeconds ? 'démarrage en ' + S.startup.bootSeconds + ' s' : 'lancés avec Windows', icon: 'power', c: 'blue', go: 'files' },
    { label: 'Caches MSFS', value: S.msfs && S.msfs.found ? fmt(S.msfs.rolling.bytes + S.msfs.shaders.bytes) : (S.msfs ? '—' : '…'), sub: S.msfs && S.msfs.found ? plural(S.msfs.mods.filter((m) => m.broken || m.duplicate).length, 'mod à regarder', 'mods à regarder') : 'simulateur', icon: 'plane', c: 'violet', go: 'msfs' },
    { label: 'Programmes', value: S.programs ? plural(S.programs.length, 'installé', 'installés') : '…', sub: progBytes != null ? fmt(progBytes) + ' au total' : '', icon: 'apps', c: 'pink', go: 'programs' },
    { label: 'Corbeille de sécurité', value: fmt(safetyBytes), sub: S.safety.length ? 'annulable 7 jours' : 'vide', icon: 'shield', c: 'amber', go: 'safety' },
  ];
  h += `<div class="tiles">${tiles.map((t) => `<button type="button" class="tile verre" data-go="${t.go}"><span class="tile-ico" style="background:${COLORS[t.c][1]}">${svg(t.icon, COLORS[t.c][2], 22)}</span><span><span class="tile-lab" style="display:block">${esc(t.label)}</span><span class="tile-val" style="display:block">${esc(t.value)}</span><span class="tile-sub" style="display:block">${esc(t.sub)}</span></span></button>`).join('')}</div>`;

  // colonnes
  h += `<div class="cols"><div class="col-main">`;
  h += `<div class="tabs" role="group" aria-label="Choix du disque"><button type="button" class="tab" data-drive="all" aria-pressed="${S.drive === 'all'}">Tous les disques</button>${drives.map((d) => `<button type="button" class="tab" data-drive="${d.letter}" aria-pressed="${S.drive === d.letter}">${esc(d.letter)}: ${esc(d.label || d.kind)}</button>`).join('')}</div>`;
  h += `<div class="drives">${drives.map((d) => {
    const sc = S.scans[d.letter] || { status: 'idle', cats: [] };
    const p = d.used / d.size;
    const rec = sc.cats.reduce((a, c) => a + (c.bytes || 0), 0);
    const recLabel = sc.status === 'scanning' ? 'Analyse…' : sc.status === 'idle' ? 'Pas encore analysé' : fmt(rec) + ' récupérables';
    return `<button type="button" class="drive verre" data-drive="${d.letter}" aria-pressed="${S.drive === d.letter}"><span class="drive-top">${svg(d.external ? 'usb' : 'disk', '#3F5260', 26, 1.8)}<span><span class="drive-name" style="display:block">${esc(d.letter)}: ${esc(d.label || d.kind)}</span><span class="sub">${fmt(d.used)} utilisés sur ${fmt(d.size)}</span></span></span><span class="meter" style="display:block"><span style="width:${Math.round(p * 100)}%;background:${p >= 0.85 ? 'linear-gradient(90deg,#F5A524,#EF7D3C)' : 'linear-gradient(90deg,#3BA7F0,#2FD3A7)'}"></span></span><span class="rec" style="${sc.status === 'done' ? '' : 'color:var(--ink-3)'}">${recLabel}</span></button>`;
  }).join('')}</div>`;

  const ext = drives.filter((d) => d.external && (S.scans[d.letter] || {}).status === 'idle' && (S.drive === 'all' || S.drive === d.letter));
  for (const d of ext) {
    h += `<div class="banner banner-info verre"><span style="flex:1 1 320px"><strong>Disque externe ${esc(d.letter)}: branché.</strong> <span style="color:var(--ink-2)">Un disque externe ou une clé USB n\u2019est jamais analysé tout seul, c\u2019est toi qui décides.</span></span><button type="button" class="btn btn-sm" style="background:#3BA7F0;color:#071A2A;border:none" data-act="scan-drive" data-letter="${d.letter}">Analyser ${esc(d.letter)}:</button></div>`;
  }

  h += `<section class="verre card" aria-label="Ce qui peut être nettoyé"><div class="card-head"><h2>Ce qui peut être nettoyé · ${esc(scopeLabel)}</h2><span class="sub">${plural(selCats.length, 'élément coché', 'éléments cochés')}</span></div><div class="rows">`;
  if (!cats.length) h += `<div class="empty">${scanning ? 'Analyse en cours…' : 'Rien à nettoyer ici.'}</div>`;
  const maxB = Math.max(1, ...cats.map((c) => c.bytes || 0));
  for (const c of cats) {
    const col = COLORS[c.color] || COLORS.teal;
    const can = selectable(c);
    const checked = S.sel.has(c.id) && can;
    const modeTag = c.mode === 'securite' ? '<span class="tag t-ok">Annulable 7 j</span>' : c.mode === 'windows' ? '<span class="tag t-blue">Outil Windows</span>' : '<span class="tag t-grey">Définitif</span>';
    const safeTag = c.safe ? '' : `<span class="tag t-warn">${esc(c.tag || 'À vérifier')}</span>`;
    h += `<div class="row ${can ? '' : 'off'}"><input type="checkbox" id="c-${esc(c.id)}" data-cat="${esc(c.id)}" ${checked ? 'checked' : ''} ${can ? '' : 'disabled'}>
    <span class="ico" style="background:${col[1]}">${svg(c.icon, col[2])}</span>
    <label class="row-body" for="c-${esc(c.id)}" style="cursor:pointer"><span class="row-title">${esc(c.title)} <span class="chip">${esc(c.drive)}:</span></span>
    <span class="row-desc">${esc(c.desc)}</span>${c.blocked ? `<span class="row-warn">${esc(c.blocked)}</span>` : ''}
    <span class="minibar"><span style="width:${c.bytes ? Math.max(2, Math.round(c.bytes / maxB * 100)) : 0}%;background:${col[0]}"></span></span></label>
    ${c.preview ? `<button type="button" class="btn btn-sm btn-line" data-act="preview" data-cat="${esc(c.id)}">Voir</button>` : ''}
    ${safeTag}${modeTag}${c.bytes == null ? '<span class="size" style="font:600 12px/1.2 var(--font);white-space:normal;color:var(--ink-3)">Calculé par Windows</span>' : '<span class="size">' + fmt(c.bytes) + '</span>'}</div>`;
  }
  h += `</div><div class="card-pad sub" style="padding-top:12px;padding-bottom:14px">Pas de « nettoyage du registre » : ça n\u2019accélère rien et ça peut casser des logiciels.</div></section></div>`;

  // colonne de droite
  h += `<aside class="col-side">${historyCard()}
  <section class="verre card card-pad" aria-label="Nettoyage automatique" style="display:flex;flex-direction:column;gap:10px"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2>Nettoyage automatique</h2>
  <button type="button" class="switch" role="switch" aria-checked="${!!S.settings.auto}" aria-label="Nettoyage automatique" data-act="auto"><span><span></span></span></button></div>
  <div style="font-size:14px;color:var(--ink-2)">Chaque dimanche à 20:00, seulement les éléments « Sûr » qui vont dans la corbeille de sécurité. Jamais pendant que MSFS tourne.</div></section>
  ${tipCard()}</aside></div></div>`;
  return h;
}

function resultBanner(r) {
  const parts = [];
  if (r.safetyBytes) parts.push(fmt(r.safetyBytes) + ' mis en sécurité');
  if (r.binBytes) parts.push(fmt(r.binBytes) + ' de corbeille vidée');
  if (r.windowsFreed) parts.push(fmt(r.windowsFreed) + ' libérés par Windows');
  const text = parts.length ? parts.join(' · ') : 'Rien n\u2019a pu être nettoyé';
  let extra = '';
  if (r.skipped) extra += ` <span class="sub">${plural(r.skipped, 'élément utilisé par un programme a été laissé', 'éléments utilisés par des programmes ont été laissés')}.</span>`;
  if (r.windowsRefused) extra += ' <span class="sub">Les éléments système n\u2019ont pas été nettoyés : l\u2019autorisation a été refusée.</span>';
  let h = `<div class="banner banner-ok" role="status" style="flex-direction:column;align-items:stretch"><div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px"><span style="display:flex;align-items:center;gap:10px;font-weight:600">${svg('check', '#0B7A61', 22, 2.4)}<span>${esc(text)}.${extra}</span></span>${r.safetyBatch ? `<span class="actions"><button type="button" class="btn btn-sm" style="border:1px solid #0B7A61;color:#0B7A61" data-act="undo" data-batch="${esc(r.safetyBatch)}">Annuler</button><button type="button" class="btn btn-sm btn-dark" data-act="purge" data-batch="${esc(r.safetyBatch)}">Libérer la place maintenant</button></span>` : ''}</div>`;
  if (r.safetyBytes) h += `<div class="sub">Ce qui est dans la corbeille de sécurité occupe encore ton disque pendant 7 jours (pour pouvoir annuler). « Libérer la place maintenant » l\u2019efface tout de suite.</div>`;
  if (r.problems && r.problems.length) h += `<div style="font-size:13px;color:var(--amber-ink)"><strong>Pas pu être nettoyé :</strong> ${r.problems.map((p) => esc(p.title) + ' (' + fmt(p.bytes) + ', ' + esc(p.reason) + ')').join(' · ')}. <button type="button" class="tip-link" data-act="journal">Voir le journal</button></div>`;
  return h + '</div>';
}

function historyCard() {
  const now = Date.now();
  const WEEK = 7 * 24 * 3600 * 1000;
  const weeks = [0, 0, 0, 0, 0, 0];
  for (const e of S.history) {
    const i = 5 - Math.floor((now - e.date) / WEEK);
    if (i >= 0 && i < 6) weeks[i] += e.bytes;
  }
  const sum = weeks.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...weeks);
  const labels = ['S-5', 'S-4', 'S-3', 'S-2', 'S-1', 'Cette sem.'];
  return `<section class="verre card card-pad" aria-label="Espace libéré" style="display:flex;flex-direction:column;gap:12px"><div style="display:flex;justify-content:space-between;align-items:baseline"><h2>Espace libéré</h2><span class="sub">6 dernières semaines</span></div>
  <div style="font:700 28px var(--display)">${fmt(sum)}</div>
  <div class="chart" role="img" aria-label="Espace libéré par semaine">${weeks.map((w, i) => `<div><div class="b ${i === 5 ? 'now' : ''}" style="height:${Math.round(w / max * 92)}px"></div><small>${labels[i]}</small></div>`).join('')}</div></section>`;
}

function tipCard() {
  const sys = systemDrive();
  let text = 'Ton PC est en forme. Un nettoyage par semaine suffit largement.';
  let go = '';
  if (sys && sys.used / sys.size > 0.8) {
    const biggest = allCats().filter((c) => c.drive === sys.letter && c.bytes).sort((a, b) => b.bytes - a.bytes)[0];
    text = `Ton disque ${sys.letter}: est rempli à ${Math.round(sys.used / sys.size * 100)} %. Windows ralentit souvent au-delà de 85 %.` + (biggest ? ` Le plus gros gain ici : ${biggest.title}, ${fmt(biggest.bytes)}.` : '');
  } else if (S.startup && S.startup.items.filter((i) => i.enabled).length > 6) {
    text = 'Beaucoup de programmes se lancent avec Windows. En désactiver quelques-uns rendra le démarrage plus rapide.';
    go = 'files';
  } else if (S.ext && S.ext.some((x) => x.risk === 'high')) {
    text = 'Certaines extensions de navigateur peuvent lire tout ce que tu fais sur internet. Jette un œil à la page Programmes.';
    go = 'programs';
  }
  return `<section class="tip" aria-label="Conseil"><div class="eyebrow" style="display:flex;align-items:center;gap:8px">${svg('bulb', '#9FE9D3', 16)}Conseil</div><div style="font-size:15px;line-height:1.5">${esc(text)}</div>${go ? `<button type="button" data-go="${go}">Voir</button>` : ''}</section>`;
}

// ---------- Page MSFS ----------
function renderMsfs() {
  let h = `<div class="page">${updateBanner()}<div class="head"><div><div class="eyebrow">Microsoft Flight Simulator 2024</div><h1>Module MSFS 2024</h1></div><div class="actions"><button type="button" class="btn verre" data-act="msfs-reload" ${S.msfsLoading ? 'disabled' : ''}>${svg('refresh', 'currentColor', 16)}Actualiser</button></div></div>`;
  const m = S.msfs;
  if (!m || S.msfsLoading) return h + `<div class="verre card card-pad"><span class="pulse">Recherche du simulateur…</span></div></div>`;
  if (!m.found) return h + `<div class="verre card card-pad">Microsoft Flight Simulator 2024 n\u2019a pas été trouvé sur ce PC (ni version Microsoft Store/Xbox, ni version Steam).</div></div>`;
  h += m.running
    ? `<div class="banner banner-warn" role="status"><span><strong>Le simulateur est ouvert.</strong> Ferme-le pour nettoyer ses caches ou déplacer des mods.</span></div>`
    : `<div class="banner banner-ok" role="status"><span style="display:flex;align-items:center;gap:10px">${svg('check', '#0B7A61', 20, 2.2)}<span><strong>Le simulateur est fermé.</strong> Tu peux nettoyer sans risque.</span></span></div>`;
  h += `<div class="sub">${m.installs.map((i) => esc(i.kind) + (i.packagesPath ? ' · paquets dans ' + esc(i.packagesPath) : '')).join('<br>')}</div>`;
  const card = (title, bytes, text, part, label) => `<section class="verre card card-pad" style="display:flex;flex-direction:column;gap:12px"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px"><h2>${title}</h2><span style="font:700 22px var(--display)">${fmt(bytes)}</span></div><p style="margin:0;color:var(--ink-2);font-size:14px">${text}</p><button type="button" class="btn btn-main" style="align-self:flex-start" data-act="msfs-clear" data-part="${part}" ${m.running || !bytes || S.msfsBusy ? 'disabled' : ''}>${S.msfsBusy === part ? 'En cours…' : label}</button></section>`;
  h += `<div class="grid2">${card('Caches de shaders', m.shaders.bytes, 'Shaders du simulateur et de la carte graphique. À vider après une mise à jour du simu ou des pilotes : ça règle souvent les saccades. Le premier vol suivant chargera un peu plus longtemps.', 'shaders', 'Vider les caches de shaders')}
  ${card('Rolling cache', m.rolling.bytes, 'Garde en mémoire le décor des zones survolées. À vider seulement si tu vois des textures bizarres ou des bâtiments qui clignotent. Attention : ça ne libère pas de place, le simulateur le recrée à la taille choisie dans ses options (Général › Données).', 'rolling', 'Vider le rolling cache')}</div>`;
  const issues = m.mods.filter((x) => !x.parked && (x.broken || x.duplicate));
  const parked = m.mods.filter((x) => x.parked);
  const active = m.mods.filter((x) => !x.parked);
  const list = S.msfsFilter === 'issues' ? issues : S.msfsFilter === 'parked' ? parked : active;
  h += `<section class="verre card" aria-label="Dossier Community"><div class="card-head"><h2>Dossier Community : ${plural(active.length, 'mod', 'mods')}, ${issues.length} à regarder</h2><span class="sub mono">${esc(m.communityPath)}</span></div>
  <div class="tabs" style="padding:14px 22px 4px">${[['issues', 'À regarder (' + issues.length + ')'], ['all', 'Tous (' + active.length + ')'], ['parked', 'Mis de côté (' + parked.length + ')']].map(([id, l]) => `<button type="button" class="tab" data-msfs-filter="${id}" aria-pressed="${S.msfsFilter === id}">${esc(l)}</button>`).join('')}</div>`;
  if (!list.length) h += `<div class="empty">${S.msfsFilter === 'issues' ? 'Aucun mod cassé ni en double. Bravo !' : 'Rien ici.'}</div>`;
  else {
    h += `<div class="scroll-x"><table><thead><tr><th scope="col">Mod</th><th scope="col">État</th><th scope="col" style="text-align:right">Taille</th><th scope="col" style="text-align:right">Action</th></tr></thead><tbody>`;
    for (const mod of list) {
      const state = mod.broken ? `<span class="tag t-bad">${esc(mod.broken)}</span>` : mod.duplicate ? `<span class="tag t-warn" title="${esc(mod.duplicate)}">Doublon</span>` : mod.parked ? '<span class="tag t-grey">Mis de côté</span>' : mod.old ? `<span class="tag t-grey">${esc(mod.old)}</span>` : '<span class="tag t-ok">OK</span>';
      h += `<tr><td><div class="mono">${esc(mod.name)}</div>${mod.title ? `<div class="sub">${esc(mod.title)}${mod.creator ? ' · ' + esc(mod.creator) : ''}${mod.version ? ' · v' + esc(mod.version) : ''}</div>` : ''}${mod.duplicate ? `<div class="sub">${esc(mod.duplicate)}</div>` : ''}</td><td>${state}${mod.linked ? ' <span class="tag t-blue">Lien</span>' : ''}</td><td style="text-align:right;white-space:nowrap">${mod.size == null ? '—' : fmt(mod.size)}</td>
      <td style="text-align:right"><button type="button" class="btn btn-sm btn-line" data-act="msfs-mod" data-name="${esc(mod.name)}" data-park="${mod.parked ? '0' : '1'}" ${m.running ? 'disabled' : ''}>${mod.parked ? 'Remettre' : 'Mettre de côté'}</button></td></tr>`;
    }
    h += '</tbody></table></div>';
  }
  h += `<div class="card-pad sub">« Mettre de côté » déplace le mod dans un dossier Community_desactive : rien n\u2019est supprimé, tu peux le remettre en un clic.</div></section></div>`;
  return h;
}

// ---------- Page Démarrage et fichiers ----------
function renderFiles() {
  let h = `<div class="page">${updateBanner()}<div class="head"><div><div class="eyebrow">${S.startup && S.startup.bootSeconds ? 'Dernier démarrage : ' + S.startup.bootSeconds + ' secondes' : 'Démarrage de Windows'}</div><h1>Démarrage et fichiers</h1></div></div>`;
  // démarrage
  h += `<section class="verre card" aria-label="Programmes au démarrage"><div class="card-head"><div><h2>Programmes au démarrage</h2><div class="sub">Les désactiver ne les désinstalle pas : ils se lancent juste quand tu en as besoin.</div></div>${S.startup ? `<span class="sub">${plural(S.startup.items.filter((i) => i.enabled).length, 'actif', 'actifs')}</span>` : ''}</div><div class="rows">`;
  if (!S.startup) h += '<div class="empty pulse">Lecture…</div>';
  else if (!S.startup.items.length) h += '<div class="empty">Aucun programme ne se lance avec Windows.</div>';
  else {
    for (const it of S.startup.items) {
      const cls = it.impact === 'Élevé' ? 't-bad' : it.impact === 'Moyen' ? 't-warn' : 't-grey';
      h += `<div class="row"><span class="initial" style="background:var(--grey-bg);color:var(--ink-2)">${esc((it.name || '?').charAt(0).toUpperCase())}</span><div class="row-body"><span class="row-title">${esc(it.name)}</span><span class="row-desc ellipsis" title="${esc(it.command)}">${esc(it.note || it.command)}</span></div>
      <span class="tag ${cls}">Impact ${esc(it.impact.toLowerCase())}</span>
      <button type="button" class="switch" role="switch" aria-checked="${it.enabled}" aria-label="${esc(it.name)} au démarrage" data-act="startup" data-id="${esc(it.id)}" ${it.protected ? 'disabled' : ''}><span><span></span></span></button></div>`;
    }
  }
  h += '</div></section>';

  // gros fichiers et doublons
  const drives = S.info ? S.info.drives : [];
  if (!S.filesDrives) S.filesDrives = new Set(drives.filter((d) => !d.external).map((d) => d.letter));
  h += `<section class="verre card" aria-label="Gros fichiers et doublons"><div class="card-head"><div><h2>Gros fichiers et doublons</h2><div class="sub">Sur le disque système, seuls tes dossiers personnels sont analysés (Documents, Téléchargements, Bureau, Images, Vidéos, Musique).</div></div></div>
  <div class="card-pad" style="display:flex;flex-wrap:wrap;gap:16px;align-items:center">${drives.map((d) => `<label style="display:flex;align-items:center;gap:8px;font-weight:600"><input type="checkbox" data-fdrive="${d.letter}" ${S.filesDrives.has(d.letter) ? 'checked' : ''} ${S.filesScanning ? 'disabled' : ''}>${esc(d.letter)}: ${esc(d.label || d.kind)}${d.external ? ' <span class="chip">Externe</span>' : ''}</label>`).join('')}
  <span style="margin-left:auto"></span>${S.filesScanning ? '<button type="button" class="btn btn-line" data-act="files-cancel">Arrêter</button>' : `<button type="button" class="btn btn-main" data-act="files-scan" ${S.filesDrives.size ? '' : 'disabled'}>${S.files ? 'Relancer l\u2019analyse' : 'Analyser'}</button>`}</div>`;
  if (S.filesScanning) h += `<div class="card-pad" style="padding-top:0;display:flex;flex-direction:column;gap:8px"><div class="sub ellipsis">${esc(S.filesProgress || 'Préparation…')}</div><div class="progress indet"><span></span></div></div>`;
  h += '</section>';

  const F = S.files;
  if (F) {
    if (F.partial) h += '<div class="banner banner-warn"><span>Analyse partielle : il y avait beaucoup de fichiers, Breathe s\u2019est arrêté avant la fin pour ne pas y passer la nuit.</span></div>';
    h += `<div class="grid2"><section class="verre card" aria-label="Les plus gros fichiers"><div class="card-head"><div><h2>Les plus gros fichiers</h2><div class="sub">Plus de 500 Mo · rien n\u2019est coché d\u2019office</div></div></div><div class="rows">`;
    if (!F.bigFiles.length) h += '<div class="empty">Aucun fichier de plus de 500 Mo.</div>';
    for (const f of F.bigFiles) {
      h += `<div class="row"><input type="checkbox" data-file="${esc(f.path)}" data-size="${f.size}" ${S.fileSel.has(f.path) ? 'checked' : ''} aria-label="Choisir ${esc(f.path)}"><span class="ico" style="background:var(--grey-bg)">${svg('file', '#56687A')}</span><div class="row-body"><span class="row-title ellipsis" title="${esc(f.path)}">${esc(f.path.split('\\').pop())}</span><span class="row-desc ellipsis" title="${esc(f.path)}">${esc(f.path)}</span></div><button type="button" class="btn btn-sm btn-line" data-act="show" data-path="${esc(f.path)}">Voir</button><span class="size">${fmt(f.size)}</span></div>`;
    }
    h += '</div></section>';
    const dupBytes = F.duplicates.reduce((a, g) => a + g.size * (g.files.length - 1), 0);
    h += `<section class="verre card" aria-label="Doublons"><div class="card-head"><div><h2>Doublons</h2><div class="sub">${plural(F.duplicates.length, 'groupe de fichiers identiques', 'groupes de fichiers identiques')} · ${fmt(dupBytes)} en trop</div></div>${F.duplicates.length ? '<button type="button" class="btn btn-sm btn-line" data-act="dup-auto">Garder le plus récent de chaque</button>' : ''}</div>`;
    if (!F.duplicates.length) h += '<div class="empty">Aucun doublon trouvé.</div>';
    for (const g of F.duplicates.slice(0, 120)) {
      h += `<div class="dup"><div class="sub" style="font-weight:600">${plural(g.files.length, 'copie', 'copies')} de ${fmt(g.size)}</div>${g.files.map((f, i) => `<label class="dup-file"><input type="checkbox" data-file="${esc(f.path)}" data-size="${g.size}" ${S.fileSel.has(f.path) ? 'checked' : ''}><span class="ellipsis mono" title="${esc(f.path)}">${esc(f.path)}</span>${i === 0 ? '<span class="tag t-ok">Plus récent</span>' : ''}</label>`).join('')}</div>`;
    }
    h += '</section></div>';
    const selBytes = [...S.fileSel.values()].reduce((a, b) => a + b, 0);
    if (S.fileSel.size) {
      h += `<div class="stickybar verre"><span><strong>${plural(S.fileSel.size, 'fichier choisi', 'fichiers choisis')}</strong> · ${fmt(selBytes)}</span><span class="actions"><button type="button" class="btn btn-line" data-act="files-clear-sel">Tout décocher</button><button type="button" class="btn btn-main" data-act="files-put">Mettre en sécurité</button></span></div>`;
    }
  }
  return h + '</div>';
}

// ---------- Page Programmes ----------
function renderPrograms() {
  let h = `<div class="page">${updateBanner()}<div class="head"><div><div class="eyebrow">${S.programs ? plural(S.programs.length, 'programme installé', 'programmes installés') : 'Programmes'}</div><h1>Programmes et extensions</h1></div><div class="actions"><button type="button" class="btn verre" data-act="orphan-backups">Sauvegardes des entrées</button><button type="button" class="btn verre" data-act="programs-reload">${svg('refresh', 'currentColor', 16)}Actualiser</button></div></div>`;
  const list = S.programs;
  const removable = list ? list.filter((p) => !p.protected) : [];
  const total = removable.reduce((a, p) => a + (p.size || 0), 0);
  h += `<section class="hero verre" aria-label="Résumé"><div style="width:72px;height:72px;border-radius:20px;background:linear-gradient(135deg,#FCE6F0,#ECE9FE);display:flex;align-items:center;justify-content:center;flex:none">${svg('apps', '#A8326B', 34, 1.8)}</div>
  <div class="hero-mid"><div style="font-size:14px;color:var(--ink-2);font-weight:600">Place prise par les programmes que tu peux désinstaller</div><div style="display:flex;align-items:baseline;gap:14px;flex-wrap:wrap"><span class="big-num" style="background:linear-gradient(90deg,#A8326B,#5B46D6);-webkit-background-clip:text;background-clip:text">${list ? fmt(total) : '…'}</span><span style="font-size:14px;color:var(--ink-2)">${list ? plural(removable.length, 'programme', 'programmes') : ''}</span></div></div>
  <div style="flex:0 1 300px;font-size:13px;color:var(--ink-2);background:rgba(255,255,255,0.7);border-radius:14px;padding:14px 16px"><strong style="color:var(--ink)">Rien n\u2019est arraché.</strong> Breathe ouvre le désinstallateur officiel du programme, comme dans les Paramètres de Windows.</div></section>`;
  h += `<div class="tabs" role="group" aria-label="Trier les programmes">${[['big', 'Les plus gros'], ['old', 'Installés il y a plus d\u2019un an'], ['all', 'Tous (A à Z)']].map(([id, l]) => `<button type="button" class="tab" data-prog-filter="${id}" aria-pressed="${S.progFilter === id}">${esc(l)}</button>`).join('')}</div>`;
  h += '<section class="verre card" aria-label="Liste des programmes"><div class="rows">';
  if (!list) h += '<div class="empty pulse">Lecture des programmes…</div>';
  else {
    let rows = list.slice();
    const YEAR = 365 * 24 * 3600 * 1000;
    if (S.progFilter === 'big') rows.sort((a, b) => (b.size || 0) - (a.size || 0));
    if (S.progFilter === 'old') rows = rows.filter((p) => p.installed && Date.now() - p.installed > YEAR).sort((a, b) => a.installed - b.installed);
    if (!rows.length) h += '<div class="empty">Aucun programme ici.</div>';
    const pal = [['#FCE6F0', '#A8326B'], ['#ECE9FE', '#5B46D6'], ['#E1EEFB', '#1F6FB8'], ['#DDF4EC', '#0B7A61'], ['#FDF0D5', '#8A5A00']];
    rows.slice(0, 200).forEach((p, i) => {
      const c = pal[i % pal.length];
      const meta = [p.publisher, p.version ? 'v' + p.version : '', p.installed ? 'installé le ' + dateFr(p.installed) : ''].filter(Boolean).join(' · ');
      h += `<div class="row"><span class="initial" style="background:${c[0]};color:${c[1]}">${esc((p.name || '?').charAt(0).toUpperCase())}</span><div class="row-body"><span class="row-title">${esc(p.name)}</span><span class="row-desc">${esc(meta)}</span></div>
      ${p.protected ? '<span class="tag t-grey">Protégé</span>' : ''}<span class="size">${p.size ? fmt(p.size) : '—'}</span>
      ${p.protected ? '<span style="width:124px"></span>' : `<button type="button" class="btn btn-sm btn-danger" style="width:124px" data-act="uninstall" data-id="${esc(p.id)}" ${S.progBusy ? 'disabled' : ''}>${S.progBusy === p.id ? 'En cours…' : 'Désinstaller'}</button>`}</div>`;
    });
  }
  h += '<div class="card-pad sub">Les programmes « Protégé » (pilotes, bibliothèques utilisées par les jeux, outils de Windows) ne peuvent pas être désinstallés d\u2019ici.</div></div></section>';

  // extensions
  const ext = S.ext;
  const bad = ext ? ext.filter((x) => x.risk === 'high').length : 0;
  h += `<section class="verre card" aria-label="Extensions de navigateur"><div class="card-head"><div><h2>Extensions de navigateur</h2><div class="sub">Elles ne prennent pas de place, mais certaines ralentissent le navigateur ou lisent ce que tu fais.</div></div><span style="font-size:13px;font-weight:600;color:${bad ? 'var(--red-ink)' : 'var(--teal-ink)'}">${ext ? (bad ? plural(bad, 'extension à surveiller', 'extensions à surveiller') : 'Rien d\u2019inquiétant') : ''}</span></div><div class="rows">`;
  if (!ext) h += '<div class="empty pulse">Lecture…</div>';
  else if (!ext.length) h += '<div class="empty">Aucune extension trouvée dans Chrome, Edge ou Brave.</div>';
  else {
    for (const x of ext) {
      const tag = x.risk === 'high' ? '<span class="tag t-bad">À surveiller</span>' : x.risk === 'medium' ? '<span class="tag t-warn">Accès large</span>' : '<span class="tag t-ok">OK</span>';
      h += `<div class="row"><span class="ico" style="background:var(--grey-bg)">${svg('puzzle', '#3F5260')}</span><div class="row-body"><span class="row-title">${esc(x.name)} <span class="sub" style="font-weight:600">· ${esc(x.browser)}${x.profile !== 'Default' ? ' (' + esc(x.profile) + ')' : ''}</span></span><span class="row-desc">${esc(x.note)}</span></div>${tag}<button type="button" class="btn btn-sm btn-line" data-act="ext-open" data-browser="${esc(x.browser)}" data-id="${esc(x.id)}">Gérer dans ${esc(x.browser)}</button></div>`;
    }
  }
  h += '<div class="card-pad sub">Pour ta sécurité, une extension se retire depuis son navigateur : Breathe ouvre directement la bonne page, il ne reste qu\u2019à cliquer sur « Supprimer ».</div></div></section></div>';
  return h;
}

// ---------- Page Corbeille de sécurité ----------
function renderSafety() {
  const total = S.safety.reduce((a, b) => a + b.bytes, 0);
  let h = `<div class="page">${updateBanner()}<div class="head"><div><div class="eyebrow">Annulable pendant 7 jours</div><h1>Corbeille de sécurité</h1></div></div>
  <section class="hero verre"><div style="width:72px;height:72px;border-radius:20px;background:linear-gradient(135deg,#FDF0D5,#DDF4EC);display:flex;align-items:center;justify-content:center;flex:none">${svg('shield', '#8A5A00', 34, 1.8)}</div>
  <div class="hero-mid"><div style="font-size:14px;color:var(--ink-2);font-weight:600">Mis de côté en ce moment</div><span class="big-num">${fmt(total)}</span></div>
  <div style="flex:0 1 320px;font-size:13px;color:var(--ink-2);background:rgba(255,255,255,0.7);border-radius:14px;padding:14px 16px">Chaque nettoyage est gardé 7 jours sur son propre disque, puis effacé tout seul. Tu peux tout remettre en place avant.</div></section>
  <div class="actions"><button type="button" class="btn verre" data-act="journal">Ouvrir le journal de Breathe</button></div>
  <section class="verre card"><div class="rows">`;
  if (!S.safety.length) h += '<div class="empty">Rien dans la corbeille de sécurité.</div>';
  for (const b of S.safety) {
    const days = Math.max(0, Math.ceil((b.expires - Date.now()) / (24 * 3600 * 1000)));
    h += `<div class="row" style="align-items:flex-start"><span class="ico" style="background:var(--amber-bg)">${svg('shield', '#8A5A00')}</span><div class="row-body"><span class="row-title">${esc(b.label)}</span><span class="row-desc">${plural(b.count, 'élément', 'éléments')} · effacé dans ${plural(days, 'jour', 'jours')}</span>${b.sample.map((p) => `<span class="row-desc mono ellipsis" title="${esc(p)}">${esc(p)}</span>`).join('')}</div>
    <span class="size">${fmt(b.bytes)}</span><span class="actions"><button type="button" class="btn btn-sm btn-dark" data-act="undo" data-batch="${esc(b.id)}">Tout remettre</button><button type="button" class="btn btn-sm btn-danger" data-act="purge" data-batch="${esc(b.id)}">Effacer maintenant</button></span></div>`;
  }
  return h + '</div></section></div>';
}

// ---------- Rendu général ----------
function render() {
  renderSide();
  const main = $('#main');
  const pages = { home: renderHome, msfs: renderMsfs, files: renderFiles, programs: renderPrograms, safety: renderSafety };
  main.innerHTML = (pages[S.page] || renderHome)();
}

// ---------- Actions ----------
async function rescan() {
  S.result = null;
  await scanAll();
}

function confirmClean() {
  const cats = scopeCats().filter((c) => S.sel.has(c.id) && selectable(c));
  const safe = cats.filter((c) => c.mode === 'securite');
  const bins = cats.filter((c) => c.mode === 'corbeille');
  const win = cats.filter((c) => c.mode === 'windows');
  const sum = (l) => l.reduce((a, c) => a + (c.bytes || 0), 0);
  let html = '<h2>Nettoyer maintenant ?</h2><ul>';
  if (safe.length) html += `<li><strong>${fmt(sum(safe))}</strong> vont dans la corbeille de sécurité : tu peux tout annuler pendant 7 jours.</li>`;
  if (bins.length) html += `<li><strong>${fmt(sum(bins))}</strong> : ${bins.length > 1 ? 'les corbeilles de Windows (' + bins.map((b) => b.drive + ':').join(', ') + ') seront vidées' : 'la corbeille de Windows ' + bins[0].drive + ': sera vidée'} pour de bon.</li>`;
  if (win.length) html += `<li>${win.map((c) => esc(c.title)).join(', ')} : nettoyé par l\u2019outil officiel de Windows. <strong>Windows va te demander l\u2019autorisation</strong>, et ce n\u2019est pas annulable.</li>`;
  html += '</ul><div class="actions"><button type="button" class="btn btn-line" data-act="modal-close">Annuler</button><button type="button" class="btn btn-main" data-act="clean-go">Nettoyer</button></div>';
  modal(html);
}

async function doClean() {
  closeModal();
  const ids = scopeCats().filter((c) => S.sel.has(c.id) && selectable(c)).map((c) => c.id);
  const drives = [...new Set(ids.map((id) => id.split(':')[0]))];
  S.cleaning = 'Préparation…';
  S.result = null;
  render();
  try {
    S.result = await api.clean(ids);
  } catch (e) {
    toast('Le nettoyage a rencontré un problème.');
  }
  S.cleaning = null;
  await refreshSide();
  for (const d of drives) await scanDrive(d);
}

async function undo(batch) {
  const r = await api.safetyRestore(batch);
  toast(r.ok ? 'Tout a été remis en place.' : (r.restored ? plural(r.restored, 'élément remis', 'éléments remis') + ', ' + r.failed + ' impossible(s) à remettre.' : 'Impossible de remettre ces fichiers.'));
  if (S.result && S.result.safetyBatch === batch) S.result = null;
  await refreshSide();
  if (S.page === 'home') await rescan();
}

document.addEventListener('click', async (e) => {
  const go = e.target.closest('[data-go]');
  if (go) { S.page = go.dataset.go; render(); $('#main').scrollTop = 0; if (S.page === 'safety') refreshSide(); return; }
  const drv = e.target.closest('[data-drive]');
  if (drv) { S.drive = drv.dataset.drive; render(); return; }
  const mf = e.target.closest('[data-msfs-filter]');
  if (mf) { S.msfsFilter = mf.dataset.msfsFilter; render(); return; }
  const pf = e.target.closest('[data-prog-filter]');
  if (pf) { S.progFilter = pf.dataset.progFilter; render(); return; }
  const hg = e.target.closest('[data-health-go]');
  if (hg) { closeModal(); S.page = hg.dataset.healthGo; render(); $('#main').scrollTop = 0; if (S.page === 'safety') refreshSide(); return; }
  if (e.target.id === 'modal') { closeModal(); return; }
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const act = t.dataset.act;
  switch (act) {
    case 'rescan': rescan(); break;
    case 'scan-drive': scanDrive(t.dataset.letter); break;
    case 'clean': confirmClean(); break;
    case 'clean-go': doClean(); break;
    case 'modal-close': closeModal(); break;
    case 'undo': undo(t.dataset.batch); break;
    case 'purge':
      modal(`<h2>Effacer pour de bon ?</h2><p style="margin:0">Ces fichiers seront supprimés définitivement. Tu ne pourras plus les remettre.</p><div class="actions"><button type="button" class="btn btn-line" data-act="modal-close">Garder</button><button type="button" class="btn btn-danger" data-act="purge-go" data-batch="${esc(t.dataset.batch)}">Effacer</button></div>`);
      break;
    case 'purge-go': {
      closeModal();
      const r = await api.safetyPurge(t.dataset.batch);
      toast(fmt(r.freed || 0) + ' libérés pour de bon.');
      if (S.result && S.result.safetyBatch === t.dataset.batch) S.result = null;
      S.info = await api.systemInfo(true);
      refreshSide(); break;
    }
    case 'preview': {
      const c = allCats().find((x) => x.id === t.dataset.cat);
      if (c && c.preview) modal(`<h2>${esc(c.title)}</h2><p class="sub" style="margin:0">Les plus gros d\u2019abord. Ils iront dans la corbeille de sécurité (annulable 7 jours).</p><ul>${c.preview.map((f) => `<li><span class="mono">${esc(f.path.split('\\').pop())}</span> · ${fmt(f.size)}</li>`).join('')}</ul><div class="actions"><button type="button" class="btn btn-dark" data-act="modal-close">Fermer</button></div>`);
      break;
    }
    case 'auto': {
      const r = await api.setAuto(!S.settings.auto);
      if (!S.settings.auto && !r.auto) toast('Impossible de créer le nettoyage automatique.');
      S.settings = r; render(); break;
    }
    case 'install-update': api.installUpdate(); break;
    case 'msfs-reload': loadMsfs(); break;
    case 'msfs-clear': {
      S.msfsBusy = t.dataset.part; render();
      const r = await api.msfsClear(t.dataset.part);
      S.msfsBusy = '';
      toast(r && r.bytes ? fmt(r.bytes) + ' mis dans la corbeille de sécurité.' : 'Rien n\u2019a pu être vidé' + (r && r.reason ? ' : ' + r.reason : '') + '. Détails dans le journal (Corbeille de sécurité).');
      refreshSide(); loadMsfs(); break;
    }
    case 'msfs-mod': {
      const r = await api.msfsMod(t.dataset.name, t.dataset.park === '1');
      toast(r.ok ? (t.dataset.park === '1' ? 'Mod mis de côté.' : 'Mod remis dans Community.') : r.error);
      loadMsfs(); break;
    }
    case 'startup': {
      const it = S.startup.items.find((x) => x.id === t.dataset.id);
      if (!it) break;
      const want = !it.enabled;
      const r = await api.startupSet(it.id, want);
      if (r.ok) { it.enabled = want; toast(it.name + (want ? ' se lancera avec Windows.' : ' ne se lancera plus avec Windows.')); } else toast(r.refused ? 'Autorisation refusée par Windows.' : 'Impossible de modifier ce programme.');
      render(); break;
    }
    case 'files-scan': {
      S.filesScanning = true; S.filesProgress = ''; S.fileSel.clear(); render();
      try { S.files = await api.filesScan([...S.filesDrives]); } catch (err) { toast('L\u2019analyse a échoué.'); }
      S.filesScanning = false; render(); break;
    }
    case 'files-cancel': api.filesCancel(); break;
    case 'files-clear-sel': S.fileSel.clear(); render(); break;
    case 'dup-auto':
      for (const g of S.files.duplicates) g.files.forEach((f, i) => { if (i > 0) S.fileSel.set(f.path, g.size); else S.fileSel.delete(f.path); });
      render(); break;
    case 'files-put': {
      const list = [...S.fileSel.entries()].map(([p, size]) => ({ path: p, size }));
      const r = await api.filesPutAway(list);
      toast(plural(r.moved || 0, 'fichier mis', 'fichiers mis') + ' dans la corbeille de sécurité (' + fmt(r.bytes || 0) + ').');
      const moved = new Set(list.map((x) => x.path));
      S.files.bigFiles = S.files.bigFiles.filter((f) => !moved.has(f.path));
      S.files.duplicates = S.files.duplicates.map((g) => ({ ...g, files: g.files.filter((f) => !moved.has(f.path)) })).filter((g) => g.files.length > 1);
      S.fileSel.clear(); refreshSide(); break;
    }
    case 'show': api.showInFolder(t.dataset.path); break;
    case 'programs-reload': S.programs = null; S.ext = null; render(); S.programs = await api.programsList(); S.ext = await api.extList(); render(); break;
    case 'uninstall': {
      const p = S.programs?.find((x) => x.id === t.dataset.id);
      if (!p || p.protected || S.progBusy) break;
      S.progPending=p.id;
      modal(`<h2>Désinstaller ${esc(p.name)} ?</h2><p style="margin:0">Breathe ouvre uniquement le désinstallateur officiel. Windows peut te demander une autorisation ; la désinstallation reste ton choix dans sa fenêtre.</p><div class="actions"><button type="button" class="btn btn-line" data-act="modal-close">Annuler</button><button type="button" class="btn btn-danger" data-act="uninstall-go" data-id="${esc(p.id)}">Ouvrir le désinstallateur</button></div>`);
      break;
    }
    case 'uninstall-go': {
      const id=t.dataset.id;
      if(S.progBusy||$('#modal').hidden||S.progPending!==id)break;
      closeModal();
      S.progBusy=id;render();
      let r;
      try{r=await api.programsUninstall(id);}
      catch(_){r={ok:false,error:'Impossible de communiquer avec Windows. Vérifie les Applications installées.',fallback:true};}
      finally{S.progBusy='';render();}
      if(r?.ok){
        modal(`<h2>Désinstallateur lancé</h2><p style="margin:0">Termine ou annule ses étapes dans Windows. Breathe n’a supprimé aucun programme lui-même. Reviens ensuite ici et actualise la liste.</p><div class="actions"><button class="btn btn-main" data-act="modal-close">Fermer</button></div>`);
      }else{
        S.progSettingsAllowed=r?.fallback===true;
        S.orphanRequest=r?.repair?.token?r.repair:null; S.orphanStage=S.orphanRequest?'offer':'';
        modal(`<h2>Ouverture non confirmée</h2><p style="margin:0">${esc(r?.error||'Impossible de lancer le désinstallateur.')}</p><div class="actions"><button type="button" class="btn btn-line" data-act="modal-close">Fermer</button>${S.orphanRequest?'<button type="button" class="btn btn-danger" data-act="orphan-confirm">Retirer l’entrée obsolète</button>':''}${S.progSettingsAllowed?'<button type="button" class="btn btn-main" data-act="uninstall-settings">Ouvrir les Applications installées</button>':''}</div>`);
      }
      break;
    }
    case 'uninstall-settings': {
      if(!S.progSettingsAllowed||$('#modal').hidden)break;
      S.progSettingsAllowed=false; t.disabled=true;
      try{const r=await api.programsSettings();if(r?.ok){closeModal();toast('Applications installées ouvertes dans Windows.');}else{t.disabled=false;S.progSettingsAllowed=true;toast(r?.error||'Ouverture impossible.');}}
      catch(_){t.disabled=false;S.progSettingsAllowed=true;toast('Ouvre Paramètres → Applications dans Windows.');}
      break;
    }
    case 'orphan-confirm': {
      const r=S.orphanRequest;if(!r||S.orphanStage!=='offer'||$('#modal').hidden||S.progBusy)break;
      S.orphanStage='confirm'; S.progSettingsAllowed=false;
      modal(`<h2>Retirer l’entrée obsolète ?</h2><p><strong>${esc(r.name)}${r.version?' · '+esc(r.version):''}</strong></p><p style="margin:0">Cette opération retire uniquement l’entrée de la liste des applications Windows, pas des fichiers ni un programme. Breathe crée et vérifie une sauvegarde .reg avant le retrait, puis vérifie de nouveau que l’application est absente.</p><div class="actions"><button type="button" class="btn btn-line" data-act="modal-close">Annuler</button><button type="button" class="btn btn-danger" data-act="orphan-remove">Sauvegarder et retirer l’entrée</button></div>`);
      break;
    }
    case 'orphan-remove': {
      const r=S.orphanRequest;if(!r||S.orphanStage!=='confirm'||$('#modal').hidden||S.progBusy)break;
      const token=r.token;closeModal();S.progBusy='repair';render();
      let out;
      try{out=await api.programsOrphanRemove(token);if(out?.ok)S.programs=await api.programsList();}
      catch(_){out=out||{ok:false,error:'Retrait non confirmé. Vérifie la liste Windows et les sauvegardes.'};}
      finally{S.progBusy='';render();}
      modal(out?.ok?`<h2>Entrée obsolète retirée</h2><p style="margin:0">Aucun fichier supprimé. La sauvegarde vérifiée est disponible dans « Sauvegardes des entrées ». La restauration n’est autorisée que si aucune entrée correspondante n’existe.</p><div class="actions"><button type="button" class="btn btn-line" data-act="modal-close">Fermer</button><button type="button" class="btn btn-main" data-act="orphan-backup-open" data-id="${esc(out.backup.id)}">Afficher la sauvegarde</button></div>`:`<h2>Retrait non confirmé</h2><p style="margin:0">${esc(out?.error||'Vérification impossible.')}</p><div class="actions"><button type="button" class="btn btn-main" data-act="modal-close">Fermer</button></div>`);
      break;
    }
    case 'orphan-backups': {
      if(S.progBusy)break;closeModal();
      let list;try{list=await api.programsOrphanBackups();}catch(_){list=null;}
      modal(`<h2>Sauvegardes des entrées</h2><p style="margin:0">Les fichiers .reg sont conservés localement. Pour éviter tout écrasement, restaure via Breathe uniquement si l’entrée n’existe pas. Cela ne réinstalle pas le logiciel.</p>${Array.isArray(list)?(list.length?list.map(b=>`<div class="row"><div class="row-body"><b>${esc(b.name)}</b><div class="sub">${esc(b.version)} · ${esc(b.createdAt)}</div></div><button type="button" class="btn btn-sm btn-line" data-act="orphan-backup-open" data-id="${esc(b.id)}">Afficher .reg</button><button type="button" class="btn btn-sm btn-main" data-act="orphan-restore-prepare" data-id="${esc(b.id)}">Restaurer</button></div>`).join(''):'<p class="sub">Aucune sauvegarde vérifiée.</p>'):'<p class="sub">Sauvegardes indisponibles.</p>'}<div class="actions"><button type="button" class="btn btn-line" data-act="modal-close">Fermer</button></div>`);
      break;
    }
    case 'orphan-backup-open': {
      try {const r=await api.programsOrphanOpen(t.dataset.id);if(!r?.ok)toast('Sauvegarde introuvable ou non vérifiée.');}
      catch(_){toast('Impossible d’afficher la sauvegarde.');}
      break;
    }
    case 'orphan-restore-prepare': {
      if(S.progBusy)break;
      let r;try{r=await api.programsOrphanPrepareRestore(t.dataset.id);}catch(_){r={ok:false,error:'Restauration indisponible.'};}
      if(!r?.ok){modal(`<h2>Restauration refusée</h2><p style="margin:0">${esc(r?.error||'État non confirmé.')}</p><div class="actions"><button type="button" class="btn btn-main" data-act="modal-close">Fermer</button></div>`);break;}
      S.orphanRestore=r;
      modal(`<h2>Restaurer l’entrée Windows ?</h2><p><b>${esc(r.name)}${r.version?' · '+esc(r.version):''}</b></p><p style="margin:0">Cela rétablit uniquement l’entrée de liste, sans réinstaller le logiciel. Breathe refuse de remplacer une entrée présente ou un programme réinstallé.</p><div class="actions"><button type="button" class="btn btn-line" data-act="modal-close">Annuler</button><button type="button" class="btn btn-main" data-act="orphan-restore">Restaurer l’entrée</button></div>`);
      break;
    }
    case 'orphan-restore': {
      const r=S.orphanRestore;if(!r||$('#modal').hidden||S.progBusy)break;
      closeModal();S.progBusy='restore';render();let out;
      try{out=await api.programsOrphanRestore(r.token);if(out?.ok)S.programs=await api.programsList();}catch(_){out=out||{ok:false,error:'Restauration non confirmée.'};}
      finally{S.progBusy='';render();}
      modal(`<h2>${out?.ok?'Entrée restaurée':'Restauration non confirmée'}</h2><p style="margin:0">${esc(out?.message||out?.error||'Vérification impossible.')}</p><div class="actions"><button type="button" class="btn btn-main" data-act="modal-close">Fermer</button></div>`);
      break;
    }
    case 'ext-open': api.extOpen(t.dataset.browser, t.dataset.id); break;
    case 'journal': api.openJournal(); break;
    case 'health': showHealth(); break;
    default: break;
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.cat) { if (t.checked) S.sel.add(t.dataset.cat); else S.sel.delete(t.dataset.cat); render(); }
  else if (t.dataset.file) { if (t.checked) S.fileSel.set(t.dataset.file, Number(t.dataset.size) || 0); else S.fileSel.delete(t.dataset.file); render(); }
  else if (t.dataset.fdrive) { if (t.checked) S.filesDrives.add(t.dataset.fdrive); else S.filesDrives.delete(t.dataset.fdrive); render(); }
});

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

render();
init();
// Écran d'accueil Breathe au lancement
setTimeout(() => {
  const sp = $('#splash');
  if (!sp) return;
  sp.classList.add('out');
  setTimeout(() => sp.remove(), 700);
}, 1600);
