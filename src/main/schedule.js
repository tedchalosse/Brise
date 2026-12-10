'use strict';
// Nettoyage automatique : une tâche planifiée Windows lance « Brise --auto » chaque dimanche à 20:00.
const { execFile } = require('child_process');

const TASK = 'Brise - Nettoyage automatique';

function schtasks(args) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') { resolve({ ok: false }); return; }
    execFile('schtasks.exe', args, { windowsHide: true }, (err) => resolve({ ok: !err }));
  });
}

async function enable(exePath) {
  return schtasks(['/Create', '/F', '/TN', TASK, '/SC', 'WEEKLY', '/D', 'SUN', '/ST', '20:00', '/TR', '"' + exePath + '" --auto']);
}

async function disable() {
  return schtasks(['/Delete', '/F', '/TN', TASK]);
}

module.exports = { enable, disable };
