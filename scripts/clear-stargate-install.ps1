# Clear the user-level StarGate-SDD install so setup can run from scratch.
# Default is a dry run: every path and MCP entry is printed and nothing is deleted.
# Re-run with -Yes to delete. Missing files are a notice, not an error.
#
# Removes:
#   %USERPROFILE%\.stargate          app copy, bin shims, setup.html, junctions (links only)
#   %USERPROFILE%\.stargate-sdd      user config and repo registry (config.json, repos.json)
#   stargate-sdd MCP entry only      key "stargate-sdd", or a command/args path under .stargate/app
#     %USERPROFILE%\.claude.json     mcpServers and projects[*].mcpServers
#     %APPDATA%\Code\User\mcp.json   servers / mcpServers
#     %USERPROFILE%\.cursor\mcp.json servers / mcpServers
#   Claude Code hooks in %USERPROFILE%\.claude\settings.json whose command contains
#     adapters/claude-code/scripts/ (the installer marker). Other hooks stay.
#     A command that merely mentions "stargate" is printed and left in place.
#
# Does not remove Node, Git, or the source checkout at C:\Repo\stargatesdd.
# Does not remove workspace files named .stargate-sdd.json. Only the user directory above.
# Does not walk C:\Repo looking for indexes. -Indexes removes .StarGate-SDD only
# under -IndexPath, or under C:\Repo\workspaces when -IndexPath is omitted.
# Junctions are not followed.
#
# JSON edits use node (required by StarGate) and write <file>.bak before changing a file.
# After a real cleanup, install again with: npx github:LivTech-Alora/stargatesdd setup
# That npx command reads GitHub, so it sees this repo only after the commit is pushed.

[CmdletBinding()]
param(
    [switch]$Yes,
    [switch]$Indexes,
    [string[]]$IndexPath
)

$ErrorActionPreference = 'Continue'

$UserHome = $env:USERPROFILE
if ([string]::IsNullOrWhiteSpace($UserHome)) {
    Write-Host 'NOTICE  USERPROFILE is empty; nothing to do.'
    exit 0
}

$StargateHome = Join-Path $UserHome '.stargate'
$StargateUserConfig = Join-Path $UserHome '.stargate-sdd'
$ClaudeJson = Join-Path $UserHome '.claude.json'
$ClaudeSettings = Join-Path $UserHome '.claude\settings.json'
$CursorMcp = Join-Path $UserHome '.cursor\mcp.json'
$AppData = $env:APPDATA
if ([string]::IsNullOrWhiteSpace($AppData)) {
    $AppData = Join-Path $UserHome 'AppData\Roaming'
}
$VsCodeMcp = Join-Path $AppData 'Code\User\mcp.json'
$Checkout = 'C:\Repo\stargatesdd'
$DefaultIndexRoot = 'C:\Repo\workspaces'

if ($Yes) {
    Write-Host 'APPLY  -Yes is set. Matching StarGate remnants will be removed.'
} else {
    Write-Host 'DRY RUN  no files will be changed. Re-run with -Yes to delete.'
}

function Test-ReparsePoint {
    param([string]$Path)
    $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
    if (-not $item) { return $false }
    return [bool]($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint)
}

function Remove-TreeUnlinkJunctions {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { return }
    if (Test-ReparsePoint $Path) {
        try {
            [System.IO.Directory]::Delete($Path)
        } catch {
            Write-Host "NOTICE  could not unlink junction $Path : $($_.Exception.Message)"
        }
        return
    }
    $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
    if (-not $item) { return }
    if (-not $item.PSIsContainer) {
        Remove-Item -LiteralPath $Path -Force -ErrorAction Continue
        return
    }
    foreach ($child in @(Get-ChildItem -LiteralPath $Path -Force -ErrorAction SilentlyContinue)) {
        Remove-TreeUnlinkJunctions $child.FullName
    }
    Remove-Item -LiteralPath $Path -Force -ErrorAction Continue
}

