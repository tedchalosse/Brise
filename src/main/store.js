'use strict';
// Réglages et historique des nettoyages.
const path = require('path');
const P = require('./paths');
const { readJsonSync, writeJsonSync } = require('./fsutil');

const settingsFile = () => path.join(P.data, 'reglages.json');
const historyFile = () => path.join(P.data, 'historique.json');

function getSettings() {
  return Object.assign({ auto: false }, readJsonSync(settingsFile(), {}));
}

function setSettings(patch) {
  const s = Object.assign(getSettings(), patch);
  writeJsonSync(settingsFile(), s);
  return s;
}

function addHistory(bytes, kind) {
  if (!bytes || bytes <= 0) return;
  const h = readJsonSync(historyFile(), []);
  h.push({ date: Date.now(), bytes: Math.round(bytes), kind });
  writeJsonSync(historyFile(), h.slice(-500));
}

function getHistory() {
  return readJsonSync(historyFile(), []);
}

module.exports = { getSettings, setSettings, addHistory, getHistory };
