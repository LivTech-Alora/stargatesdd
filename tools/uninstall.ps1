#Requires -Version 5.1
<#
.SYNOPSIS
  Remove StarGate-SDD operator artifacts for a clean re-test on Windows.

.DESCRIPTION
  Reverses what `stargate-sdd setup` / `init` and indexing create:
  - Target repo `.StarGate-SDD/` (index, manifest, telemetry, translate cache)
  - Target workspace policy `.stargate-sdd.json` (auto-index)
  - Project MCP configs (`.vscode/mcp.json`, `.cursor/mcp.json`, Claude Code `.mcp.json`)
  - Optional global Cursor `%USERPROFILE%\.cursor\mcp.json` and VS Code `%APPDATA%\Code\User\mcp.json`
    (plus timestamped `.bak.*` backups from `init --global`)
  - Optional user config dir `%USERPROFILE%\.stargate-sdd\`
  - Optional active-context dir `%USERPROFILE%\.stargate\` (`active-context.json`, ADR-0041) via -RemoveActiveContext
  - Optional `STARGATE_*` user/machine environment variables (including STARGATE_WORKSPACE_ROOT)
  - Optional npm/npx cache + `npm uninstall -g stargate-sdd` / unlink hints

  Only the `stargate-sdd` MCP server entry is removed from JSON configs; other MCP servers are kept.
  Does NOT delete the StarGate-SDD source checkout itself.
  Does NOT uninstall the VS Code StarGate extension (VSIX) - remove that separately if needed.

  FILE LOCKS: close VS Code/Cursor (or stop StarGate MCP) before wiping indexes, or use
  tools/fresh-start.ps1 -StopMcpProcesses for multi-root Alora tickets.

.PARAMETER TargetRepo
  Indexed / MCP-wired repository root to clean (NOT the StarGate tool checkout unless you intend that).
  Defaults to the current directory.

.PARAMETER RemoveGlobal
  Also clean Cursor and VS Code user-profile MCP configs, their `.bak.*` backups, and `~/.stargate-sdd`.

.PARAMETER RemoveNpxCache
  Also attempt to purge npm/npx cache folders related to `stargate-sdd` and uninstall/unlink the global package if present.

.PARAMETER RemoveActiveContext
  Also remove `%USERPROFILE%\.stargate\` (active-context.json pointer used by global MCP / `stargate-sdd use`).
  Distinct from `~/.stargate-sdd` (RemoveGlobal). Safe for clean re-setup; recreate via setup/use/verify.

.PARAMETER WhatIf
  Preview actions without making changes.

.PARAMETER Force
  Skip the confirmation prompt (still respects -WhatIf).

.EXAMPLE
  # VS Code / Claude Code project target - dry run
  .\tools\uninstall.ps1 -TargetRepo C:\Repos\MyRepo -WhatIf

.EXAMPLE
  # Full clean slate including global MCP entries (VS Code + Cursor)
  .\tools\uninstall.ps1 -TargetRepo C:\Repos\MyRepo -RemoveGlobal -RemoveNpxCache -Force

.EXAMPLE
  # Ticket MCP home + wipe active-context pointer (checkout kept)
  .\tools\uninstall.ps1 -TargetRepo C:\Repo\workspaces\ALORAMVC-XXXX -RemoveGlobal -RemoveActiveContext -Force

.EXAMPLE
  .\node_modules\stargate-sdd\tools\uninstall.ps1 -TargetRepo C:\Repos\MyRepo -RemoveGlobal -Force
#>
[CmdletBinding()]
param(
  [string]$TargetRepo = (Get-Location).Path,
  [switch]$RemoveGlobal,
  [switch]$RemoveNpxCache,
  [switch]$RemoveActiveContext,
  [switch]$WhatIf,
  [switch]$Force
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$McpServerKey = 'stargate-sdd'
$ServerBagKeys = @('servers', 'mcpServers')
$StargateEnvVars = @(
  'STARGATE_WORKSPACE_ROOT',
  'STARGATE_CODE_PROFILE',
  'STARGATE_CODE_LANGUAGES',
  'STARGATE_CODE_ENRICHERS'
)

$script:Removed = [System.Collections.Generic.List[string]]::new()
$script:Skipped = [System.Collections.Generic.List[string]]::new()
$script:Failed = [System.Collections.Generic.List[string]]::new()

function Write-Info([string]$Message) {
  Write-Host $Message
}

function Write-Warn([string]$Message) {
  Write-Host $Message -ForegroundColor Yellow
}

function Test-IsStargateSddPackageRoot {
  param([Parameter(Mandatory = $true)][string]$Path)

  $pkgJson = Join-Path $Path 'package.json'
  if (Test-Path -LiteralPath $pkgJson) {
    try {
      $pkg = Get-Content -LiteralPath $pkgJson -Raw | ConvertFrom-Json
      if ($pkg.name -eq 'stargate-sdd') { return $true }
    }
    catch {
      # Ignore invalid package.json; fall through to CLI probe.
    }
  }

  $cliMain = Join-Path $Path 'dist\adapters\cli\main.js'
  return (Test-Path -LiteralPath $cliMain)
}

function Test-IsInStargateSddToolsFolder {
  param([Parameter(Mandatory = $true)][string]$Path)

  $normalized = $Path.TrimEnd('\', '/')
  if ((Split-Path -Leaf $normalized) -ne 'tools') { return $false }

  $parent = Split-Path -Parent $normalized
  return (Test-IsStargateSddPackageRoot -Path $parent)
}

function Resolve-ToolsFolderTargetRepo {
  param(
    [string]$DefaultTargetRepo,
    [switch]$Force
  )

  $currentDir = (Get-Location).Path
  if (-not (Test-IsInStargateSddToolsFolder -Path $currentDir)) {
    return $DefaultTargetRepo
  }

  Write-Warn ''
  Write-Warn 'WARNING: Target repo defaulted to the StarGate-SDD tools folder, which is likely wrong.'
  Write-Warn "Current directory: $currentDir"
  Write-Warn 'Pass the indexed repository root instead, for example:'
  Write-Warn '  .\uninstall.ps1 -TargetRepo C:\Path\To\Your\Indexed\Repo'
  Write-Warn ''

  if ($Force) {
    Write-Warn 'Proceeding with tools folder because -Force was specified.'
    return $DefaultTargetRepo
  }

  if (-not [Environment]::UserInteractive) {
    Write-Error 'Running from the StarGate-SDD tools folder without -TargetRepo. Re-run with -TargetRepo, or -Force to proceed anyway.'
  }

  try {
    $entered = Read-Host 'You are in the StarGate-SDD tools folder. Enter target repo path (or press Enter to abort)'
  }
  catch {
    Write-Error 'Running from the StarGate-SDD tools folder without -TargetRepo. Re-run with -TargetRepo, or -Force to proceed anyway.'
  }
  if ([string]::IsNullOrWhiteSpace($entered)) {
    Write-Info 'Aborted; no changes made.'
    exit 0
  }

  return $entered
}

function Add-Summary {
  param(
    [ValidateSet('Removed', 'Skipped', 'Failed')]
    [string]$Bucket,
    [string]$Message
  )
  switch ($Bucket) {
    'Removed' { $script:Removed.Add($Message) }
    'Skipped' { $script:Skipped.Add($Message) }
    'Failed'  { $script:Failed.Add($Message) }
  }
}

function Test-ShouldRun([string]$Target, [string]$Action) {
  if ($WhatIf) {
    Write-Info "[WhatIf] Would $Action : $Target"
    Add-Summary -Bucket 'Skipped' -Message "[WhatIf] $Action : $Target"
    return $false
  }
  return $true
}

function Invoke-NodeMcpCleanup {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Path,
    [Parameter(Mandatory = $true)]
    [string]$ServerKey
  )

  $nodeScript = @'
const fs = require('fs');
const filePath = process.argv[2];
const serverKey = process.argv[3];
const bagKeys = ['servers', 'mcpServers'];

function finish(payload, code) {
  process.stdout.write(JSON.stringify(payload));
  process.exit(code);
}

let raw;
try {
  raw = fs.readFileSync(filePath, 'utf8');
  if (raw.charCodeAt(0) === 0xfeff) {
    raw = raw.slice(1);
  }
} catch (err) {
  finish({ status: 'read_error', message: String(err.message || err) }, 3);
}

if (!raw.trim()) {
  finish({ status: 'empty' }, 0);
}

let doc;
try {
  doc = JSON.parse(raw);
} catch (_err) {
  finish({ status: 'invalid_json' }, 4);
}

if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
  finish({ status: 'invalid_json' }, 4);
}

let found = false;
for (const bagKey of bagKeys) {
  const bag = doc[bagKey];
  if (bag && typeof bag === 'object' && !Array.isArray(bag) && Object.prototype.hasOwnProperty.call(bag, serverKey)) {
    delete bag[serverKey];
    found = true;
    if (Object.keys(bag).length === 0) {
      delete doc[bagKey];
    }
  }
}

if (!found) {
  finish({ status: 'not_found' }, 0);
}

const remainingKeys = Object.keys(doc).filter((key) => {
  if (bagKeys.includes(key)) {
    const bag = doc[key];
    return bag && typeof bag === 'object' && !Array.isArray(bag) && Object.keys(bag).length > 0;
  }
  return true;
});

if (remainingKeys.length === 0) {
  finish({ status: 'delete_file' }, 0);
}

// Write UTF-8 without BOM from Node so PowerShell Set-Content cannot leave a BOM-only/corrupt file.
try {
  fs.writeFileSync(filePath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
} catch (err) {
  finish({ status: 'write_error', message: String(err.message || err) }, 5);
}

finish({ status: 'updated' }, 0);
'@

  $tempScript = Join-Path ([System.IO.Path]::GetTempPath()) ("stargate-uninstall-mcp-{0}.js" -f [Guid]::NewGuid().ToString('N'))
  try {
    Set-Content -LiteralPath $tempScript -Value $nodeScript -Encoding UTF8
    $output = & node $tempScript $Path $ServerKey 2>&1
    $nodeExit = if (Test-Path -Path Variable:LASTEXITCODE) { $LASTEXITCODE } else { 0 }
    if ($nodeExit -ne 0) {
      throw "node exited with code $nodeExit`: $output"
    }
    if (-not $output) {
      throw 'node returned no output'
    }
    return ($output | Out-String).Trim() | ConvertFrom-Json
  }
  finally {
    if (Test-Path -LiteralPath $tempScript) {
      Remove-Item -LiteralPath $tempScript -Force -ErrorAction SilentlyContinue
    }
  }
}

