'use strict';
// Emplacements Windows utilisés par Brise.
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

// Dossier des données de Brise (réglages, historique, corbeille de sécurité).
P.data = env.BRISE_DATA_DIR || path.join(P.roaming, 'Brise');

// Corbeille de sécurité : sur le même disque que les fichiers, pour un déplacement instantané.
P.safetyRoot = function safetyRoot(drive) {
  const d = String(drive).toUpperCase();
  if (env.BRISE_SAFETY_ROOT) return path.join(env.BRISE_SAFETY_ROOT, d);
  if (d === P.systemDrive) return path.join(P.local, 'Brise', 'Securite');
  return d + ':\\Brise-Securite';
};

module.exports = P;