function Show-Junctions {
    param([string]$Root)
    $pending = New-Object System.Collections.Generic.Queue[string]
    $pending.Enqueue($Root)
    while ($pending.Count -gt 0) {
        $dir = $pending.Dequeue()
        if (-not (Test-Path -LiteralPath $dir)) { continue }
        if (Test-ReparsePoint $dir) {
            $target = ''
            try {
                $link = Get-Item -LiteralPath $dir -Force
                $target = @($link.Target) -join ', '
            } catch {
                $target = ''
            }
            $suffix = if ($target) { "  -> $target" } else { '' }
            Write-Host "REMOVE  junction $dir  (link only; target is not deleted)$suffix"
            continue
        }
        $self = Get-Item -LiteralPath $dir -Force -ErrorAction SilentlyContinue
        if (-not $self -or -not $self.PSIsContainer) { continue }
        foreach ($child in @(Get-ChildItem -LiteralPath $dir -Force -ErrorAction SilentlyContinue)) {
            if ($child.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
                $pending.Enqueue($child.FullName)
            } elseif ($child.PSIsContainer) {
                $pending.Enqueue($child.FullName)
            }
        }
    }
}

Write-Host ''
Write-Host '--- user install ---'
if (Test-Path -LiteralPath $StargateHome) {
    Write-Host "REMOVE  $StargateHome"
    Show-Junctions $StargateHome
    if ($Yes) {
        Remove-TreeUnlinkJunctions $StargateHome
        if (Test-Path -LiteralPath $StargateHome) {
            Write-Host "NOTICE  could not fully remove $StargateHome. Close MCP clients and re-run with -Yes."
        }
    }
} else {
    Write-Host "NOTICE  missing  $StargateHome"
}

if (Test-Path -LiteralPath $StargateUserConfig) {
    Write-Host "REMOVE  $StargateUserConfig  (config.json, repos.json)"
    Show-Junctions $StargateUserConfig
    if ($Yes) {
        Remove-TreeUnlinkJunctions $StargateUserConfig
        if (Test-Path -LiteralPath $StargateUserConfig) {
            Write-Host "NOTICE  could not fully remove $StargateUserConfig. Close MCP clients and re-run with -Yes."
        }
    }
} else {
    Write-Host "NOTICE  missing  $StargateUserConfig"
}

$JsonScript = @'
"use strict";
const fs = require("fs");

const file = process.env.SG_CLEAR_FILE;
const mode = process.env.SG_CLEAR_MODE;
const apply = process.env.SG_CLEAR_APPLY === "1";

function out(line) {
  process.stdout.write(line + "\n");
}

if (!file || !fs.existsSync(file)) {
  out("NOTICE  missing  " + (file || "(no path)"));
  process.exit(0);
}

let raw;
try {
  raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
} catch (err) {
  out("NOTICE  unreadable  " + file + "  " + err.message);
  process.exit(0);
}

let doc;
try {
  doc = JSON.parse(raw);
} catch (err) {
  out("NOTICE  not valid JSON, left untouched  " + file + "  " + err.message);
  process.exit(0);
}
if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
  out("NOTICE  JSON root is not an object, left untouched  " + file);
  process.exit(0);
}

function pointsAtApp(value) {
  if (typeof value !== "string") return false;
  return value.replace(/\\/g, "/").toLowerCase().includes(".stargate/app");
}

function entryTexts(entry) {
  const texts = [];
  if (!entry || typeof entry !== "object") return texts;
  if (typeof entry.command === "string") texts.push(entry.command);
  if (Array.isArray(entry.args)) {
    for (const arg of entry.args) {
      if (typeof arg === "string") texts.push(arg);
    }
  }
  return texts;
}

function isStargateEntry(name, entry) {
  if (name === "stargate-sdd") return true;
  return entryTexts(entry).some(pointsAtApp);
}

function describe(entry) {
  const texts = entryTexts(entry);
  return texts.length > 0 ? texts.join(" ") : "(no command)";
}

let changed = false;

function stripBag(bag, label) {
  if (!bag || typeof bag !== "object" || Array.isArray(bag)) return;
  for (const name of Object.keys(bag)) {
    if (!isStargateEntry(name, bag[name])) continue;
    out("REMOVE  " + label + '["' + name + '"]  ' + describe(bag[name]));
    delete bag[name];
    changed = true;
  }
}

const HOOK_MARKER = "adapters/claude-code/scripts/";

function isSafeHookCommand(command) {
  return typeof command === "string" && command.replace(/\\/g, "/").includes(HOOK_MARKER);
}

