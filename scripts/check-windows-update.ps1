# Installs the last released Nimbus, leaves one of its helpers running, then updates it with the installer
# just built. Nothing is published unless this works (release.yml).
param([string]$Old, [string]$New, [string]$Version)
$ErrorActionPreference = 'Stop'

function Install([string]$file) {
  $p = Start-Process $file -ArgumentList '/S' -PassThru
  $null = $p.Handle # or ExitCode stays empty
  if (-not $p.WaitForExit(300000)) { Stop-Process -Id $p.Id -Force; throw "$file did not finish: it is probably showing a message." }
  if ($p.ExitCode -ne 0) { throw "$file ended with code $($p.ExitCode)." }
}
function Entry { Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Nimbus*' } }

Install $Old
$uninstall = (Entry).UninstallString
if (-not $uninstall) { throw 'The old version did not install.' }
$dir = Split-Path ([regex]::Match($uninstall, '"([^"]+)"').Groups[1].Value)
Write-Host "Installed $((Entry).DisplayVersion) in $dir"

# One helper, as Antigravity and the scheduled runner leave behind
$env:ELECTRON_RUN_AS_NODE = '1'
$helper = Start-Process "$dir\Nimbus.exe" -ArgumentList '-e', '"setInterval(()=>{},1000)"' -PassThru
Remove-Item Env:ELECTRON_RUN_AS_NODE
Start-Sleep 3
if ($helper.HasExited) { throw 'The helper did not start, so this would test nothing.' }

Install $New
if (-not $helper.WaitForExit(1000)) { throw 'The old helper is still running.' }
$got = (Get-Content "$dir\resources\app\package.json" -Raw | ConvertFrom-Json).version
if ($got -ne $Version) { throw "Expected $Version after the update, found $got." }
foreach ($file in 'Nimbus.exe', 'icudtl.dat', 'resources\app\dist-node\electron\main.js') { if (-not (Test-Path "$dir\$file")) { throw "$file is missing after the update." } }
if (@(Entry).Count -ne 1 -or (Entry).DisplayVersion -ne $Version -or -not (Entry).UninstallString) { throw 'Installed apps does not list the new version.' }
Write-Host "Updated to $got with a helper running."

# And it still uninstalls
$exe = [regex]::Match((Entry).UninstallString, '"([^"]+)"').Groups[1].Value
Start-Process $exe -ArgumentList '/S', '/currentuser' -Wait
for ($i = 0; $i -lt 60 -and (Test-Path "$dir\Nimbus.exe"); $i++) { Start-Sleep 1 }
if (Test-Path "$dir\Nimbus.exe") { throw 'Nimbus did not uninstall.' }
Write-Host 'Uninstalled.'
