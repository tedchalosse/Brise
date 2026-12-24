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