function Remove-StargateFromMcpJson {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Path,
    [string]$Label
  )

  if (-not (Test-Path -LiteralPath $Path)) {
    Add-Summary -Bucket 'Skipped' -Message "MCP config not found: $Label ($Path)"
    return
  }

  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Add-Summary -Bucket 'Failed' -Message "Node.js is required to edit MCP JSON safely: $Label ($Path)"
    return
  }

  if ($WhatIf) {
    Write-Info "[WhatIf] Would clean MCP config: $Label ($Path)"
    Add-Summary -Bucket 'Skipped' -Message "[WhatIf] clean MCP config: $Label ($Path)"
    return
  }

  try {
    $result = Invoke-NodeMcpCleanup -Path $Path -ServerKey $McpServerKey
  }
  catch {
    Add-Summary -Bucket 'Failed' -Message "Could not process MCP config: $Label ($Path) - $($_.Exception.Message)"
    return
  }

  switch ($result.status) {
    'not_found' {
      Add-Summary -Bucket 'Skipped' -Message "No `"$McpServerKey`" entry in MCP config: $Label ($Path)"
    }
    'empty' {
      try {
        Remove-Item -LiteralPath $Path -Force
        Add-Summary -Bucket 'Removed' -Message "Deleted empty MCP config: $Label ($Path)"
      }
      catch {
        Add-Summary -Bucket 'Failed' -Message "Could not delete empty MCP config: $Label ($Path) - $($_.Exception.Message)"
      }
    }
    'delete_file' {
      try {
        Remove-Item -LiteralPath $Path -Force
        Add-Summary -Bucket 'Removed' -Message "Deleted MCP config (stargate-only): $Label ($Path)"
      }
      catch {
        Add-Summary -Bucket 'Failed' -Message "Could not delete MCP config: $Label ($Path) - $($_.Exception.Message)"
      }
    }
    'updated' {
      # Node already wrote UTF-8 without BOM; only record success.
      Add-Summary -Bucket 'Removed' -Message "Removed `"$McpServerKey`" from MCP config: $Label ($Path)"
    }
    'write_error' {
      Add-Summary -Bucket 'Failed' -Message "Could not update MCP config: $Label ($Path) - $($result.message)"
    }
    'invalid_json' {
      Add-Summary -Bucket 'Failed' -Message "Invalid JSON in MCP config: $Label ($Path)"
    }
    'read_error' {
      Add-Summary -Bucket 'Failed' -Message "Could not read MCP config: $Label ($Path) - $($result.message)"
    }
    default {
      Add-Summary -Bucket 'Failed' -Message "Unexpected MCP cleanup result for: $Label ($Path)"
    }
  }
}

