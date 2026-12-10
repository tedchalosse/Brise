'use strict';
// Programmes installés. La désinstallation passe toujours par le désinstallateur officiel du programme.
const { spawn } = require('child_process');
const ps = require('./ps');

const PROTECTED = /visual c\+\+|\.net (runtime|framework|desktop)|microsoft \.net|windows sdk|webview2|directx|microsoft update health|pc health check|windows driver|pilote|nvidia (graphics|physx|hd audio|frameview)|nvidia app|amd (software|chipset)|radeon|intel\(r\)|intel (graphics|management|serial)|realtek|microsoft edge|microsoft gameinput|xbox|gaming services|microsoft visual studio installer|vcredist/i;

const SCRIPT = `
$keys=@('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*')
$r=foreach($k in $keys){ Get-ItemProperty -Path $k -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -and -not $_.SystemComponent -and -not $_.ParentKeyName -and $_.UninstallString } | ForEach-Object {
 [pscustomobject]@{ id=$_.PSChildName; name=[string]$_.DisplayName; publisher=[string]$_.Publisher; version=[string]$_.DisplayVersion;
 installDate=[string]$_.InstallDate; sizeKb=[double]$_.EstimatedSize; uninstall=[string]$_.UninstallString; location=[string]$_.InstallLocation; hive=$k.Substring(0,4) } } }`;

let last = [];

function parseDate(s) {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(s || ''));
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : null;
}

async function list() {
  const rows = await ps.json(SCRIPT, { timeout: 60000 });
  const seen = new Set();
  last = [];
  for (const p of rows) {
    if (!p || !p.name) continue;
    const key = (p.name + '|' + p.version).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    last.push({
      id: p.hive + '|' + p.id, name: p.name, publisher: p.publisher, version: p.version,
      installed: parseDate(p.installDate), size: p.sizeKb ? p.sizeKb * 1024 : null,
      protected: PROTECTED.test(p.name), uninstall: p.uninstall,
    });
  }
  last.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return last.map(({ uninstall, ...rest }) => rest);
}

// Lance le désinstallateur officiel et attend qu'il se ferme.
function uninstall(id) {
  return new Promise((resolve) => {
    const p = last.find((x) => x.id === id);
    if (!p) { resolve({ ok: false, error: 'Programme introuvable, relance l’analyse' }); return; }
    if (p.protected) { resolve({ ok: false, error: 'Programme protégé' }); return; }
    if (process.platform !== 'win32') { resolve({ ok: false, error: 'Windows uniquement' }); return; }
    // La commande vient du registre Windows (écrite par l'installateur du programme)
    const child = spawn('cmd.exe', ['/d', '/s', '/c', '"' + p.uninstall + '"'], { windowsVerbatimArguments: true, detached: false });
    child.on('error', () => resolve({ ok: false, error: 'Le désinstallateur n’a pas pu démarrer' }));
    child.on('close', (code) => resolve({ ok: true, code }));
  });
}

module.exports = { list, uninstall };