function isAmbiguousHookCommand(command) {
  if (typeof command !== "string") return false;
  const folded = command.toLowerCase();
  return folded.includes("stargate") && !isSafeHookCommand(command);
}

function stripHooks(hooks) {
  if (!hooks || typeof hooks !== "object" || Array.isArray(hooks)) {
    out("NOTICE  no hooks object  " + file);
    return;
  }
  for (const event of Object.keys(hooks)) {
    const groups = hooks[event];
    if (!Array.isArray(groups)) continue;
    const kept = [];
    for (const group of groups) {
      const list = group && typeof group === "object" && Array.isArray(group.hooks) ? group.hooks : null;
      if (!list) {
        kept.push(group);
        continue;
      }
      const commands = list.map((hook) => hook && hook.command).filter((command) => typeof command === "string");
      const ambiguous = commands.filter(isAmbiguousHookCommand);
      for (const command of ambiguous) {
        out("SKIP    ambiguous hook " + event + "  " + command);
      }
      const next = list.filter((hook) => !(hook && isSafeHookCommand(hook.command)));
      const removed = list.length - next.length;
      if (removed > 0) {
        for (const command of commands.filter(isSafeHookCommand)) {
          out("REMOVE  hook " + event + "  " + command);
        }
        changed = true;
        if (next.length > 0) kept.push(Object.assign({}, group, { hooks: next }));
        continue;
      }
      kept.push(group);
    }
    if (kept.length > 0) hooks[event] = kept;
    else delete hooks[event];
  }
}

if (mode === "mcp") {
  stripBag(doc.mcpServers, file + " mcpServers");
  stripBag(doc.servers, file + " servers");
  const projects = doc.projects;
  if (projects && typeof projects === "object" && !Array.isArray(projects)) {
    for (const project of Object.keys(projects)) {
      const body = projects[project];
      if (!body || typeof body !== "object") continue;
      stripBag(body.mcpServers, file + ' projects["' + project + '"].mcpServers');
    }
  }
} else if (mode === "hooks") {
  stripHooks(doc.hooks);
} else {
  out("NOTICE  unknown edit mode for " + file);
  process.exit(0);
}

if (!changed) {
  out("NOTICE  no StarGate entry  " + file);
  process.exit(0);
}
if (!apply) process.exit(0);

const backup = file + ".bak";
fs.copyFileSync(file, backup);
out("BACKUP  " + backup);
fs.writeFileSync(file, JSON.stringify(doc, null, 2) + "\n", "utf8");
out("WROTE   " + file);
'@

function Invoke-StarGateJsonEdit {
    param(
        [string]$File,
        [ValidateSet('mcp', 'hooks')]
        [string]$Mode
    )
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        Write-Host "NOTICE  node is not on PATH; left untouched  $File"
        return
    }
    $tmp = Join-Path $env:TEMP ("clear-stargate-install-" + [guid]::NewGuid().ToString('n') + '.cjs')
    $utf8 = New-Object System.Text.UTF8Encoding $false
    [System.IO.File]::WriteAllText($tmp, $JsonScript, $utf8)
    $previousFile = $env:SG_CLEAR_FILE
    $previousMode = $env:SG_CLEAR_MODE
    $previousApply = $env:SG_CLEAR_APPLY
    try {
        $env:SG_CLEAR_FILE = $File
        $env:SG_CLEAR_MODE = $Mode
        $env:SG_CLEAR_APPLY = $(if ($Yes) { '1' } else { '0' })
        & node $tmp
        if ($LASTEXITCODE -ne 0) {
            Write-Host "NOTICE  JSON edit failed for $File (exit $LASTEXITCODE); file left unchanged"
        }
    } finally {
        $env:SG_CLEAR_FILE = $previousFile
        $env:SG_CLEAR_MODE = $previousMode
        $env:SG_CLEAR_APPLY = $previousApply
        Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
    }
}

Write-Host ''
Write-Host '--- MCP entries (other servers stay) ---'
Invoke-StarGateJsonEdit -File $ClaudeJson -Mode mcp
Invoke-StarGateJsonEdit -File $VsCodeMcp -Mode mcp
Invoke-StarGateJsonEdit -File $CursorMcp -Mode mcp