function Remove-PathSafe {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Path,
    [string]$Description
  )

  if (-not (Test-Path -LiteralPath $Path)) {
    Add-Summary -Bucket 'Skipped' -Message "Not found: $Description ($Path)"
    return
  }

  if (-not (Test-ShouldRun -Target $Path -Action "remove $Description")) { return }

  try {
    Remove-Item -LiteralPath $Path -Recurse -Force
    Add-Summary -Bucket 'Removed' -Message "$Description ($Path)"
  }
  catch {
    Add-Summary -Bucket 'Failed' -Message "Could not remove $Description ($Path)  - $($_.Exception.Message)"
  }
}

function Remove-StargateEnvVar {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Name,
    [ValidateSet('User', 'Machine')]
    [string]$Scope
  )

  $current = [Environment]::GetEnvironmentVariable($Name, $Scope)
  if ([string]::IsNullOrEmpty($current)) {
    Add-Summary -Bucket 'Skipped' -Message "Env var not set ($Scope): $Name"
    return
  }

  $target = "$Scope\$Name=$current"
  if (-not (Test-ShouldRun -Target $target -Action 'clear environment variable')) { return }

  try {
    [Environment]::SetEnvironmentVariable($Name, $null, $Scope)
    Add-Summary -Bucket 'Removed' -Message "Cleared env var ($Scope): $Name (was: $current)"
  }
  catch {
    Add-Summary -Bucket 'Failed' -Message "Could not clear env var ($Scope): $Name  - $($_.Exception.Message)"
  }
}

