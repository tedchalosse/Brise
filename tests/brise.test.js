'use strict';
// Tests de la logique qui touche aux fichiers (exécutables hors Windows).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brise-test-'));
process.env.BRISE_DATA_DIR = path.join(tmp, 'data');
process.env.BRISE_SAFETY_ROOT = path.join(tmp, 'securite');
process.env.BRISE_TEST_DRIVE = 'C';

const { isInside, sizeOf, walk } = require('../src/main/fsutil');
const quarantine = require('../src/main/quarantine');
const { parseLibraries } = require('../src/main/steam');

function make(p, content = 'x') {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

test('isInside refuse les chemins hors du dossier', () => {
  assert.equal(isInside('/a/b/c.txt', '/a/b'), true);
  assert.equal(isInside('/a/b', '/a/b'), false);
  assert.equal(isInside('/a/bc/d', '/a/b'), false);
  assert.equal(isInside('/a/b/../x', '/a/b'), false);
});

test('sizeOf ne suit pas les liens et filtre par âge', async () => {
  const root = path.join(tmp, 'taille');
  make(path.join(root, 'a.bin'), 'a'.repeat(1000));
  make(path.join(root, 'sous', 'b.bin'), 'b'.repeat(500));
  const outside = path.join(tmp, 'dehors');
  make(path.join(outside, 'gros.bin'), 'c'.repeat(5000));
  fs.symlinkSync(outside, path.join(root, 'lien'));
  const s = await sizeOf(root, { keepList: true });
  assert.equal(s.bytes, 1500);
  assert.equal(s.count, 2);
  const old = path.join(root, 'a.bin');
  const t = new Date(Date.now() - 3 * 24 * 3600 * 1000);
  fs.utimesSync(old, t, t);
  const s2 = await sizeOf(root, { olderThanMs: 24 * 3600 * 1000 });
  assert.equal(s2.bytes, 1000);
});

test('walk respecte skipDir', async () => {
  const root = path.join(tmp, 'walk');
  make(path.join(root, 'garder', 'x.txt'));
  make(path.join(root, 'Windows', 'y.txt'));
  const seen = [];
  await walk(root, (p) => seen.push(path.basename(p)), { skipDir: (f, n) => n === 'Windows' });
  assert.deepEqual(seen, ['x.txt']);
});

test('corbeille de sécurité : mettre de côté puis tout remettre', async () => {
  const dir = path.join(tmp, 'nettoyage');
  const f1 = path.join(dir, 'un.tmp');
  const d1 = path.join(dir, 'Cache');
  make(f1, '1111');
  make(path.join(d1, 'c.dat'), '22');
  const r = await quarantine.putAway([{ path: f1, size: 4 }, { path: d1, size: 2 }, { path: path.join(dir, 'absent'), size: 9 }], 'Test');
  assert.equal(r.moved, 2);
  assert.equal(r.skipped, 1);
  assert.equal(r.bytes, 6);
  assert.equal(fs.existsSync(f1), false);
  assert.equal(fs.existsSync(d1), false);
  const list = quarantine.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].count, 2);
  // un nouveau fichier du même nom est apparu entre-temps : il ne doit pas être écrasé
  make(f1, 'nouveau');
  const back = await quarantine.restore(r.id);
  assert.equal(back.ok, true);
  assert.equal(fs.readFileSync(f1, 'utf8'), 'nouveau');
  assert.equal(fs.readFileSync(path.join(dir, 'un (restauré).tmp'), 'utf8'), '1111');
  assert.equal(fs.readFileSync(path.join(d1, 'c.dat'), 'utf8'), '22');
  assert.equal(quarantine.list().length, 0);
});

test('corbeille de sécurité : effacer un lot', async () => {
  const f = path.join(tmp, 'purge', 'z.tmp');
  make(f, 'zz');
  const r = await quarantine.putAway([{ path: f, size: 2 }], 'Purge');
  const stored = path.join(process.env.BRISE_SAFETY_ROOT, 'C', r.id);
  assert.equal(fs.existsSync(stored), true);
  await quarantine.purge(r.id);
  assert.equal(fs.existsSync(stored), false);
  assert.equal(quarantine.list().length, 0);
});

