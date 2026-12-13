'use strict';
// Emplacements Windows utilisés par Breathe.
const fs = require('fs');
const path = require('path');
const os = require('os');

const env = process.env;
const home = env.USERPROFILE || os.homedir();

const P = {
  home,
  local: env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'),
  roaming: env.APPDATA || path.join(home, 'AppData', 'Roaming'),
  programData: env.ProgramData || 'C:\\ProgramData',
  systemDrive: (env.SystemDrive || 'C:').slice(0, 1).toUpperCase(),
  windir: env.SystemRoot || env.windir || 'C:\\Windows',
  temp: env.TEMP || os.tmpdir(),
};

// Dossier des données de Breathe (réglages, historique, liste de la corbeille de sécurité).
// Breathe s'appelait Brise : on reprend l'ancien dossier s'il existe.
P.data = env.BRISE_DATA_DIR || path.join(P.roaming, 'Breathe');
if (!env.BRISE_DATA_DIR) {
  const old = path.join(P.roaming, 'Brise');
  try {
    if (fs.existsSync(old) && !fs.existsSync(P.data)) fs.renameSync(old, P.data);
  } catch (e) {
    P.data = old; // dossier bloqué : on continue avec l'ancien
  }
}

// Corbeille de sécurité : sur le même disque que les fichiers, pour un déplacement instantané.
P.safetyRoot = function safetyRoot(drive) {
  const d = String(drive).toUpperCase();
  if (env.BRISE_SAFETY_ROOT) return path.join(env.BRISE_SAFETY_ROOT, d);
  if (d === P.systemDrive) return path.join(P.local, 'Breathe', 'Securite');
  return d + ':\\Breathe-Securite';
};

module.exports = P;