function Get-NpmCommandPath {
  # Prefer npm.cmd on Windows. Invoking npm.ps1 from a StrictMode script can throw
  # PropertyNotFoundStrict on $MyInvocation.Statement (PowerShell 7+ only).
  $npmCmd = Get-Command -Name 'npm.cmd' -ErrorAction SilentlyContinue
  if ($npmCmd) {
    return $npmCmd.Source
  }

  $npm = Get-Command -Name 'npm' -ErrorAction SilentlyContinue
  if (-not $npm) {
    return $null
  }

  if ($npm.Source -match '\.ps1$') {
    $siblingCmd = [System.IO.Path]::ChangeExtension($npm.Source, '.cmd')
    if (Test-Path -LiteralPath $siblingCmd) {
      return $siblingCmd
    }
  }

  return $npm.Source
}

function Invoke-Npm {
  param(
    [Parameter(Mandatory = $true)]
    [string[]]$NpmArgs
  )

  $npmPath = Get-NpmCommandPath
  if (-not $npmPath) {
    throw 'npm was not found on PATH'
  }

  & $npmPath @NpmArgs
}

function Remove-StargateNpxCache {
  $npmCacheRoot = $null
  try {
    $npmCacheRoot = ((Invoke-Npm -NpmArgs @('config', 'get', 'cache') 2>$null) | Out-String).Trim()
  }
  catch {
    # npm may be missing or unusable; npx cache path below may still work.
  }

  $patterns = @(
    @{ Root = (Join-Path $env:LOCALAPPDATA 'npm-cache\_npx'); Label = 'npx cache' },
    @{ Root = $npmCacheRoot; Label = 'npm cache' }
  )

  foreach ($entry in $patterns) {
    $root = $entry.Root
    if ([string]::IsNullOrWhiteSpace($root) -or -not (Test-Path -LiteralPath $root)) {
      Add-Summary -Bucket 'Skipped' -Message "$($entry.Label) root not found: $root"
      continue
    }

    $hits = @(
      Get-ChildItem -LiteralPath $root -Recurse -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match 'stargate-sdd' }
    )

    if ($hits.Count -eq 0) {
      Add-Summary -Bucket 'Skipped' -Message "No stargate-sdd folders under $($entry.Label): $root"
      continue
    }

    foreach ($hit in $hits) {
      Remove-PathSafe -Path $hit.FullName -Description "$($entry.Label) folder"
    }
  }

  $globalPackage = $null
  try {
    $globalPackage = Invoke-Npm -NpmArgs @('list', '-g', '--depth=0', 'stargate-sdd') 2>$null
  }
  catch {
    # npm may be missing; already reported via cache paths.
  }

  if ($globalPackage -and ($globalPackage | Out-String) -notmatch 'empty') {
    if (Test-ShouldRun -Target 'stargate-sdd (global npm)' -Action 'npm uninstall -g stargate-sdd') {
      try {
        Invoke-Npm -NpmArgs @('uninstall', '-g', 'stargate-sdd') 2>&1 | Out-Null
        $npmExit = if (Test-Path -Path Variable:LASTEXITCODE) { $LASTEXITCODE } else { 1 }
        if ($npmExit -eq 0) {
          Add-Summary -Bucket 'Removed' -Message 'Global npm package: stargate-sdd'
        }
        else {
          Add-Summary -Bucket 'Failed' -Message 'npm uninstall -g stargate-sdd failed (non-zero exit code)'
        }
      }
      catch {
        Add-Summary -Bucket 'Failed' -Message "npm uninstall -g stargate-sdd  - $($_.Exception.Message)"
      }
    }
  }
  else {
    Add-Summary -Bucket 'Skipped' -Message 'Global npm package stargate-sdd not installed'
  }

  # Linked global installs (npm link) may still leave a bin; hint only - do not delete source checkout.
  try {
    $linked = Invoke-Npm -NpmArgs @('ls', '-g', '--depth=0', '--link=true', 'stargate-sdd') 2>$null
    if ($linked -and $linked -match 'stargate-sdd') {
      Add-Summary -Bucket 'Skipped' -Message 'Global npm link detected for stargate-sdd. To unlink without deleting source: npm unlink -g stargate-sdd'
    }
  }
  catch {
    # ignore
  }
}