Write-Host ''
Write-Host '--- Claude Code hooks ---'
Invoke-StarGateJsonEdit -File $ClaudeSettings -Mode hooks

function Test-ForbiddenIndexRoot {
    param([string]$FullPath)
    $trimmed = $FullPath.TrimEnd('\')
    if ($trimmed -match '^[A-Za-z]:$') { return $true }
    if ($trimmed -ieq 'C:\Repo') { return $true }
    if ($trimmed -ieq $Checkout) { return $true }
    if ($trimmed.StartsWith($Checkout + '\', [System.StringComparison]::OrdinalIgnoreCase)) { return $true }
    return $false
}

function Get-IndexDirectories {
    param([string]$Root)
    $found = New-Object System.Collections.Generic.List[string]
    if (-not (Test-Path -LiteralPath $Root)) {
        Write-Host "NOTICE  missing index root  $Root"
        return $found
    }
    $fullRoot = [System.IO.Path]::GetFullPath($Root)
    if (Test-ForbiddenIndexRoot $fullRoot) {
        Write-Host "SKIP    refused index root $fullRoot  (will not walk C:\Repo, a drive root, or the stargatesdd checkout)"
        return $found
    }
    $pending = New-Object System.Collections.Generic.Queue[string]
    $pending.Enqueue($fullRoot)
    while ($pending.Count -gt 0) {
        $dir = $pending.Dequeue()
        if (Test-ForbiddenIndexRoot $dir) {
            Write-Host "SKIP    source checkout  $dir"
            continue
        }
        if (-not (Test-Path -LiteralPath $dir)) { continue }
        if (Test-ReparsePoint $dir) {
            Write-Host "SKIP    junction (not followed)  $dir"
            continue
        }
        $indexDir = Join-Path $dir '.StarGate-SDD'
        if (Test-Path -LiteralPath $indexDir) {
            $found.Add([System.IO.Path]::GetFullPath($indexDir)) | Out-Null
        }
        foreach ($child in @(Get-ChildItem -LiteralPath $dir -Force -Directory -ErrorAction SilentlyContinue)) {
            if ($child.Name -eq '.StarGate-SDD') { continue }
            $pending.Enqueue($child.FullName)
        }
    }
    return $found
}

Write-Host ''
Write-Host '--- indexes ---'
if (-not $Indexes) {
    Write-Host 'NOTICE  index folders left in place. Pass -Indexes to remove .StarGate-SDD under C:\Repo\workspaces, or -Indexes -IndexPath <dir> for specific roots. Other repos under C:\Repo are not walked.'
} else {
    $roots = @()
    if ($IndexPath -and $IndexPath.Count -gt 0) {
        $roots = @($IndexPath)
        Write-Host "Indexes limited to -IndexPath ($($roots -join ', ')). C:\Repo is not walked."
    } else {
        $roots = @($DefaultIndexRoot)
        Write-Host "Indexes limited to $DefaultIndexRoot (ticket workspaces only, not every repo under C:\Repo)."
    }
    $indexDirs = New-Object System.Collections.Generic.List[string]
    foreach ($root in $roots) {
        foreach ($dir in @(Get-IndexDirectories $root)) {
            if (-not $indexDirs.Contains($dir)) { $indexDirs.Add($dir) }
        }
    }
    if ($indexDirs.Count -eq 0) {
        Write-Host 'NOTICE  no .StarGate-SDD directory under the selected roots.'
    }
    foreach ($dir in $indexDirs) {
        Write-Host "REMOVE  $dir"
        if ($Yes) {
            Remove-TreeUnlinkJunctions $dir
            if (Test-Path -LiteralPath $dir) {
                Write-Host "NOTICE  could not fully remove $dir. Close MCP clients and re-run with -Yes."
            }
        }
    }
}

Write-Host ''
Write-Host 'Left in place: Node, Git, and the source checkout at C:\Repo\stargatesdd.'
Write-Host 'Left in place unless -Indexes was passed: per-repo .StarGate-SDD folders.'
Write-Host ''
Write-Host 'Next, open a new PowerShell window so PATH is fresh, then:'
Write-Host '  npx github:LivTech-Alora/stargatesdd setup'
Write-Host 'That command installs from GitHub, so it only sees this repo after the commit is pushed.'
exit 0
