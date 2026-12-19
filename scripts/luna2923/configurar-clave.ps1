# Luna 2.9.2.3-B — guarda la clave de OpenAI del LABORATORIO de forma segura.
#
#   powershell -ExecutionPolicy Bypass -File scripts\luna2923\configurar-clave.ps1           guarda la clave
#   powershell -ExecutionPolicy Bypass -File scripts\luna2923\configurar-clave.ps1 -Borrar   la elimina
#
# - Se escribe en la consola SIN que se vea (Read-Host -AsSecureString): no queda en el chat, ni en el
#   historial de comandos, ni en el código.
# - Va a scripts\luna2923\laboratorio.env, que .gitignore ignora (se comprueba ANTES y DESPUÉS de escribir).
# - Permisos del archivo: solo tu usuario de Windows.
# - Nunca se imprime, ni entera ni en parte. Solo la leen los scripts de scripts/luna2923.
# - No toca los secretos de producción (Supabase), ni el gateway, ni otra aplicación.
param([switch]$Borrar)
$ErrorActionPreference = 'Stop'
$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$relativo = 'scripts/luna2923/laboratorio.env'
$archivo = Join-Path $raiz $relativo
Set-Location $raiz

if ($Borrar) {
  if (Test-Path $archivo) { Remove-Item $archivo -Force; Write-Host 'Clave del laboratorio eliminada.' } else { Write-Host 'No había clave del laboratorio.' }
  exit 0
}

git check-ignore -q -- $relativo
if ($LASTEXITCODE -ne 0) { throw "$relativo NO está ignorado por git: no se escribe nada." }

$seguro = Read-Host -AsSecureString 'Pega la clave de API de OpenAI del laboratorio (no se verá) y presiona Enter'
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)
try { $clave = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim() } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
# En Windows PowerShell 5.1, Ctrl+V en un campo oculto mete UN carácter de control (0x16) en vez del texto copiado.
# Solo en ese caso se toma lo que la persona quiso pegar; después se vacía el portapapeles.
if ($clave.Length -ge 1 -and $clave.Trim([char]0x16) -eq '') {
  $clave = ([string](Get-Clipboard -Raw)).Trim()
  Set-Clipboard -Value ' '
}
if ($clave -notmatch '^sk-[A-Za-z0-9_\-]{20,}$') { $clave = $null; throw 'Eso no parece una clave de API de OpenAI (empieza con sk-). NO SE GUARDÓ NADA. Copia la clave otra vez y vuelve a correr este script.' }

[IO.File]::WriteAllText($archivo, "OPENAI_API_KEY=$clave`n", (New-Object Text.UTF8Encoding $false))
$clave = $null
try { icacls $archivo /inheritance:r /grant:r "$($env:USERDOMAIN)\$($env:USERNAME):(R,W)" | Out-Null } catch { Write-Warning 'No se pudieron restringir los permisos del archivo (sigue ignorado por git).' }

git check-ignore -q -- $relativo
if ($LASTEXITCODE -ne 0) { Remove-Item $archivo -Force; throw 'El archivo no quedó ignorado por git: se borró por seguridad.' }

Write-Host 'Listo: clave guardada en scripts\luna2923\laboratorio.env (ignorado por git; solo tu usuario puede leerlo).'
Write-Host 'Siguiente paso (lo corre Claude): node scripts/luna2923/examen100.mjs --verificar-acceso'