function Get-VscodeUserMcpPath {
  if ($env:APPDATA) {
    return (Join-Path $env:APPDATA 'Code\User\mcp.json')
  }
  return (Join-Path $env:USERPROFILE 'AppData\Roaming\Code\User\mcp.json')
}

function Confirm-DestructiveRun {
  if ($WhatIf -or $Force) { return $true }
  if (-not [Environment]::UserInteractive) {
    Write-Error 'Refusing to run without -Force in a non-interactive session. Re-run with -Force or -WhatIf.'
  }

  Write-Info ''
  Write-Info 'This will remove StarGate-SDD artifacts from the paths listed above.'
  Write-Info 'Other MCP servers in the same JSON files will be preserved.'
  Write-Info ''
  $answer = Read-Host 'Continue? [y/N]'
  return ($answer -match '^(y|yes)$')
}

# --- Main ---

if (-not $PSBoundParameters.ContainsKey('TargetRepo')) {
  $TargetRepo = Resolve-ToolsFolderTargetRepo -DefaultTargetRepo $TargetRepo -Force:$Force
}

try {
  $TargetRepo = (Resolve-Path -LiteralPath $TargetRepo).Path
}
catch {
  Write-Error "Target repo path does not exist: $TargetRepo"
}

Write-Info 'StarGate-SDD clean-slate uninstall'
Write-Info "Target repo: $TargetRepo"
Write-Info "RemoveGlobal: $RemoveGlobal"
Write-Info "RemoveNpxCache: $RemoveNpxCache"
Write-Info "RemoveActiveContext: $RemoveActiveContext"
Write-Info "WhatIf: $WhatIf"
Write-Info ''

$mcpTargets = @(
  @{ Path = (Join-Path $TargetRepo '.vscode\mcp.json'); Label = 'VS Code project' },
  @{ Path = (Join-Path $TargetRepo '.cursor\mcp.json'); Label = 'Cursor project' },
  @{ Path = (Join-Path $TargetRepo '.mcp.json'); Label = 'Claude Code project' }
)

$vscodeGlobalMcp = Get-VscodeUserMcpPath
$cursorGlobalMcp = Join-Path $env:USERPROFILE '.cursor\mcp.json'

if ($RemoveGlobal) {
  $mcpTargets += @{ Path = $cursorGlobalMcp; Label = 'Cursor user profile (--global)' }
  $mcpTargets += @{ Path = $vscodeGlobalMcp; Label = 'VS Code user profile (--global)' }
}

