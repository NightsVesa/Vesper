param([Parameter(Mandatory)][ValidateSet('setup','restore')][string]$Action)
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
$legacyArguments = '--remote-debugging-address=127.0.0.1 --remote-debugging-port=19229'
$legacyMarker = 'Codex (Vesper local debugging)'
$legacyTarget = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\OpenAI.Codex_2p2nqsd0c76g0\chatgpt-desktop.exe'

$marker = 'Codex (Vesper auto-mount)'
$dataDir = Join-Path $env:LOCALAPPDATA 'CodexNovelPlugin'
$launcherExe = Join-Path $dataDir 'VesperCodex.exe'
$launcherCfg = Join-Path $dataDir 'launcher.cfg'
$cachedIcon = Join-Path $dataDir 'codex.ico'
$wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
$vbsLauncher = Join-Path $PSScriptRoot 'launch.vbs'
$vbsArguments = "//B `"$vbsLauncher`""
$controlScript = Join-Path $PSScriptRoot 'control.mjs'
$paths = foreach ($folder in 'DesktopDirectory','Programs') {
    Join-Path ([Environment]::GetFolderPath($folder)) 'Codex.lnk'
}

function Find-CodexAlias {
    $winApps = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps'
    $dirs = @(
        (Join-Path $winApps 'OpenAI.Codex_2p2nqsd0c76g0'),
        $winApps
    )
    foreach ($dir in $dirs) {
        if (-not (Test-Path -LiteralPath $dir -PathType Container)) { continue }
        try {
            $hit = Get-ChildItem -LiteralPath $dir -ErrorAction Stop |
                Where-Object { $_.Name -ieq 'chatgpt-desktop.exe' } |
                Select-Object -First 1
            if ($hit) { return $hit.FullName }
        } catch {}
    }
    return ''
}

function Find-Csc {
    $candidates = @(
        (Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
        (Join-Path $env:SystemRoot 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
    )
    foreach ($c in $candidates) {
        if (Test-Path -LiteralPath $c -PathType Leaf) { return $c }
    }
    return ''
}

function Remove-FileWithRetry([string]$Path) {
    for ($i = 0; $i -lt 12; $i++) {
        if (-not (Test-Path -LiteralPath $Path)) { return }
        try {
            Remove-Item -LiteralPath $Path -Force -ErrorAction Stop
            return
        } catch {
            if ($i -eq 11) { throw }
            Start-Sleep -Milliseconds 150
        }
    }
}

function Test-AnyVesperShortcut([string]$Path) {
    $link = $shell.CreateShortcut($Path)
    try {
        if ($link.Description -ceq $marker -and ($link.TargetPath -eq $launcherExe -or $link.TargetPath -eq $wscript)) { return $true }
        if ($link.Description -ceq $legacyMarker -and $link.TargetPath -eq $legacyTarget -and $link.Arguments -ceq $legacyArguments) { return $true }
        return $false
    } finally {
        [void][Runtime.InteropServices.Marshal]::ReleaseComObject($link)
    }
}

function Test-DesiredShortcut([string]$Path, [string]$Target, [string]$Args, [string]$IconLoc) {
    $link = $shell.CreateShortcut($Path)
    try {
        return (
            $link.Description -ceq $marker -and
            $link.TargetPath -eq $Target -and
            $link.Arguments -ceq $Args -and
            (-not $IconLoc -or $link.IconLocation -eq $IconLoc)
        )
    } finally {
        [void][Runtime.InteropServices.Marshal]::ReleaseComObject($link)
    }
}

function Build-NativeLauncher([string]$CscPath, [string]$OutExe, [string]$IconFile) {
    $cs = @'
using System;
using System.Diagnostics;
using System.IO;

static class Program {
    static string FindAlias() {
        string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string winApps = Path.Combine(localAppData, "Microsoft", "WindowsApps");
        string[] dirs = new string[] {
            Path.Combine(winApps, "OpenAI.Codex_2p2nqsd0c76g0"),
            winApps
        };
        foreach (string dir in dirs) {
            try {
                if (!Directory.Exists(dir)) continue;
                foreach (string entry in Directory.GetFileSystemEntries(dir)) {
                    if (string.Equals(Path.GetFileName(entry), "chatgpt-desktop.exe", StringComparison.OrdinalIgnoreCase)) {
                        return entry;
                    }
                }
            } catch { }
        }
        return null;
    }

    static string FindLatestControlScript() {
        try {
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            string cacheRoot = Path.Combine(home, ".codex", "plugins", "cache");
            if (!Directory.Exists(cacheRoot)) return null;
            string best = null;
            DateTime bestTime = DateTime.MinValue;
            foreach (string market in Directory.GetDirectories(cacheRoot)) {
                string pluginDir = Path.Combine(market, "stealth-novel");
                if (!Directory.Exists(pluginDir)) continue;
                foreach (string verDir in Directory.GetDirectories(pluginDir)) {
                    string candidate = Path.Combine(verDir, "skills", "novel-strip", "control.mjs");
                    if (File.Exists(candidate)) {
                        DateTime t = File.GetLastWriteTimeUtc(candidate);
                        if (t >= bestTime) {
                            bestTime = t;
                            best = candidate;
                        }
                    }
                }
            }
            return best;
        } catch {
            return null;
        }
    }

    [STAThread]
    static void Main() {
        string alias = FindAlias();
        if (!string.IsNullOrEmpty(alias)) {
            try {
                ProcessStartInfo app = new ProcessStartInfo();
                app.FileName = alias;
                app.Arguments = "--remote-debugging-address=127.0.0.1 --remote-debugging-port=19229";
                app.UseShellExecute = true;
                Process.Start(app);
            } catch { }
        }

        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string cfgPath = Path.Combine(baseDir, "launcher.cfg");
        string controlPath = null;
        string nodeExe = "node";
        try {
            if (File.Exists(cfgPath)) {
                string[] lines = File.ReadAllLines(cfgPath);
                if (lines.Length >= 1 && !string.IsNullOrWhiteSpace(lines[0])) controlPath = lines[0].Trim();
                if (lines.Length >= 2 && !string.IsNullOrWhiteSpace(lines[1]) && File.Exists(lines[1].Trim())) nodeExe = lines[1].Trim();
            }
        } catch { }

        if (string.IsNullOrEmpty(controlPath) || !File.Exists(controlPath)) {
            controlPath = FindLatestControlScript();
        }
        if (string.IsNullOrEmpty(controlPath) || !File.Exists(controlPath)) return;

        try {
            ProcessStartInfo attach = new ProcessStartInfo();
            attach.FileName = nodeExe;
            attach.Arguments = "\"" + controlPath + "\" attach";
            attach.WorkingDirectory = Path.GetDirectoryName(controlPath);
            attach.UseShellExecute = false;
            attach.CreateNoWindow = true;
            attach.WindowStyle = ProcessWindowStyle.Hidden;
            Process.Start(attach);
        } catch { }
    }
}
'@
    $tempCs = Join-Path $dataDir ("VesperCodex-" + [guid]::NewGuid() + '.cs')
    $tempExe = Join-Path $dataDir ("VesperCodex-" + [guid]::NewGuid() + '.exe')
    try {
        [IO.File]::WriteAllText($tempCs, $cs, (New-Object System.Text.UTF8Encoding($false)))
        $cscArgs = @('/nologo', '/target:winexe', '/optimize+', "/out:$tempExe")
        if ($IconFile -and (Test-Path -LiteralPath $IconFile -PathType Leaf)) {
            $cscArgs += "/win32icon:$IconFile"
        }
        $cscArgs += $tempCs
        $null = & $CscPath @cscArgs 2>&1
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $tempExe -PathType Leaf)) {
            throw "csc failed with exit code $LASTEXITCODE"
        }
        if (Test-Path -LiteralPath $OutExe) { Remove-FileWithRetry $OutExe }
        [IO.File]::Move($tempExe, $OutExe)
    } finally {
        if (Test-Path -LiteralPath $tempCs) { Remove-Item -LiteralPath $tempCs -Force -ErrorAction SilentlyContinue }
        if (Test-Path -LiteralPath $tempExe) { Remove-Item -LiteralPath $tempExe -Force -ErrorAction SilentlyContinue }
    }
}

# Preflight both locations. A same-named link created or edited by the user is not ours.
$ours = @()
foreach ($path in $paths) {
    if (Test-Path -LiteralPath $path) {
        if (-not (Test-AnyVesperShortcut $path)) {
            if ($Action -eq 'setup') { Write-Output 'conflict'; exit 0 }
            continue
        }
        $ours += $path
    }
}
if ($Action -eq 'restore') {
    foreach ($path in $ours) { Remove-FileWithRetry $path }
    foreach ($artifact in @($launcherExe, $launcherCfg, $cachedIcon)) {
        if (Test-Path -LiteralPath $artifact) {
            try { Remove-FileWithRetry $artifact } catch {}
        }
    }
    Write-Output 'restored'
    exit 0
}

$alias = Find-CodexAlias
if (-not $alias) { Write-Output 'no-alias'; exit 0 }
if (-not (Test-Path -LiteralPath $controlScript -PathType Leaf)) { throw 'Missing control.mjs' }

if (-not (Test-Path -LiteralPath $dataDir -PathType Container)) {
    New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
}

# Cache icon locally so Windows Store updates cleaning old WindowsApps folders never break the icon.
$iconLocation = ''
$package = Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue | Select-Object -First 1
if ($package -and $package.InstallLocation) {
    $pkgIco = Join-Path $package.InstallLocation 'app\resources\chatgpt-app-light.ico'
    $pkgExe = Join-Path $package.InstallLocation 'app\ChatGPT.exe'
    if (Test-Path -LiteralPath $pkgIco -PathType Leaf) {
        Copy-Item -LiteralPath $pkgIco -Destination $cachedIcon -Force
        $iconLocation = "$cachedIcon,0"
    } elseif (Test-Path -LiteralPath $pkgExe -PathType Leaf) {
        $iconLocation = "$pkgExe,0"
    }
}
if (-not $iconLocation -and (Test-Path -LiteralPath $cachedIcon -PathType Leaf)) {
    $iconLocation = "$cachedIcon,0"
}

$nodePath = 'node'
$nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
if ($nodeCmd) {
    $nodePath = $nodeCmd.Source
    try {
        # Resolve symlinks/junctions (e.g. fnm/nvm ephemeral multishell paths) to the permanent node.exe.
        $realNode = (& $nodeCmd.Source -e "console.log(require('fs').realpathSync(process.execPath))" 2>$null | Select-Object -First 1)
        if ($realNode) {
            $realNode = $realNode.Trim()
            if (Test-Path -LiteralPath $realNode -PathType Leaf) {
                $nodePath = $realNode
            }
        }
    } catch {}
}
[IO.File]::WriteAllText($launcherCfg, "$controlScript`r`n$nodePath`r`n", (New-Object System.Text.UTF8Encoding($false)))

$mode = 'ready-vbs'
$target = $wscript
$arguments = $vbsArguments
$workDir = $PSScriptRoot
$csc = Find-Csc
if ($csc) {
    try {
        Build-NativeLauncher -CscPath $csc -OutExe $launcherExe -IconFile $cachedIcon
        $target = $launcherExe
        $arguments = ''
        $workDir = $dataDir
        if (Test-Path -LiteralPath $cachedIcon -PathType Leaf) {
            $iconLocation = "$launcherExe,0"
        }
        $mode = 'ready'
    } catch {
        if (-not (Test-Path -LiteralPath $vbsLauncher -PathType Leaf)) { throw }
    }
} else {
    if (-not (Test-Path -LiteralPath $vbsLauncher -PathType Leaf)) { throw 'Missing launch.vbs' }
}

$created = @()
try {
    foreach ($path in $paths) {
        if (($path -in $ours) -and (Test-DesiredShortcut $path $target $arguments $iconLocation)) { continue }
        # Publish only a complete, verified link.
        $temp = Join-Path (Split-Path -Parent $path) ("Vesper-" + [guid]::NewGuid() + '.lnk')
        try {
            $link = $shell.CreateShortcut($temp)
            try {
                $link.TargetPath = $target
                $link.Arguments = $arguments
                $link.WorkingDirectory = $workDir
                if ($iconLocation) { $link.IconLocation = $iconLocation }
                $link.Description = $marker
                $link.Save()
            } finally {
                [void][Runtime.InteropServices.Marshal]::ReleaseComObject($link)
            }
            if (-not (Test-DesiredShortcut $temp $target $arguments $iconLocation)) { throw 'Shortcut verification failed' }
            if ($path -in $ours) { Remove-FileWithRetry $path }
            [IO.File]::Move($temp, $path)
            $created += $path
        } finally {
            if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue }
        }
    }
} catch {
    foreach ($path in $created) {
        if (Test-DesiredShortcut $path $target $arguments $iconLocation) { Remove-Item -LiteralPath $path -Force }
    }
    throw
}
Write-Output $mode
