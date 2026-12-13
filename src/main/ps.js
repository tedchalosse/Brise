'use strict';
// Lancement de PowerShell (normal ou en administrateur) et lecture des résultats en JSON.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const IS_WIN = process.platform === 'win32';

// Met une chaîne entre apostrophes pour PowerShell (les apostrophes sont doublées).
function q(str) {
  return "'" + String(str).replace(/'/g, "''") + "'";
}

function encode(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

const PRELUDE = "$ErrorActionPreference='SilentlyContinue';$ProgressPreference='SilentlyContinue';" +
  '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;';

function run(script, { timeout = 120000 } = {}) {
  return new Promise((resolve) => {
    if (!IS_WIN) { resolve({ code: -1, out: '', err: 'PowerShell indisponible hors Windows' }); return; }
    const child = spawn('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encode(PRELUDE + script)],
      { windowsHide: true });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { try { child.kill(); } catch (e) { /* rien */ } }, timeout);
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: '', err: e.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out: out.trim(), err }); });
  });
}

// Le script doit remplir la variable $r ; on renvoie toujours un tableau.
async function json(script, opts) {
  const res = await run(script + ';ConvertTo-Json -InputObject @($r) -Depth 5 -Compress', opts);
  if (!res.out) return [];
  try {
    const value = JSON.parse(res.out.replace(/^﻿/, ''));
    return Array.isArray(value) ? value : [value];
  } catch (e) {
    return [];
  }
}

// Lance un script en administrateur (fenêtre de confirmation de Windows).
// Le script peut remplir la table $out ; elle est renvoyée.
async function elevated(script, { timeout = 3 * 3600 * 1000 } = {}) {
  if (!IS_WIN) return { ok: false, error: 'Windows uniquement' };
  const resultFile = path.join(os.tmpdir(), 'breathe-admin-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.json');
  const inner = PRELUDE + '$out=@{ok=$true};try{' + script + '}catch{$out.ok=$false;$out.error=$_.Exception.Message};' +
    '$out|ConvertTo-Json -Depth 5|Set-Content -Encoding UTF8 -LiteralPath ' + q(resultFile);
  const outer = 'try{Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList ' +
    "'-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand'," + q(encode(inner)) + ";'BRISE_OK'}catch{'BRISE_REFUSE'}";
  const res = await run(outer, { timeout });
  if (res.out.includes('BRISE_REFUSE')) return { ok: false, refused: true };
  try {
    const text = fs.readFileSync(resultFile, 'utf8').replace(/^﻿/, '');
    fs.unlinkSync(resultFile);
    return JSON.parse(text);
  } catch (e) {
    return { ok: false, error: 'Pas de résultat' };
  }
}

// Noms des programmes en cours (en minuscules, sans .exe).
async function runningProcesses() {
  const list = await json('$r=Get-Process | Select-Object -ExpandProperty Name -Unique');
  return new Set(list.map((n) => String(n).toLowerCase()));
}

module.exports = { q, run, json, elevated, runningProcesses, IS_WIN };