Write-Info 'Planned actions:'
Write-Info "  - Remove index dir: $(Join-Path $TargetRepo '.StarGate-SDD')"
Write-Info "  - Remove workspace policy: $(Join-Path $TargetRepo '.stargate-sdd.json')"
foreach ($target in $mcpTargets) {
  Write-Info "  - Clean MCP config: $($target.Label) -> $($target.Path)"
}
if ($RemoveGlobal) {
  Write-Info "  - Remove Cursor MCP backups: $(Join-Path $env:USERPROFILE '.cursor\mcp.json.bak.*')"
  Write-Info "  - Remove VS Code MCP backups: $($vscodeGlobalMcp).bak.*"
  Write-Info "  - Remove user config dir: $(Join-Path $env:USERPROFILE '.stargate-sdd')"
}
Write-Info '  - Clear STARGATE_* user environment variables (if set)'
Write-Info '  - Clear STARGATE_* machine environment variables (if set; may require elevation)'
if ($RemoveNpxCache) {
  Write-Info '  - Purge npm/npx cache entries for stargate-sdd (and global uninstall/unlink if present)'
}
if ($RemoveActiveContext) {
  Write-Info "  - Remove active-context dir: $(Join-Path $env:USERPROFILE '.stargate')"
}
Write-Info '  - Does NOT delete the StarGate-SDD source checkout'
Write-Info '  - Does NOT uninstall the VS Code StarGate extension (VSIX)'
Write-Info '  - Tip: close VS Code/Cursor or use fresh-start.ps1 -StopMcpProcesses if index.sqlite is locked'
Write-Info ''

if (-not (Confirm-DestructiveRun)) {
  Write-Info 'Aborted; no changes made.'
  exit 0
}

$indexDir = Join-Path $TargetRepo '.StarGate-SDD'
Remove-PathSafe -Path $indexDir -Description 'StarGate index directory (.StarGate-SDD)'

$policyFile = Join-Path $TargetRepo '.stargate-sdd.json'
Remove-PathSafe -Path $policyFile -Description 'Workspace auto-index policy (.stargate-sdd.json)'

foreach ($target in $mcpTargets) {
  Remove-StargateFromMcpJson -Path $target.Path -Label $target.Label
}

if ($RemoveGlobal) {
  $backupPatterns = @(
    @{ Pattern = (Join-Path $env:USERPROFILE '.cursor\mcp.json.bak.*'); Label = 'Cursor MCP backup' },
    @{ Pattern = ($vscodeGlobalMcp + '.bak.*'); Label = 'VS Code MCP backup' }
  )
  foreach ($entry in $backupPatterns) {
    $backups = @(Get-ChildItem -Path $entry.Pattern -File -ErrorAction SilentlyContinue)
    if ($backups.Count -eq 0) {
      Add-Summary -Bucket 'Skipped' -Message "No $($entry.Label)s: $($entry.Pattern)"
    }
    else {
      foreach ($backup in $backups) {
        Remove-PathSafe -Path $backup.FullName -Description $entry.Label
      }
    }
  }

  $userConfigDir = Join-Path $env:USERPROFILE '.stargate-sdd'
  Remove-PathSafe -Path $userConfigDir -Description 'StarGate user config directory (~/.stargate-sdd)'
}

foreach ($varName in $StargateEnvVars) {
  Remove-StargateEnvVar -Name $varName -Scope 'User'
  Remove-StargateEnvVar -Name $varName -Scope 'Machine'
}

if ($RemoveNpxCache) {
  Remove-StargateNpxCache
}

if ($RemoveActiveContext) {
  $activeContextDir = Join-Path $env:USERPROFILE '.stargate'
  Remove-PathSafe -Path $activeContextDir -Description 'StarGate active-context directory (~/.stargate)'
}

Write-Info ''
Write-Info '=== Summary ==='
Write-Info "Removed ($($script:Removed.Count)):"
if ($script:Removed.Count -eq 0) {
  Write-Info '  (none)'
}
else {
  foreach ($line in $script:Removed) { Write-Info "  - $line" }
}

Write-Info ''
Write-Info "Skipped ($($script:Skipped.Count)):"
if ($script:Skipped.Count -eq 0) {
  Write-Info '  (none)'
}
else {
  foreach ($line in $script:Skipped) { Write-Info "  - $line" }
}

if ($script:Failed.Count -gt 0) {
  Write-Info ''
  Write-Info "Failed ($($script:Failed.Count)):"
  foreach ($line in $script:Failed) { Write-Info "  - $line" }
  exit 1
}

Write-Info ''
Write-Info 'Done. Reload your MCP client (VS Code: Developer: Reload Window; Cursor: restart MCP or reload window).'
if ($WhatIf) {
  Write-Info 'No files were changed (-WhatIf).'
}

exit 0
