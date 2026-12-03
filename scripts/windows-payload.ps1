function Get-PlainNotesWindowsPayload {
    Get-Content -LiteralPath (Join-Path $PSScriptRoot 'windows-payload.json') -Raw | ConvertFrom-Json
}
