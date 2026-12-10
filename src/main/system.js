'use strict';
// Informations sur le PC : disques, dossiers personnels, identifiant de l'utilisateur.
const path = require('path');
const ps = require('./ps');
const P = require('./paths');

let cache = null;

async function info(force = false) {
  if (cache && !force) return cache;
  const [drives, folders, sid] = await Promise.all([listDrives(), knownFolders(), currentSid()]);
  cache = { drives, folders, sid, systemDrive: P.systemDrive };
  return cache;
}

async function listDrives() {
  const rows = await ps.json(
    '$r=Get-Volume | Where-Object { $_.DriveLetter } | ForEach-Object {' +
    ' $bus=""; $p=Get-Partition -DriveLetter $_.DriveLetter;' +
    ' if($p){ $d=Get-Disk -Number $p.DiskNumber; if($d){ $bus=[string]$d.BusType } }' +
    ' [pscustomobject]@{ letter=[string]$_.DriveLetter; label=$_.FileSystemLabel; size=[double]$_.Size;' +
    ' free=[double]$_.SizeRemaining; type=[string]$_.DriveType; bus=$bus; fs=[string]$_.FileSystem } }');
  return rows
    .filter((d) => d && d.letter && d.size > 0 && d.type !== 'CD-ROM')
    .map((d) => {
      const letter = String(d.letter).toUpperCase();
      const external = d.type === 'Removable' || /usb|sd|mmc/i.test(d.bus || '');
      const system = letter === P.systemDrive;
      let kind = system ? 'Système' : external ? 'Externe' : 'Disque';
      if (/ssd/i.test(d.label || '')) kind += ' (SSD)';
      return { letter, label: d.label || '', size: d.size, free: d.free, used: d.size - d.free, external, system, bus: d.bus || '', kind };
    })
    .sort((a, b) => a.letter.localeCompare(b.letter));
}

async function knownFolders() {
  const rows = await ps.json(
    "$k=Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders';" +
    '$f=@{ downloads=$k."{374DE290-123F-4565-9164-39C4925E467B}"; documents=$k.Personal; desktop=$k.Desktop;' +
    ' pictures=$k."My Pictures"; videos=$k."My Video"; music=$k."My Music" };' +
    '$r=[pscustomobject]@{}; foreach($n in $f.Keys){ if($f[$n]){ $r | Add-Member -NotePropertyName $n -NotePropertyValue ([Environment]::ExpandEnvironmentVariables($f[$n])) } }');
  const got = rows[0] || {};
  const def = (name, sub) => got[name] || path.join(P.home, sub);
  return {
    downloads: def('downloads', 'Downloads'),
    documents: def('documents', 'Documents'),
    desktop: def('desktop', 'Desktop'),
    pictures: def('pictures', 'Pictures'),
    videos: def('videos', 'Videos'),
    music: def('music', 'Music'),
  };
}

async function currentSid() {
  const rows = await ps.json('$r=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value');
  return rows[0] || '';
}

module.exports = { info, listDrives };
