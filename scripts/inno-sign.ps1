# Inno Setup "SignTool" used by the release workflow to sign the uninstaller through SignPath.
# Inno writes the uninstaller during compilation and hands it to SignTool, so signing it with a
# remote service takes two compiles:
#   capture: copy each file Inno wants signed to $env:PN_SIGN_CAPTURE as <sha256>.exe (unsigned).
#   apply:   replace each file with its signed copy from $env:PN_SIGN_SIGNED when one exists.
# The uninstaller is identical between compiles, so its signed copy matches by hash; Setup itself
# differs and is signed afterwards as a whole.
param(
    [Parameter(Mandatory)][ValidateSet('capture', 'apply')][string]$Mode,
    [Parameter(Mandatory)][string]$File
)
$ErrorActionPreference = 'Stop'
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $File).Hash.ToLowerInvariant()
if ($Mode -eq 'capture') {
    New-Item -ItemType Directory -Path $env:PN_SIGN_CAPTURE -Force | Out-Null
    Copy-Item -LiteralPath $File -Destination (Join-Path $env:PN_SIGN_CAPTURE "$hash.exe") -Force
    exit 0
}
$signed = Get-ChildItem -LiteralPath $env:PN_SIGN_SIGNED -Recurse -Filter "$hash.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($signed) {
    if ((Get-AuthenticodeSignature -LiteralPath $signed.FullName).Status -ne 'Valid') { throw "The signed copy of $hash is not validly signed." }
    Copy-Item -LiteralPath $signed.FullName -Destination $File -Force
    Add-Content -LiteralPath (Join-Path $env:PN_SIGN_SIGNED 'applied.txt') -Value $hash
}
exit 0
