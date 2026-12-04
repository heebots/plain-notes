param(
    [string]$OutputDirectory = (Join-Path (Split-Path -Parent $PSScriptRoot) 'dist'),
    [string]$NodeArchive
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'windows-payload.ps1')
$source = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -LiteralPath (Join-Path $source '.node-version') -Raw).Trim()
$package = Get-Content -LiteralPath (Join-Path $source 'package.json') -Raw | ConvertFrom-Json
$expected = 'e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f'
$filename = "node-v$version-win-x64.zip"
$build = Join-Path ([IO.Path]::GetTempPath()) ('plain-notes-build-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $build | Out-Null
try {
    if (-not $NodeArchive) {
        $NodeArchive = Join-Path $build $filename
        Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/v$version/$filename" -OutFile $NodeArchive
    }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $NodeArchive).Hash -ine $expected) { throw 'Node.js archive checksum mismatch.' }
    $nodeFolder = Join-Path $build 'node'
    Expand-Archive -LiteralPath $NodeArchive -DestinationPath $nodeFolder
    $distribution = Join-Path $nodeFolder "node-v$version-win-x64"
    $stage = Join-Path $build 'Plain Notes'
    $runtime = Join-Path $stage 'runtime'
    New-Item -ItemType Directory -Path $runtime -Force | Out-Null
    foreach ($name in @('node.exe','LICENSE')) {
        Copy-Item -LiteralPath (Join-Path $distribution $name) -Destination $runtime
    }
    foreach ($name in (Get-PlainNotesWindowsPayload)) {
        Copy-Item -LiteralPath (Join-Path $source $name) -Destination $stage -Recurse
    }
    # Development and verification tools stay in the repository, not in the user download.
    $developmentOnly = @(
        'scripts\check.mjs', 'scripts\check-dependencies.mjs', 'scripts\check-cloud-vault.mjs', 'scripts\site.mjs', 'scripts\build-windows.ps1', 'scripts\inno-sign.ps1', 'scripts\build-android-assets.mjs'
    )
    foreach ($name in $developmentOnly) {
        $path = Join-Path $stage $name
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
    }
    $unexpected = Get-ChildItem -LiteralPath $stage -Recurse -Force | Where-Object {
        $_.Name -match '^(\.git|\.env(?:\..+)?|node_modules|vault|settings\.json)$' -or
        $_.Extension -match '^\.(pfx|p12|key|pem|log|tmp)$'
    }
    if ($unexpected) { throw 'The package includes development, private, or credential-like files.' }
    New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
    $zip = Join-Path $OutputDirectory ("Plain-Notes-" + $package.version + "-Windows-x64.zip")
    Compress-Archive -LiteralPath $stage -DestinationPath $zip -CompressionLevel Optimal -Force
    $outputs = @($zip)
    # Windows installer (Inno Setup). Signs Setup and the uninstaller when a certificate is provided.
    $iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if ($iscc) {
        $arguments = @("/DAppVersion=$($package.version)", "/DSourceDir=$stage", "/O$OutputDirectory")
        if ($env:WINDOWS_CERTIFICATE_PATH -and $env:WINDOWS_CERTIFICATE_PASSWORD) {
            $signtool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin" -Recurse -Filter signtool.exe | Where-Object { $_.FullName -match '\\x64\\' } | Select-Object -Last 1
            if (-not $signtool) { throw 'signtool.exe was not found.' }
            $arguments += '/DSignTool'
            $arguments += "/Ssigntool=`"$($signtool.FullName)`" sign /fd sha256 /tr http://timestamp.digicert.com /td sha256 /f `"$env:WINDOWS_CERTIFICATE_PATH`" /p `"$env:WINDOWS_CERTIFICATE_PASSWORD`" `$f"
        } elseif ($env:PN_SIGN_MODE -in @('capture', 'apply')) {
            # Release workflow with SignPath: see scripts/inno-sign.ps1.
            $helper = Join-Path $source 'scripts\inno-sign.ps1'
            $arguments += '/DSignTool'
            $arguments += "/Ssigntool=powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$helper`" -Mode $env:PN_SIGN_MODE -File `$f"
        }
        & $iscc @arguments (Join-Path $source 'installer\PlainNotes.iss')
        if ($LASTEXITCODE -ne 0) { throw 'Inno Setup failed.' }
        $outputs += Join-Path $OutputDirectory ("Plain-Notes-Setup-" + $package.version + "-x64.exe")
    } else {
        Write-Warning 'Inno Setup 6 is not installed; skipping the installer. Install it with: choco install innosetup'
    }
    foreach ($file in $outputs) {
        $checksum = (Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash.ToLowerInvariant()
        "$checksum  $(Split-Path -Leaf $file)" | Set-Content -LiteralPath ($file + '.sha256') -Encoding Ascii
        Write-Output (Resolve-Path -LiteralPath $file).ProviderPath
    }
} finally {
    $resolved = (Resolve-Path -LiteralPath $build).ProviderPath
    if ((Split-Path -Parent $resolved) -ieq ([IO.Path]::GetTempPath().TrimEnd('\')) -and (Split-Path -Leaf $resolved).StartsWith('plain-notes-build-')) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}