test('bibliothèques Steam lues dans libraryfolders.vdf', () => {
  const vdf = '"libraryfolders"\n{\n "0"\n {\n  "path"\t\t"C:\\\\Program Files (x86)\\\\Steam"\n }\n "1"\n {\n  "path"\t\t"D:\\\\SteamLibrary"\n }\n}';
  const libs = parseLibraries(vdf);
  assert.equal(libs.length, 2);
  assert.ok(libs[1].includes('SteamLibrary'));
});

test('walk respecte la limite dans un dossier unique', async () => {
  const root = path.join(tmp, 'limit');
  for (let i=0;i<10;i++) make(path.join(root, String(i)));
  const r = await walk(root, () => {}, {maxFiles: 3});
  assert.equal(r.files, 3); assert.equal(r.partial, true);
});
test('restauration sans écraser un deuxième fichier existant', async () => {
  const f = path.join(tmp, 'collision', 'a.txt'); make(f, 'original');
  const r = await quarantine.putAway([{path:f,size:8}], 'collision');
  make(f,'nouveau'); make(path.join(path.dirname(f),'a (restauré).txt'),'autre');
  await quarantine.restore(r.id);
  assert.equal(fs.readFileSync(path.join(path.dirname(f),'a (restauré 2).txt'),'utf8'),'original');
});
test('mises en sécurité simultanées conservent les deux lots', async () => {
  const a=path.join(tmp,'parallel','a'); const b=path.join(tmp,'parallel','b'); make(a); make(b);
  const rs=await Promise.all([quarantine.putAway([{path:a,size:1}],'a'),quarantine.putAway([{path:b,size:1}],'b')]);
  assert.equal(quarantine.list().length,2);
  for(const r of rs) await quarantine.restore(r.id);
});

test('diagnostic : métriques sans chemins privés et erreurs propagées', async () => {
  const diag = require('../src/main/diagnostic');
  const result = await diag.wrap('msfs:details', async () => ({found:true, installs:[{packagesPath:'PRIVATE_PATH'}], mods:[], rolling:{bytes:42}}))();
  assert.equal(result.found,true);
  await assert.rejects(diag.wrap('test:error', async () => {throw Object.assign(new Error('PRIVATE_PATH'),{code:'EACCES'});})());
  const log = fs.readFileSync(diag.file(),'utf8');
  assert.ok(log.includes('EACCES')); assert.ok(log.includes('rollingBytes')); assert.ok(!log.includes('PRIVATE_PATH'));
});

test('canaux de mise à jour isolés et sans rétrogradation', () => {
  const {configure, TEST_FEED} = require('../src/main/update-channel');
  for (const [version, expected] of [['1.2.0-test.3','test'],['1.2.0','public']]) {
    const updater = {setFeedURL(v){this.feed=v;}, set channel(v){this.allowDowngrade=true; this.selected=v;}};
    assert.equal(configure(updater,version),expected);
    assert.equal(updater.allowPrerelease,expected==='test');
    assert.equal(updater.allowDowngrade,false);
    assert.equal(updater.autoInstallOnAppQuit,false);
    assert.equal(updater.feed?.url,expected==='test'?TEST_FEED:undefined);
  }
});

test('sizeOf respecte les filtres et annulations sur un fichier isolé', async () => {
  const f = path.join(tmp, 'single', 'a.txt'); make(f, 'abc');
  assert.equal((await sizeOf(f, {filter: () => false})).bytes, 0);
  assert.equal((await sizeOf(f, {olderThanMs: 86400000})).bytes, 0);
  assert.equal((await sizeOf(f, {isCancelled: () => true})).partial, true);
});
test('sizeOf signale une analyse limitée', async () => {
  const root = path.join(tmp, 'partial');
  make(path.join(root, 'a')); make(path.join(root, 'b'));
  const r = await sizeOf(root, {maxFiles: 1});
  assert.equal(r.count, 1); assert.equal(r.partial, true);
});
