# Fabrique l'APK de l'appli « Mon potager ».
#   powershell -ExecutionPolicy Bypass -File appli\construire.ps1
#
# La protection anti-rançongiciel de Windows (accès contrôlé aux dossiers) empêche Java d'écrire dans Documents :
# on construit donc dans une copie hors de Documents (%LOCALAPPDATA%\MonPotager\appli), puis l'APK est recopié
# dans appli\apk\. Java 21 ou 25 fait tourner Gradle 9.1 ; le SDK est celui d'Android Studio.
$ErrorActionPreference = 'Stop'
$appli = $PSScriptRoot
$copie = Join-Path $env:LOCALAPPDATA 'MonPotager\appli'
# Premier Java trouvé : celui du premier poste, sinon celui déjà réglé sur la machine (JAVA_HOME ; 21 ou plus).
$java = @('C:\Program Files\Eclipse Adoptium\jdk-25.0.5.8-hotspot', $env:JAVA_HOME) | Where-Object { $_ -and (Test-Path (Join-Path $_ 'bin\java.exe')) } | Select-Object -First 1
if (-not $java) { throw 'Java introuvable : installer un JDK 21 ou plus et régler JAVA_HOME.' }
$env:JAVA_HOME = $java
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'

Write-Host '1. Code commun du site et fichiers de l''appli'
Push-Location $appli
if (-not (Test-Path 'node_modules\@capacitor\cli')) { npm.cmd ci --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { throw 'Installation de Capacitor impossible.' } }
node preparer.mjs
if ($LASTEXITCODE -ne 0) { throw 'Préparation impossible.' }
npx.cmd cap sync android
if ($LASTEXITCODE -ne 0) { throw 'Synchronisation Capacitor impossible.' }
Pop-Location

Write-Host "2. Copie de travail : $copie"
# /MIR : copie identique ; on garde les caches de construction de la copie (.gradle, build) pour aller plus vite.
robocopy $appli $copie /MIR /NFL /NDL /NJH /NJS /NP /XD .gradle build apk /XF *.apk | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copie impossible (robocopy $LASTEXITCODE)" }

Write-Host '3. Construction (la première fois, téléchargement des composants Android : quelques minutes)'
Push-Location (Join-Path $copie 'android')
.\gradlew.bat assembleDebug --console=plain
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { throw "La construction a échoué (code $code)." }

$apk = Join-Path $copie 'android\app\build\outputs\apk\debug\app-debug.apk'
New-Item -ItemType Directory -Force (Join-Path $appli 'apk') | Out-Null
$sortie = Join-Path $appli 'apk\mon-potager.apk'
Copy-Item $apk $sortie -Force
Write-Host ("APK prêt : {0} ({1:N1} Mo)" -f $sortie, ((Get-Item $sortie).Length / 1MB))
