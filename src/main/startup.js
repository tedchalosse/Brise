'use strict';
// Programmes lancés au démarrage de Windows. On les active ou désactive comme le Gestionnaire des tâches
// (clé StartupApproved), sans rien supprimer.
const ps = require('./ps');

const KEEP = [
  { re: /securityhealth|windows defender|windowsdefender/i, note: 'Ne pas désactiver : protection de Windows' },
  { re: /rtk|realtek|audio|nahimic|waves maxx/i, note: 'Recommandé : laisser actif (son)' },
  { re: /igfx|nvidia|nvbackend|amd|radeon/i, note: 'Pilote graphique : recommandé de laisser actif' },
  { re: /onedrive/i, note: 'Synchronisation de fichiers' },
];
const HEAVY = /discord|steam|epic|spotify|teams|skype|ubisoft|origin|ea ?app|battle\.net|adobe|creative cloud|dropbox|google drive|whatsapp|opera|edge.*autolaunch|ccleaner|razer|logi|corsair|icue/i;

const SCRIPT = `
$items=@()
$sources=@(
 @{hive='HKCU'; kind='Run'; path='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'},
 @{hive='HKLM'; kind='Run'; path='HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run'},
 @{hive='HKLM'; kind='Run32'; path='HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run'}
)
foreach($s in $sources){
 $k=Get-Item -LiteralPath $s.path
 if($k){ foreach($n in $k.GetValueNames()){ if($n){ $items+=[pscustomobject]@{name=$n; command=[string]$k.GetValue($n); hive=$s.hive; kind=$s.kind; key=$n} } } }
}
$folders=@(@{hive='HKCU'; dir=[Environment]::GetFolderPath('Startup')},@{hive='HKLM'; dir=[Environment]::GetFolderPath('CommonStartup')})
foreach($f in $folders){ if($f.dir -and (Test-Path -LiteralPath $f.dir)){ Get-ChildItem -LiteralPath $f.dir -File | Where-Object { $_.Name -ne 'desktop.ini' } | ForEach-Object {
 $items+=[pscustomobject]@{name=$_.BaseName; command=$_.FullName; hive=$f.hive; kind='StartupFolder'; key=$_.Name} } } }
foreach($i in $items){
 $ap=$i.hive+':\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\'+$i.kind
 $v=(Get-ItemProperty -LiteralPath $ap -Name $i.key -ErrorAction SilentlyContinue).($i.key)
 $on=$true; if($v -and $v.Length -gt 0){ $on=(($v[0] -band 1) -eq 0) }
 $i | Add-Member -NotePropertyName enabled -NotePropertyValue $on
}
$boot=$null
$e=Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-Diagnostics-Performance/Operational'; Id=100} -MaxEvents 1 -ErrorAction SilentlyContinue
if($e){ $x=[xml]$e.ToXml(); $bt=($x.Event.EventData.Data | Where-Object { $_.Name -eq 'BootTime' }).'#text'; if($bt){ $boot=[int]$bt } }
$r=[pscustomobject]@{ items=@($items); bootMs=$boot }`;

async function list() {
  const rows = await ps.json(SCRIPT, { timeout: 60000 });
  const data = rows[0] || { items: [] };
  const items = (Array.isArray(data.items) ? data.items : data.items ? [data.items] : []).map((i) => {
    const text = (i.name || '') + ' ' + (i.command || '');
    const keep = KEEP.find((k) => k.re.test(text));
    const impact = keep ? 'Faible' : HEAVY.test(text) ? 'Élevé' : 'Moyen';
    return {
      id: [i.hive, i.kind, i.key].join('|'), name: i.name, command: i.command, hive: i.hive, kind: i.kind, key: i.key,
      enabled: !!i.enabled, admin: i.hive === 'HKLM', impact, note: keep ? keep.note : (i.hive === 'HKLM' ? 'Pour tous les utilisateurs' : ''),
      protected: !!(keep && /Ne pas désactiver/.test(keep.note)),
    };
  });
  return { items, bootSeconds: data.bootMs ? Math.round(data.bootMs / 1000) : null };
}

// Active ou désactive. Les entrées "pour tous les utilisateurs" demandent l'accord administrateur.
async function setEnabled(entry, enabled) {
  if (!entry || !['HKCU', 'HKLM'].includes(entry.hive) || !['Run', 'Run32', 'StartupFolder'].includes(entry.kind)) {
    return { ok: false, error: 'Entrée inconnue' };
  }
  const bytes = (enabled ? '2' : '3') + ',0,0,0,0,0,0,0,0,0,0,0';
  const script =
    "$p='" + entry.hive + ":\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\" + entry.kind + "';" +
    'if(-not (Test-Path -LiteralPath $p)){ New-Item -Path $p -Force | Out-Null };' +
    'New-ItemProperty -LiteralPath $p -Name ' + ps.q(entry.key) + ' -PropertyType Binary -Value ([byte[]](' + bytes + ')) -Force | Out-Null;';
  if (entry.hive === 'HKLM') {
    const res = await ps.elevated(script);
    return { ok: !!res.ok, refused: !!res.refused };
  }
  const res = await ps.run(script);
  return { ok: res.code === 0 };
}

module.exports = { list, setEnabled };
