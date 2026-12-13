'use strict';
// Journal local : uniquement des événements et métriques explicitement autorisés.
const fs = require('fs');
const path = require('path');
const P = require('./paths');
const file = () => path.join(P.data, 'logs', 'breathe-debug.log');
const MAX = 1024 * 1024;
function errorCode(e) {
  const code = e && e.code;
  return typeof code === 'string' && /^(E[A-Z0-9_]{1,30}|ERR_[A-Z0-9_]{1,40})$/.test(code) ? code : 'UNKNOWN';
}
function log(level, event, fields = {}) {
  try {
    const f = file();
    const line = JSON.stringify({ time: new Date().toISOString(), level, event, ...fields }) + '\n';
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (fs.existsSync(f) && fs.statSync(f).size + Buffer.byteLength(line) > MAX) {
      fs.rmSync(f + '.1', { force: true }); fs.renameSync(f, f + '.1');
    }
    fs.appendFileSync(f, line, 'utf8');
  } catch (_) { /* Le diagnostic ne doit jamais interrompre le logiciel. */ }
}
function summary(channel, r) {
  const out = {};
  if (!r || typeof r !== 'object') return out;
  for (const k of ['bytes','safetyBytes','binBytes','windowsFreed','skipped','moved','restored','failed','freed','scanned','ok','partial','found','running','windowsRefused']) {
    if (typeof r[k] === 'number' || typeof r[k] === 'boolean') out[k] = r[k];
  }
  if (channel === 'scan:drive' && Array.isArray(r)) { out.categories = r.length; out.bytes = r.reduce((n,c)=>n+(Number(c.bytes)||0),0); out.blocked = r.filter(c=>c.blocked).length; }
  if (channel === 'system:info' && Array.isArray(r.drives)) out.drives = r.drives.map(d=>({letter: /^[A-Z]$/.test(d.letter)?d.letter:'?', size:d.size, free:d.free}));
  if (channel === 'msfs:details') { out.installations = r.installs?.length; out.mods = r.mods?.length; out.rollingBytes = r.rolling?.bytes; out.shaderBytes = r.shaders?.bytes; out.modsUnknownSize = r.mods?.filter(m => m.size == null).length; }
  if (channel === 'files:scan') { out.duplicates = r.duplicates?.length; out.bigFiles = r.bigFiles?.length; }
  return out;
}
function wrap(channel, fn) {
  return async (e, ...args) => {
    const start = Date.now(); const cpu = process.cpuUsage();
    const context = channel === 'scan:drive' && /^[a-z]$/i.test(String(args[0])) ? {drive:String(args[0]).toUpperCase()} : {};
    log('INFO', channel + ':start', context);
    try {
      const r = await fn(e, ...args); const usage = process.cpuUsage(cpu);
      log(r?.ok === false || r?.failed || r?.skipped || r?.windowsRefused || r?.partial ? 'WARN':'INFO', channel + ':end', {...context, ...summary(channel,r), durationMs:Date.now()-start, mainCpuMs:Math.round((usage.user+usage.system)/1000), mainRamBytes:process.memoryUsage().rss});
      return r;
    } catch (err) { log('ERROR', channel + ':error', {...context, durationMs:Date.now()-start, code:errorCode(err)}); throw err; }
  };
}
module.exports = { file, log, wrap, summary, errorCode };
