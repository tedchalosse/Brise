'use strict';
// Journal de Breathe (%AppData%\Breathe\journal.txt) : ce qui a été fait et ce qui a échoué, pour pouvoir dépanner.
const fs = require('fs');
const path = require('path');
const P = require('./paths');

const file = () => path.join(P.data, 'journal.txt');

function log(...parts) {
  try {
    fs.mkdirSync(P.data, { recursive: true });
    const f = file();
    try { if (fs.statSync(f).size > 1024 * 1024) fs.renameSync(f, f + '.ancien'); } catch (e) { /* pas encore de journal */ }
    const line = new Date().toLocaleString('fr-FR') + '  ' + parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ') + '\r\n';
    fs.appendFileSync(f, line, 'utf8');
  } catch (e) { /* le journal ne doit jamais faire planter Breathe */ }
}

module.exports = { log, file };
