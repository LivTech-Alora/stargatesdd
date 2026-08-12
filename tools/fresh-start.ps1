#Requires -Version 5.1
<#
.SYNOPSIS
  Fresh-start wipe for StarGate-SDD multi-root installs (MCP cleanup + index wipe).

.DESCRIPTION
  Operator helper for a clean re-install after a bad or stale multi-root setup.

  1. Discovers index roots from a ticket `.code-workspace` and/or MCP env
     (`STARGATE_WORKSPACE_ROOT`, `STARGATE_EXTRA_ROOTS` / `EXTRA_ROOTS` in
     ticket `.mcp.json` / `.vscode/mcp.json`).
  2. Runs `tools/uninstall.ps1` against the MCP home (ticket folder) so project
     MCP entries and related artifacts are cleaned.
  3. Deletes `<root>/.StarGate-SDD` (and optional `.stargate-sdd.json`) under
     every discovered index root so SQLite indexes are gone before re-bootstrap.

  ORDER / FILE LOCKS
  A live StarGate MCP (node) keeps `index.sqlite` open, so wipe of
  `<root>\.StarGate-SDD` can fail with a file lock. When -StopMcpProcesses is
  passed, this script stops matching node MCP processes FIRST, then runs
  uninstall, then wipes index roots (and retries failed deletes after a
  second stop if needed). Close the VS Code/Cursor window that hosts MCP, or
  pass -StopMcpProcesses with -Force.

  SAFETY
  - Dry-run (WhatIf) by default. Destructive deletes require -Force.
  - Killing MCP node processes also requires -StopMcpProcesses (never implicit).
  - Never deletes outside the discovered/explicit root list.
  - Never deletes a StarGate-SDD source checkout; only its `.StarGate-SDD`
    index dir if that path appears in the root list.
  - Paths must resolve to an absolute path (drive letter or UNC).
  - Does NOT uninstall the VS Code StarGate extension (VSIX).

  NEXT STEPS (after a real wipe with -Force)
  Follow docs/guides/install-from-scratch.md:
    cd <StarGate-SDD checkout>
    npm ci
    npm run build
    node dist/adapters/cli/main.js doctor
    node dist/adapters/cli/main.js setup --workspace <path-to.code-workspace> --target <alora-plus> --local
    # or: node dist/adapters/cli/main.js bootstrap --workspace <path-to.code-workspace>
  Then Reload Window, new chat, discover -> index -> search smoke.
  Prefer node dist/... over npm run cli -- ... when passing --workspace (npm owns that flag).

.PARAMETER WorkspacePath
  Path to a VS Code/Cursor `.code-workspace` file. Folder entries are resolved
  relative to that file's directory. Default: none (use -McpJsonPath / -ExtraRoots /
  -WorkspaceRoot instead). Typical Alora ticket:
    R:\workspaces\ALORAMVC-37165\ALORAMVC-37165.code-workspace

.PARAMETER McpJsonPath
  Optional path to a Claude Code `.mcp.json` or VS Code `.vscode/mcp.json`.
  If omitted and -WorkspacePath is set, reads both
  `<ticket>\.mcp.json` and `<ticket>\.vscode\mcp.json`.

.PARAMETER WorkspaceRoot
  Optional primary index root (overrides / supplements MCP STARGATE_WORKSPACE_ROOT).

.PARAMETER ExtraRoots
  Optional companion roots (string array or comma-separated). Merged with MCP
  STARGATE_EXTRA_ROOTS / EXTRA_ROOTS and workspace folders.

.PARAMETER IncludeTicketFolder
  Also treat the ticket folder (dirname of .code-workspace) as an index root
  (default: false - ticket is MCP home only).

.PARAMETER WipePolicyFile
  Also remove `<root>\.stargate-sdd.json` workspace policy files (default: true).

.PARAMETER RemoveGlobal
  Forwarded to uninstall.ps1 (user-profile MCP + ~/.stargate-sdd).

.PARAMETER RemoveNpxCache
  Forwarded to uninstall.ps1.

.PARAMETER RemoveActiveContext
  Forwarded to uninstall.ps1 (removes %USERPROFILE%\.stargate active-context pointer).

.PARAMETER StopMcpProcesses
  Stop node processes whose command line looks like StarGate MCP
  (path contains stargatesdd or StarGate-SDD, and mcp/server). Requires -Force
  to actually kill; dry-run only lists matches. Does not kill unrelated node.

