# Respaldo de Lexara en la carpeta sincronizada con SharePoint (Administracion Lexara - Documentos \ Intereses \ sergio).
# Uso:  powershell -ExecutionPolicy Bypass -File respaldo-lexara.ps1            (codigo + paquetes + notas)
#       powershell -ExecutionPolicy Bypass -File respaldo-lexara.ps1 -ConConversaciones   (ademas, las conversaciones con Claude comprimidas; pesa mas)
# Es seguro repetirlo: reemplaza lo anterior. No borra nada de los proyectos.
param([switch]$ConConversaciones)
$ErrorActionPreference = 'Stop'
$raiz    = 'D:\OneDrive\md abogados sas\Administracion Lexara - Documentos\Intereses\sergio'
$dest    = "$raiz\Respaldo Lexara"
$proy    = 'C:\Users\USER\lexara-gestion-procesos'
$pagina  = 'C:\Users\USER\pagina-lexara'
$excel   = 'C:\Users\USER\Documents\Creacion de Excel'
$claude  = 'C:\Users\USER\.claude\projects'
$memoria = "$claude\C--Users-USER-lexara-gestion-procesos\memory"
if(-not (Test-Path $raiz)){ throw 'No encuentro la carpeta sincronizada de OneDrive (Administracion Lexara - Documentos\Intereses\sergio). Revise que OneDrive este abierto.' }
New-Item -ItemType Directory -Force "$dest\codigo", "$dest\paquetes-cpanel", "$dest\notas-claude", "$dest\sin-git", "$dest\otros-proyectos" | Out-Null

# Guarda un repositorio de git (todo su historial) en UN archivo; sirve aunque GitHub no estuviera
function Respaldar-Repo($ruta, $archivo){
  if(-not (Test-Path "$ruta\.git")){ return '' }
  $ErrorActionPreference = 'Continue'   # git escribe sus avisos normales por el canal de errores; se revisa el codigo de salida
  git -C $ruta bundle create $archivo --all 2>&1 | Out-Null
  if($LASTEXITCODE -ne 0){ $ErrorActionPreference = 'Stop'; throw "No se pudo guardar el codigo de $ruta" }
  git -C $ruta bundle verify $archivo 2>&1 | Out-Null
  if($LASTEXITCODE -ne 0){ $ErrorActionPreference = 'Stop'; throw "El archivo de $ruta no paso la verificacion" }
  $c = (git -C $ruta rev-parse --short HEAD 2>&1 | Out-String).Trim()
  $ErrorActionPreference = 'Stop'
  return $c
}

# 1) Portal de gestion de procesos (el principal) y los otros dos proyectos
$commit = Respaldar-Repo $proy "$dest\codigo\lexara-gestion-procesos.bundle"
[void](Respaldar-Repo $pagina "$dest\otros-proyectos\pagina-lexara.bundle")
[void](Respaldar-Repo $excel "$dest\otros-proyectos\creacion-de-excel.bundle")
# «Creacion de Excel» no esta en GitHub: ademas se copia tal cual (sin node_modules)
if(Test-Path $excel){ robocopy $excel "$dest\otros-proyectos\Creacion de Excel" /MIR /XD node_modules .git /NFL /NDL /NJH /NJS /NP | Out-Null }
Copy-Item "$proy\respaldo-lexara.ps1", "$proy\LEEME-RESPALDO.txt" $dest -Force -ErrorAction SilentlyContinue

# 2) Paquetes de cPanel: el mas reciente de cada familia (los demas se pueden volver a armar)
$familias = 'lexara-app-cpanel-*', 'lexara-al-dia-completo-*', 'portal-clientes-cpanel-*', 'robot-tutelas-cpanel-*', 'respaldo-tutelas-cpanel*', 'links-cpanel*', 'rama-planb-netlify-*'
foreach($f in $familias){
  $z = Get-ChildItem $proy -Filter "$f.zip" -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if($z){ Copy-Item $z.FullName "$dest\paquetes-cpanel\$($z.Name)" -Force }
}

# 3) Lo que no esta en git (carpetas sueltas y archivos de trabajo)
foreach($d in 'qr', 'links-cpanel'){ if(Test-Path "$proy\$d"){ robocopy "$proy\$d" "$dest\sin-git\$d" /MIR /NFL /NDL /NJH /NJS /NP | Out-Null } }
Copy-Item "$proy\test-conexion.php" "$dest\sin-git\" -Force -ErrorAction SilentlyContinue

# 4) Las notas de Claude sobre el proyecto (lo que recuerda de sus reglas y decisiones)
if(Test-Path $memoria){ robocopy $memoria "$dest\notas-claude\memory" /MIR /NFL /NDL /NJH /NJS /NP | Out-Null }

# 5) Opcional: las conversaciones con Claude de estos proyectos (pesan mucho: se comprimen, una por proyecto)
if($ConConversaciones){
  foreach($carpeta in Get-ChildItem $claude -Directory | Where-Object { $_.Name -match 'lexara|Creacion-de-Excel' }){
    $lista = Get-ChildItem $carpeta.FullName -Filter *.jsonl -File -ErrorAction SilentlyContinue
    if($lista){
      $zip = "$dest\notas-claude\conversaciones-$($carpeta.Name).zip"
      if(Test-Path $zip){ Remove-Item $zip -Force }
      Compress-Archive -Path $lista.FullName -DestinationPath $zip -CompressionLevel Optimal
    }
  }
}
Set-Content "$dest\ULTIMO-RESPALDO.txt" ("Ultimo respaldo: " + (Get-Date -Format 'yyyy-MM-dd HH:mm') + " | commit " + $commit) -Encoding UTF8
Write-Output ("Respaldo listo en: " + $dest)
