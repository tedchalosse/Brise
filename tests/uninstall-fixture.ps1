$ErrorActionPreference='Stop'
$root=Join-Path $env:LOCALAPPDATA 'Programs\Breathe QA Fixture'
New-Item -ItemType Directory -Force -Path $root | Out-Null
Remove-Item (Join-Path $root 'started.txt') -ErrorAction SilentlyContinue
$src=@'
using System;
using System.IO;
using System.Windows.Forms;
class QA {
  [STAThread] static void Main() {
    // Benign fixture: only writes a marker in its own CI directory; never uninstalls anything.
    File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"started.txt"),"Breathe fixture launched");
    try { using(var form=new Form()) {
      form.Text="Breathe QA - harmless fixture";form.Width=420;form.Height=160;
      var timer=new System.Windows.Forms.Timer();timer.Interval=2500;
      timer.Tick+=(s,e)=>{timer.Stop();form.Close();};
      form.Shown+=(s,e)=>timer.Start();
      Application.Run(form);
    } } catch(Exception) { System.Threading.Thread.Sleep(2500); }
  }
}
'@
Add-Type -TypeDefinition $src -ReferencedAssemblies System.Windows.Forms,System.Drawing -OutputAssembly (Join-Path $root 'unins000.exe') -OutputType WindowsApplication
Write-Output "BREATHE_FIXTURE_DIR=$root"

$orphanKey=[Guid]::NewGuid().ToString()
$neighborKey=[Guid]::NewGuid().ToString()
$name="Breathe QA Orphan $($orphanKey.Substring(0,8))"
$neighborName="Breathe QA Neighbor $($neighborKey.Substring(0,8))"
$folder=Join-Path $env:LOCALAPPDATA "Programs\$name"
$neighborFolder=Join-Path $env:LOCALAPPDATA "Programs\$neighborName"
if((Test-Path -LiteralPath $folder) -or (Test-Path -LiteralPath $neighborFolder)){throw 'Fixture folders need to be absent'}
$base='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
if(-not (Test-Path -LiteralPath $base)) { $p=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Software\Microsoft\Windows\CurrentVersion\Uninstall'); $p.Dispose() }
foreach($x in @(@{key=$orphanKey;name=$name;folder=$folder},@{key=$neighborKey;name=$neighborName;folder=$neighborFolder})){
 $k=Join-Path $base $x.key
 if(Test-Path -LiteralPath $k){throw 'Fixture key exists'}
 New-Item -Path $k -ErrorAction Stop | Out-Null
 New-ItemProperty -LiteralPath $k -Name DisplayName -Value "$($x.name) 0.1.13-beta.2" -PropertyType String | Out-Null
 New-ItemProperty -LiteralPath $k -Name Publisher -Value 'Breathe QA' -PropertyType String | Out-Null
 New-ItemProperty -LiteralPath $k -Name UninstallString -Value ('"'+(Join-Path $x.folder "Uninstall $($x.name).exe")+'" /currentuser') -PropertyType String | Out-Null
}
Write-Output "BREATHE_ORPHAN_KEY=$orphanKey"
Write-Output "BREATHE_NEIGHBOR_KEY=$neighborKey"
Write-Output "BREATHE_ORPHAN_NAME=$name"
Write-Output "BREATHE_ORPHAN_FOLDER=$folder"