.PARAMETER WhatIf
  Preview only (default when -Force is not set).

.PARAMETER Force
  Perform destructive deletes. Required for a real wipe when not using -WhatIf
  explicitly for preview. Also required (with -StopMcpProcesses) to stop MCP
  node processes.

.EXAMPLE
  # Dry-run (default) for the Alora ticket workspace on the remote share
  .\tools\fresh-start.ps1 -WorkspacePath R:\workspaces\ALORAMVC-37165\ALORAMVC-37165.code-workspace

.EXAMPLE
  # Real wipe
  .\tools\fresh-start.ps1 -WorkspacePath R:\workspaces\ALORAMVC-37165\ALORAMVC-37165.code-workspace -Force

.EXAMPLE
  # Real wipe after stopping StarGate MCP node processes holding index.sqlite
  .\tools\fresh-start.ps1 -WorkspacePath R:\workspaces\ALORAMVC-37165\ALORAMVC-37165.code-workspace -Force -StopMcpProcesses

.EXAMPLE
  # Explicit roots without a workspace file
  .\tools\fresh-start.ps1 -WorkspaceRoot R:\alora-plus -ExtraRoots R:\aloradatabase,R:\alora-plus-ui -Force
#>
[CmdletBinding()]
param(
  [string]$WorkspacePath = '',
  [string]$McpJsonPath = '',
  [string]$WorkspaceRoot = '',
  [string[]]$ExtraRoots = @(),
  [switch]$IncludeTicketFolder,
  [bool]$WipePolicyFile = $true,
  [switch]$RemoveGlobal,
  [switch]$RemoveNpxCache,
  [switch]$RemoveActiveContext,
  [switch]$StopMcpProcesses,
  [switch]$WhatIf,
  [switch]$Force
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:Removed = [System.Collections.Generic.List[string]]::new()
$script:Skipped = [System.Collections.Generic.List[string]]::new()
$script:Failed = [System.Collections.Generic.List[string]]::new()
$script:FailedPaths = [System.Collections.Generic.List[string]]::new()
$script:DryRun = $true
$script:SawLockFailure = $false

function Write-Info([string]$Message) { Write-Host $Message }
function Write-Warn([string]$Message) { Write-Host $Message -ForegroundColor Yellow }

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

function Remove-FailedMessagesForPath {
  param([Parameter(Mandatory = $true)][string]$Path)
  $kept = [System.Collections.Generic.List[string]]::new()
  foreach ($msg in $script:Failed) {
    if ($msg.IndexOf($Path, [System.StringComparison]::OrdinalIgnoreCase) -lt 0) {
      $kept.Add($msg)
    }
  }
  $script:Failed = $kept
}

function Remove-FailedPathEntry {
  param([Parameter(Mandatory = $true)][string]$Path)
  $kept = [System.Collections.Generic.List[string]]::new()
  $key = Normalize-RootKey $Path
  foreach ($p in $script:FailedPaths) {
    if ((Normalize-RootKey $p) -ne $key) {
      $kept.Add($p)
    }
  }
  $script:FailedPaths = $kept
}

function Test-IsAbsolutePath {
  param([Parameter(Mandatory = $true)][string]$Path)
  if ([string]::IsNullOrWhiteSpace($Path)) { return $false }
  # Drive letter (C:\...) or UNC (\\server\share\...)
  return [System.IO.Path]::IsPathRooted($Path)
}

function Test-IsStargatePackageRoot {
  param([Parameter(Mandatory = $true)][string]$Path)
  $pkgJson = Join-Path $Path 'package.json'
  if (-not (Test-Path -LiteralPath $pkgJson)) { return $false }
  try {
    $pkg = Get-Content -LiteralPath $pkgJson -Raw | ConvertFrom-Json
    return ($pkg.name -eq 'stargate-sdd')
  }
  catch {
    return $false
  }
}

function Resolve-ExistingAbsolutePath {
  param(
    [Parameter(Mandatory = $true)][string]$Path,
    [string]$Label = 'path'
  )
  if ([string]::IsNullOrWhiteSpace($Path)) {
    throw "Empty $Label"
  }
  $trimmed = $Path.Trim().Trim('"')
  if (-not (Test-IsAbsolutePath -Path $trimmed)) {
    throw "$Label is not absolute (drive or UNC required): $trimmed"
  }
  if (-not (Test-Path -LiteralPath $trimmed)) {
    throw "$Label does not exist: $trimmed"
  }
  return (Resolve-Path -LiteralPath $trimmed).Path
}

function Normalize-RootKey {
  param([Parameter(Mandatory = $true)][string]$Path)
  return $Path.TrimEnd('\', '/').ToLowerInvariant()
}

function Add-RootUnique {
  param(
    [Parameter(Mandatory = $true)]
    [AllowEmptyCollection()]
    [System.Collections.Generic.List[string]]$List,
    [Parameter(Mandatory = $true)][hashtable]$Seen,
    [Parameter(Mandatory = $true)][string]$Path,
    [string]$Source = ''
  )
  if ([string]::IsNullOrWhiteSpace($Path)) { return }
  $trimmed = $Path.Trim().Trim('"')
  if (-not (Test-IsAbsolutePath -Path $trimmed)) {
    Write-Warn "Skipping non-absolute root ($Source): $trimmed"
    Add-Summary -Bucket 'Skipped' -Message "Non-absolute root ($Source): $trimmed"
    return
  }
  if (-not (Test-Path -LiteralPath $trimmed)) {
    Write-Warn "Skipping missing root ($Source): $trimmed"
    Add-Summary -Bucket 'Skipped' -Message "Missing root ($Source): $trimmed"
    return
  }
  try {
    $resolved = (Resolve-Path -LiteralPath $trimmed).Path
  }
  catch {
    Write-Warn "Skipping unresolvable root ($Source): $trimmed"
    Add-Summary -Bucket 'Skipped' -Message "Unresolvable root ($Source): $trimmed"
    return
  }
  $key = Normalize-RootKey $resolved
  if ($Seen.ContainsKey($key)) { return }
  $Seen[$key] = $true
  $List.Add($resolved)
  if ($Source) {
    Write-Info "  + root ($Source): $resolved"
  }
}

function Split-RootCsv {
  param([string]$Csv)
  if ([string]::IsNullOrWhiteSpace($Csv)) { return @() }
  return @(
    $Csv -split ',' |
      ForEach-Object { $_.Trim().Trim('"') } |
      Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
  )
}

function Get-McpEnvRoots {
  param([Parameter(Mandatory = $true)][string]$JsonPath)

  $result = @{
    WorkspaceRoot = ''
    ExtraRoots    = @()
  }
  if (-not (Test-Path -LiteralPath $JsonPath)) { return $result }

  $raw = Get-Content -LiteralPath $JsonPath -Raw
  if ([string]::IsNullOrWhiteSpace($raw)) { return $result }
  if ($raw.Length -gt 0 -and [int][char]$raw[0] -eq 0xFEFF) {
    $raw = $raw.Substring(1)
  }

  try {
    $doc = $raw | ConvertFrom-Json
  }
  catch {
    Write-Warn "Invalid MCP JSON (skipped): $JsonPath"
    Add-Summary -Bucket 'Skipped' -Message "Invalid MCP JSON: $JsonPath"
    return $result
  }

  # Use List — never `$arr +=` after empty @() in PS 5.1 (unwraps to non-array).
  $bags = [System.Collections.Generic.List[object]]::new()
  if ($doc.PSObject.Properties.Name -contains 'servers' -and $doc.servers) { $bags.Add($doc.servers) }
  if ($doc.PSObject.Properties.Name -contains 'mcpServers' -and $doc.mcpServers) { $bags.Add($doc.mcpServers) }

  foreach ($bag in $bags) {
    if (-not ($bag.PSObject.Properties.Name -contains 'stargate-sdd')) { continue }
    $entry = $bag.'stargate-sdd'
    if (-not $entry) { continue }
    if (-not ($entry.PSObject.Properties.Name -contains 'env') -or -not $entry.env) { continue }
    $envObj = $entry.env
    $envNames = @($envObj.PSObject.Properties.Name)
    if ($envNames -contains 'STARGATE_WORKSPACE_ROOT' -and $envObj.STARGATE_WORKSPACE_ROOT) {
      $result.WorkspaceRoot = [string]$envObj.STARGATE_WORKSPACE_ROOT
    }
    $extras = [System.Collections.Generic.List[string]]::new()
    if ($envNames -contains 'STARGATE_EXTRA_ROOTS' -and $envObj.STARGATE_EXTRA_ROOTS) {
      foreach ($part in (Split-RootCsv -Csv ([string]$envObj.STARGATE_EXTRA_ROOTS))) { $extras.Add($part) }
    }
    if ($envNames -contains 'EXTRA_ROOTS' -and $envObj.EXTRA_ROOTS) {
      foreach ($part in (Split-RootCsv -Csv ([string]$envObj.EXTRA_ROOTS))) { $extras.Add($part) }
    }
    if ($extras.Count -gt 0) {
      $result.ExtraRoots = @($extras)
    }
  }
  return $result
}

function Strip-Jsonc {
  <#
  .SYNOPSIS
    Strip // line and /* */ block comments outside strings (JSONC).
  .NOTES
    Mirrors src/domain/code-workspace.ts stripJsonc so .code-workspace files with
    VS Code comments parse under ConvertFrom-Json. Covered by
    test/unit/code-workspace.test.ts (no Pester harness in this repo).
    Preserves // inside string values (paths, URLs).
  #>
  param([Parameter(Mandatory = $true)][AllowEmptyString()][string]$InputText)

  $sb = New-Object System.Text.StringBuilder
  $i = 0
  $len = $InputText.Length
  $inString = $false
  $stringQuote = [char]0
  $escape = $false

  while ($i -lt $len) {
    $ch = $InputText[$i]
    $next = if (($i + 1) -lt $len) { $InputText[$i + 1] } else { [char]0 }

    if ($inString) {
      [void]$sb.Append($ch)
      if ($escape) {
        $escape = $false
      }
      elseif ($ch -eq [char]'\') {
        $escape = $true
      }
      elseif ($ch -eq $stringQuote) {
        $inString = $false
        $stringQuote = [char]0
      }
      $i++
      continue
    }

    if ($ch -eq [char]'"' -or $ch -eq [char]"'") {
      $inString = $true
      $stringQuote = $ch
      [void]$sb.Append($ch)
      $i++
      continue
    }

    if ($ch -eq [char]'/' -and $next -eq [char]'/') {
      $i += 2
      while ($i -lt $len -and $InputText[$i] -ne [char]"`n" -and $InputText[$i] -ne [char]"`r") {
        $i++
      }
      continue
    }

    if ($ch -eq [char]'/' -and $next -eq [char]'*') {
      $i += 2
      while (
        $i -lt $len -and -not (
          $InputText[$i] -eq [char]'*' -and
          ($i + 1) -lt $len -and
          $InputText[$i + 1] -eq [char]'/'
        )
      ) {
        $i++
      }
      $i += 2
      continue
    }

    [void]$sb.Append($ch)
    $i++
  }

  return $sb.ToString()
}

function Get-WorkspaceFolderRoots {
  param([Parameter(Mandatory = $true)][string]$CodeWorkspacePath)

  $wsDir = Split-Path -Parent $CodeWorkspacePath
  $raw = Get-Content -LiteralPath $CodeWorkspacePath -Raw
  if ($raw.Length -gt 0 -and [int][char]$raw[0] -eq 0xFEFF) {
    $raw = $raw.Substring(1)
  }
  # VS Code .code-workspace is JSONC (// and /* */ comments). ConvertFrom-Json is strict JSON.
  $raw = Strip-Jsonc -InputText $raw
  try {
    $doc = $raw | ConvertFrom-Json
  }
  catch {
    throw "Invalid .code-workspace JSON after stripping comments: $CodeWorkspacePath. $($_.Exception.Message)"
  }
  $folders = [System.Collections.Generic.List[object]]::new()
  if ($doc.folders) {
    foreach ($folder in $doc.folders) {
      $rel = [string]$folder.path
      if ([string]::IsNullOrWhiteSpace($rel)) { continue }
      if ($rel -eq '.' -or $rel -eq './' -or $rel -eq '.\') {
        $folders.Add([pscustomobject]@{ Path = $wsDir; IsTicket = $true })
        continue
      }
      $combined = [System.IO.Path]::GetFullPath((Join-Path $wsDir $rel))
      $folders.Add([pscustomobject]@{ Path = $combined; IsTicket = $false })
    }
  }
  return @{
    TicketDir = $wsDir
    Folders   = @($folders)
  }
}

function Test-IsLikelyFileLockError {
  param([string]$Message)
  if ([string]::IsNullOrWhiteSpace($Message)) { return $false }
  $m = $Message.ToLowerInvariant()
  if ($m -match 'being used by another process') { return $true }
  if ($m -match 'cannot access the file') { return $true }
  if ($m -match 'access is denied') { return $true }
  if ($m -match 'cannot remove item') { return $true }
  if ($m -match 'the process cannot access') { return $true }
  return $false
}

function Get-StargateMcpNodeProcesses {
  # Do NOT name this $matches — that is a PowerShell automatic variable overwritten
  # by -match (Hashtable). `$matches += obj` then throws:
  # "A hash table can only be added to another hash table."
  $found = [System.Collections.Generic.List[object]]::new()
  $procs = $null
  try {
    $procs = @(Get-CimInstance -ClassName Win32_Process -Filter "Name = 'node.exe'" -ErrorAction Stop)
  }
  catch {
    try {
      $procs = @(Get-WmiObject -Class Win32_Process -Filter "Name = 'node.exe'" -ErrorAction Stop)
    }
    catch {
      Write-Warn 'Could not query Win32_Process for node.exe (CIM/WMI unavailable).'
      return @()
    }
  }

  foreach ($p in $procs) {
    $cmd = [string]$p.CommandLine
    if ([string]::IsNullOrWhiteSpace($cmd)) { continue }
    $cmdLower = $cmd.ToLowerInvariant()
    $isStargate = ($cmdLower.Contains('stargatesdd') -or $cmdLower.Contains('stargate-sdd'))
    $isMcp = (
      ($cmdLower -match 'mcp[/\\]server') -or
      ($cmdLower -match 'adapters[/\\]mcp[/\\]server')
    )
    if ($isStargate -and $isMcp) {
      $found.Add([pscustomobject]@{
          ProcessId   = [int]$p.ProcessId
          CommandLine = $cmd
        })
    }
  }
  return @($found)
}

function Show-IndexLockGuidance {
  Write-Warn ''
  Write-Warn 'Index wipe failed - likely SQLite file lock (index.sqlite still open).'
  Write-Warn 'Reload Window does NOT release the lock until the MCP server process exits.'
  Write-Warn 'Deleting MCP JSON alone does not close an already-running MCP process.'
  Write-Warn 'Do one of the following, then re-run with -Force:'
  Write-Warn '  1) Close VS Code / Cursor windows that have StarGate MCP attached, OR'
  Write-Warn '  2) Re-run with -Force -StopMcpProcesses (stops matching node MCP processes only).'
}

function Show-SuspectMcpProcesses {
  $suspects = @(Get-StargateMcpNodeProcesses)
  if ($suspects.Count -eq 0) {
    Write-Warn 'No matching StarGate MCP node processes found via Win32_Process.'
    Write-Warn 'Locks may be held by another host process, Explorer preview, or a different path spelling.'
    return @()
  }
  Write-Warn 'Suspect StarGate MCP node process(es) (not killed unless -StopMcpProcesses -Force):'
  foreach ($s in $suspects) {
    Write-Warn ("  PID {0}: {1}" -f $s.ProcessId, $s.CommandLine)
  }
  return $suspects
}

function Stop-StargateMcpNodeProcesses {
  param([switch]$WhatIfOnly)

  $suspects = @(Get-StargateMcpNodeProcesses)
  if ($suspects.Count -eq 0) {
    Write-Info 'No StarGate MCP node processes matched for stop.'
    return 0
  }

  Write-Warn 'StarGate MCP node process(es) matched:'
  foreach ($s in $suspects) {
    Write-Warn ("  PID {0}: {1}" -f $s.ProcessId, $s.CommandLine)
  }

  if ($WhatIfOnly) {
    Write-Info '[WhatIf] Would Stop-Process those PIDs (no kill performed).'
    Add-Summary -Bucket 'Skipped' -Message ("[WhatIf] would stop {0} StarGate MCP node process(es)" -f $suspects.Count)
    return $suspects.Count
  }

  Write-Warn 'Stopping the process(es) listed above (-StopMcpProcesses -Force)...'
  $stopped = 0
  foreach ($s in $suspects) {
    try {
      Stop-Process -Id $s.ProcessId -Force -ErrorAction Stop
      Write-Info ("Stopped PID {0}" -f $s.ProcessId)
      $stopped++
      Add-Summary -Bucket 'Removed' -Message ("Stopped StarGate MCP node PID {0}" -f $s.ProcessId)
    }
    catch {
      Write-Warn ("Could not stop PID {0}: {1}" -f $s.ProcessId, $_.Exception.Message)
      Add-Summary -Bucket 'Failed' -Message ("Could not stop StarGate MCP node PID {0}: {1}" -f $s.ProcessId, $_.Exception.Message)
    }
  }
  Start-Sleep -Seconds 1
  return $stopped
}

function Remove-PathSafe {
  param(
    [Parameter(Mandatory = $true)][string]$Path,
    [Parameter(Mandatory = $true)][string]$Description
  )
  if (-not (Test-Path -LiteralPath $Path)) {
    Add-Summary -Bucket 'Skipped' -Message "Not found: $Description ($Path)"
    Remove-FailedPathEntry -Path $Path
    return $true
  }
  if ($script:DryRun) {
    Write-Info "[WhatIf] Would remove $Description : $Path"
    Add-Summary -Bucket 'Skipped' -Message "[WhatIf] remove $Description : $Path"
    return $true
  }
  try {
    Remove-Item -LiteralPath $Path -Recurse -Force
    Add-Summary -Bucket 'Removed' -Message "$Description ($Path)"
    Write-Info "Removed $Description : $Path"
    Remove-FailedMessagesForPath -Path $Path
    Remove-FailedPathEntry -Path $Path
    return $true
  }
  catch {
    $err = $_.Exception.Message
    Add-Summary -Bucket 'Failed' -Message "Could not remove $Description ($Path) - $err"
    Write-Warn "Could not remove $Description : $Path"
    Write-Warn "  $err"
    if (Test-IsLikelyFileLockError -Message $err) {
      $script:SawLockFailure = $true
    }
    $key = Normalize-RootKey $Path
    $already = $false
    foreach ($existing in $script:FailedPaths) {
      if ((Normalize-RootKey $existing) -eq $key) { $already = $true; break }
    }
    if (-not $already) {
      $script:FailedPaths.Add($Path)
    }
    return $false
  }
}

function Remove-IndexArtifacts {
  param(
    [Parameter(Mandatory = $true)][string]$Root,
    [bool]$WipePolicy
  )

  if (Test-IsStargatePackageRoot -Path $Root) {
    Write-Info "StarGate package root detected - wiping index dir only (checkout kept): $Root"
  }

  $indexDir = Join-Path $Root '.StarGate-SDD'
  Remove-PathSafe -Path $indexDir -Description 'StarGate index directory (.StarGate-SDD)' | Out-Null

  if ($WipePolicy) {
    $policy = Join-Path $Root '.stargate-sdd.json'
    Remove-PathSafe -Path $policy -Description 'Workspace auto-index policy (.stargate-sdd.json)' | Out-Null
  }
}

# --- Safety mode ---
# Default = dry-run. -Force enables deletes. Explicit -WhatIf always dry-runs.
if ($Force -and -not $WhatIf) {
  $script:DryRun = $false
}
else {
  $script:DryRun = $true
  if (-not $WhatIf -and -not $Force) {
    Write-Warn 'No -Force supplied: running in WhatIf (dry-run) mode. Re-run with -Force to wipe.'
  }
}

$scriptDir = $PSScriptRoot
$uninstallScript = Join-Path $scriptDir 'uninstall.ps1'
if (-not (Test-Path -LiteralPath $uninstallScript)) {
  Write-Error "uninstall.ps1 not found next to this script: $uninstallScript"
}

$indexRoots = [System.Collections.Generic.List[string]]::new()
$seen = @{}
$mcpHome = $null
$ticketDir = $null

Write-Info 'StarGate-SDD fresh-start'
Write-Info "DryRun (WhatIf): $($script:DryRun)"
Write-Info "Force: $Force"
Write-Info "StopMcpProcesses: $StopMcpProcesses"
Write-Info ''
Write-Info 'Note: a running MCP process can lock index.sqlite.'
Write-Info 'With -StopMcpProcesses: stop matching MCP node processes first, then uninstall, then wipe.'
Write-Info 'Otherwise close the host window (VS Code/Cursor) before -Force wipe.'
Write-Info ''

# Expand -ExtraRoots if a single CSV was passed
$extraList = [System.Collections.Generic.List[string]]::new()
foreach ($item in @($ExtraRoots)) {
  foreach ($part in (Split-RootCsv -Csv $item)) {
    $extraList.Add($part)
  }
}

Write-Info 'Discovering roots...'

if ($WorkspacePath) {
  $wsResolved = Resolve-ExistingAbsolutePath -Path $WorkspacePath -Label 'WorkspacePath'
  if ($wsResolved -notmatch '\.code-workspace$') {
    Write-Warn "WorkspacePath does not end in .code-workspace: $wsResolved"
  }
  $wsInfo = Get-WorkspaceFolderRoots -CodeWorkspacePath $wsResolved
  $ticketDir = $wsInfo.TicketDir
  $mcpHome = $ticketDir
  Write-Info "  workspace: $wsResolved"
  Write-Info "  MCP home (ticket): $mcpHome"
  foreach ($folder in $wsInfo.Folders) {
    if ($folder.IsTicket -and -not $IncludeTicketFolder) {
      Write-Info "  (skip ticket folder as index root: $($folder.Path))"
      continue
    }
    $src = if ($folder.IsTicket) { 'workspace-ticket' } else { 'workspace-folder' }
    Add-RootUnique -List $indexRoots -Seen $seen -Path $folder.Path -Source $src
  }
}

$mcpFiles = [System.Collections.Generic.List[string]]::new()
if ($McpJsonPath) {
  $mcpFiles.Add((Resolve-ExistingAbsolutePath -Path $McpJsonPath -Label 'McpJsonPath'))
}
elseif ($ticketDir) {
  foreach ($candidate in @(
      (Join-Path $ticketDir '.mcp.json'),
      (Join-Path $ticketDir '.vscode\mcp.json')
    )) {
    if (Test-Path -LiteralPath $candidate) {
      $mcpFiles.Add($candidate)
    }
  }
}

foreach ($mcpFile in $mcpFiles) {
  Write-Info "  reading MCP: $mcpFile"
  $mcpRoots = Get-McpEnvRoots -JsonPath $mcpFile
  if ($mcpRoots.WorkspaceRoot) {
    Add-RootUnique -List $indexRoots -Seen $seen -Path $mcpRoots.WorkspaceRoot -Source 'MCP STARGATE_WORKSPACE_ROOT'
  }
  foreach ($extra in @($mcpRoots.ExtraRoots)) {
    Add-RootUnique -List $indexRoots -Seen $seen -Path $extra -Source 'MCP EXTRA_ROOTS'
  }
}

if ($WorkspaceRoot) {
  Add-RootUnique -List $indexRoots -Seen $seen -Path $WorkspaceRoot -Source '-WorkspaceRoot'
}

foreach ($extra in $extraList) {
  Add-RootUnique -List $indexRoots -Seen $seen -Path $extra -Source '-ExtraRoots'
}

if (-not $mcpHome -and $WorkspaceRoot) {
  # No workspace ticket: treat primary root as uninstall target (MCP may live there).
  try {
    $mcpHome = Resolve-ExistingAbsolutePath -Path $WorkspaceRoot -Label 'WorkspaceRoot'
  }
  catch {
    $mcpHome = $null
  }
}

if ($indexRoots.Count -eq 0 -and -not $mcpHome) {
  Write-Error (
    'No roots discovered. Pass at least one of: ' +
    '-WorkspacePath PATH.code-workspace, -McpJsonPath PATH.mcp.json, ' +
    'or -WorkspaceRoot PATH [-ExtraRoots ...]'
  )
}

Write-Info ''
Write-Info "Index roots to wipe ($($indexRoots.Count)):"
if ($indexRoots.Count -eq 0) {
  Write-Info '  (none)'
}
else {
  foreach ($r in $indexRoots) { Write-Info "  - $r" }
}
Write-Info "MCP uninstall target: $(if ($mcpHome) { $mcpHome } else { '(none)' })"
Write-Info ''

# --- 1) Optional stop of StarGate MCP node processes FIRST (release index.sqlite) ---
if ($StopMcpProcesses) {
  Write-Info 'StopMcpProcesses: scanning for StarGate MCP node processes (before uninstall/wipe)...'
  [void](Stop-StargateMcpNodeProcesses -WhatIfOnly:$script:DryRun)
  Write-Info ''
}

# --- 2) MCP / client cleanup via uninstall.ps1 ---
if ($mcpHome) {
  $uninstallArgs = @{
    TargetRepo = $mcpHome
  }
  if ($script:DryRun) {
    $uninstallArgs['WhatIf'] = $true
  }
  else {
    $uninstallArgs['Force'] = $true
  }
  if ($RemoveGlobal) { $uninstallArgs['RemoveGlobal'] = $true }
  if ($RemoveNpxCache) { $uninstallArgs['RemoveNpxCache'] = $true }
  if ($RemoveActiveContext) { $uninstallArgs['RemoveActiveContext'] = $true }

  Write-Info "Invoking uninstall.ps1 -TargetRepo `"$mcpHome`" ..."
  try {
    & $uninstallScript @uninstallArgs
    $unExit = if (Test-Path -Path Variable:LASTEXITCODE) { $LASTEXITCODE } else { 0 }
    if ($unExit -ne 0) {
      Add-Summary -Bucket 'Failed' -Message "uninstall.ps1 exited with code $unExit"
    }
    elseif ($script:DryRun) {
      Add-Summary -Bucket 'Skipped' -Message "[WhatIf] uninstall.ps1 previewed for MCP home: $mcpHome"
    }
    else {
      Add-Summary -Bucket 'Removed' -Message "uninstall.ps1 completed for MCP home: $mcpHome"
    }
  }
  catch {
    Add-Summary -Bucket 'Failed' -Message "uninstall.ps1 failed: $($_.Exception.Message)"
  }
  Write-Info ''
}
else {
  Write-Warn 'No MCP home resolved; skipping uninstall.ps1 (index wipe only).'
  Add-Summary -Bucket 'Skipped' -Message 'No MCP home for uninstall.ps1'
}

# --- 3) Wipe .StarGate-SDD under every index root ---
Write-Info 'Wiping index directories under discovered roots...'
foreach ($root in $indexRoots) {
  # If uninstall already wiped MCP home index, Remove-PathSafe will Skip "Not found".
  Remove-IndexArtifacts -Root $root -WipePolicy:$WipePolicyFile
}

# --- 3b) On lock failure: guide, list suspects, optional stop + one retry ---
if ($script:FailedPaths.Count -gt 0) {
  if ($script:SawLockFailure) {
    Show-IndexLockGuidance
  }
  else {
    Write-Warn ''
    Write-Warn 'Some paths could not be removed (see Failed summary).'
  }

  Write-Info ''
  Write-Info 'Checking for StarGate MCP node processes that may hold the lock...'
  [void](Show-SuspectMcpProcesses)

  if ($StopMcpProcesses -and -not $script:DryRun) {
    Write-Info ''
    Write-Info 'Retry path: stop matching MCP node processes (if any), then retry failed deletes once...'
    [void](Stop-StargateMcpNodeProcesses -WhatIfOnly:$false)
    $retryPaths = @($script:FailedPaths)
    foreach ($path in $retryPaths) {
      $desc = if ($path -match '\\\.StarGate-SDD$') {
        'StarGate index directory (.StarGate-SDD)'
      }
      elseif ($path -match '\\.stargate-sdd\.json$') {
        'Workspace auto-index policy (.stargate-sdd.json)'
      }
      else {
        'path'
      }
      Write-Info "Retry remove: $path"
      Remove-PathSafe -Path $path -Description $desc | Out-Null
    }
  }
  elseif (-not $StopMcpProcesses) {
    Write-Warn ''
    Write-Warn 'Tip: re-run the same command with -StopMcpProcesses added (still requires -Force).'
  }
}

Write-Info ''
Write-Info '=== Summary ==='
Write-Info "Removed ($($script:Removed.Count)):"
if ($script:Removed.Count -eq 0) { Write-Info '  (none)' }
else { foreach ($line in $script:Removed) { Write-Info "  - $line" } }

Write-Info ''
Write-Info "Skipped ($($script:Skipped.Count)):"
if ($script:Skipped.Count -eq 0) { Write-Info '  (none)' }
else { foreach ($line in $script:Skipped) { Write-Info "  - $line" } }

if ($script:Failed.Count -gt 0) {
  Write-Info ''
  Write-Info "Failed ($($script:Failed.Count)):"
  foreach ($line in $script:Failed) { Write-Info "  - $line" }
  Write-Info ''
  Write-Warn 'fresh-start finished with failures (exit 1).'
  exit 1
}

Write-Info ''
if ($script:DryRun) {
  Write-Info 'Dry-run complete. Re-run with -Force to apply.'
  if ($StopMcpProcesses) {
    Write-Info 'Dry-run with -StopMcpProcesses listed kill targets only; add -Force to stop + wipe.'
  }
}
else {
  Write-Info 'Wipe complete. Next: docs/guides/install-from-scratch.md'
  Write-Info '  npm ci && npm run build && npm run cli -- doctor'
  Write-Info '  npm run cli -- bootstrap --workspace <path-to.code-workspace>'
  Write-Info '  Reload Window -> new chat -> discover -> index -> search'
}

exit 0
