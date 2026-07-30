#Requires -Version 5.1
<#
  MOVED — source of truth is tools/uninstall.ps1 (shipped in the npm package).

  This wrapper forwards to the repo copy for backward compatibility with older docs links.
#>
$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$scriptPath = Join-Path $repoRoot 'tools\uninstall.ps1'

if (-not (Test-Path -LiteralPath $scriptPath)) {
  Write-Error @"
StarGate uninstall script not found at: $scriptPath

Use tools/uninstall.ps1 from a repo checkout or:
  node_modules\stargate-sdd\tools\uninstall.ps1
"@
}

& $scriptPath @PSBoundParameters
