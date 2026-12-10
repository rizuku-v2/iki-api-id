<#
.SYNOPSIS
    NusaData Auto-Unpack & Run Bundle Inspector (PowerShell 5.1 & PowerShell 7+ Cross-OS)
.DESCRIPTION
    Mencari dan mengekstrak file ZIP nusadata-bundle-inspector di folder proyek,
    memverifikasi integritas arsip, lalu langsung menjalankan node scripts/inspect-bundles.mjs.
    Mendukung mode otomatis (CLI argumen) dan mode interaktif (back / 0 / batal / Ctrl+C).
.EXAMPLE
    .\unpack-and-inspect.ps1
.EXAMPLE
    .\unpack-and-inspect.ps1 -ZipPath ".\nusadata-bundle-inspector.zip" -RemoveZip
.EXAMPLE
    .\unpack-and-inspect.ps1 -Interactive
#>

[CmdletBinding()]
param(
    [string]$ZipPath = "",
    [string]$ScriptPath = "scripts/inspect-bundles.mjs",
    [switch]$RemoveZip,
    [switch]$NoRun,
    [switch]$Interactive,
    [switch]$Help
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$ACTION_CANCEL = "__NUSADATA_CANCEL__"
$ACTION_BACK = "__NUSADATA_BACK__"

function Show-Help {
    Write-Host ""
    Write-Host "NusaData Unpack & Run Helper (by RizukiDesz)" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Penggunaan:"
    Write-Host "  .\unpack-and-inspect.ps1                         Auto-detect ZIP terbaru, unpack, lalu jalankan node"
    Write-Host "  .\unpack-and-inspect.ps1 -ZipPath <file.zip>     Unpack ZIP tertentu lalu jalankan script"
    Write-Host "  .\unpack-and-inspect.ps1 -RemoveZip              Hapus file ZIP setelah berhasil di-unpack"
    Write-Host "  .\unpack-and-inspect.ps1 -NoRun                  Hanya unpack tanpa menjalankan node"
    Write-Host "  .\unpack-and-inspect.ps1 -Interactive            Jalankan mode interaktif (back / 0 / batal)"
    Write-Host "  .\unpack-and-inspect.ps1 -Help                   Tampilkan bantuan ini"
    Write-Host ""
}

function Read-SafePrompt {
    param(
        [Parameter(Mandatory = $true)][string]$Question,
        [bool]$AllowBack = $false,
        [string]$DefaultValue = ""
    )

    $hints = New-Object System.Collections.Generic.List[string]
    if ($AllowBack) { $hints.Add("back=mundur") }
    $hints.Add("0/batal=keluar")

    $suffix = if ($DefaultValue) { " [$DefaultValue]" } else { "" }
    $promptText = "$Question$suffix ($($hints -join ', '))"

    try {
        $raw = Read-Host -Prompt $promptText
    }
    catch {
        return $ACTION_CANCEL
    }

    if ($null -eq $raw) {
        return $ACTION_CANCEL
    }

    $trimmed = $raw.Trim()
    $lower = $trimmed.ToLowerInvariant()

    if ($lower -in @("0", "batal", "exit", "quit")) {
        return $ACTION_CANCEL
    }
    if ($AllowBack -and ($lower -in @("back", "mundur", "b"))) {
        return $ACTION_BACK
    }
    if (-not $trimmed -and $DefaultValue) {
        return $DefaultValue
    }
    return $trimmed
}

function Resolve-NormalizedPath {
    param([Parameter(Mandatory = $true)][string]$RelativeOrFull)
    if ([System.IO.Path]::IsPathRooted($RelativeOrFull)) {
        return [System.IO.Path]::GetFullPath($RelativeOrFull)
    }
    $cwd = (Get-Location).ProviderPath
    $combined = Join-Path $cwd $RelativeOrFull
    return [System.IO.Path]::GetFullPath($combined)
}

function Find-CandidateZips {
    param(
        [Parameter(Mandatory = $true)][string]$RootDir,
        [string]$Pattern = "nusadata-bundle-inspector*.zip"
    )
    $matches = @(Get-ChildItem -LiteralPath $RootDir -File -Filter $Pattern -ErrorAction SilentlyContinue |
        Sort-Object -Property LastWriteTimeUtc -Descending)
    return $matches
}

function Test-ZipIntegrity {
    param([Parameter(Mandatory = $true)][string]$FullZipPath)

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = $null
    try {
        $archive = [System.IO.Compression.ZipFile]::OpenRead($FullZipPath)
        $entryNames = New-Object System.Collections.Generic.List[string]
        foreach ($entry in $archive.Entries) {
            $name = $entry.FullName
            if ($name.StartsWith("/") -or $name.StartsWith("\") -or $name.Contains("..")) {
                throw "Path tidak aman terdeteksi di dalam ZIP: $name"
            }
            $entryNames.Add($name)
        }
        return @($entryNames.ToArray())
    }
    finally {
        if ($null -ne $archive) {
            $archive.Dispose()
        }
    }
}

function Invoke-UnpackAndRun {
    param(
        [string]$TargetZipFullPath = "",
        [Parameter(Mandatory = $true)][string]$RootDir,
        [Parameter(Mandatory = $true)][string]$TargetScriptRelPath,
        [bool]$ShouldRemoveZip = $false,
        [bool]$ShouldSkipRun = $false
    )

    if ($TargetZipFullPath) {
        if (-not (Test-Path -LiteralPath $TargetZipFullPath -PathType Leaf)) {
            throw "File ZIP tidak ditemukan: $TargetZipFullPath"
        }

        Write-Host "[1/3] Memverifikasi ZIP: $(Split-Path -Leaf $TargetZipFullPath)" -ForegroundColor Cyan
        $entries = @(Test-ZipIntegrity -FullZipPath $TargetZipFullPath)
        Write-Host "      Valid ($($entries.Count) entri): $($entries -join ', ')" -ForegroundColor DarkGray

        Write-Host "[2/3] Mengekstrak ke folder proyek: $RootDir" -ForegroundColor Cyan
        Expand-Archive -LiteralPath $TargetZipFullPath -DestinationPath $RootDir -Force

        if ($ShouldRemoveZip) {
            Remove-Item -LiteralPath $TargetZipFullPath -Force
            Write-Host "      File ZIP dihapus sesuai opsi -RemoveZip." -ForegroundColor DarkGray
        }
    }
    else {
        Write-Host "[1/3] Tidak ada file ZIP baru, langsung memakai script yang sudah ada." -ForegroundColor Yellow
    }

    if ($ShouldSkipRun) {
        Write-Host "[3/3] Selesai unpack (-NoRun aktif, eksekusi Node dilewati)." -ForegroundColor Green
        return 0
    }

    $scriptFullPath = Resolve-NormalizedPath -RelativeOrFull $TargetScriptRelPath
    if (-not (Test-Path -LiteralPath $scriptFullPath -PathType Leaf)) {
        throw "Script tidak ditemukan setelah unpack: $scriptFullPath"
    }

    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if ($null -eq $nodeCmd) {
        throw "Node.js tidak ditemukan di PATH. Pastikan Node.js >= 20 terinstall."
    }

    Write-Host "[3/3] Menjalankan: node $TargetScriptRelPath" -ForegroundColor Green
    Write-Host "------------------------------------------------------------" -ForegroundColor DarkGray
    & node $scriptFullPath
    $exitCode = if ($null -ne $LASTEXITCODE) { [int]$LASTEXITCODE } else { 0 }
    Write-Host "------------------------------------------------------------" -ForegroundColor DarkGray

    if ($exitCode -ne 0) {
        Write-Host "Script selesai dengan exit code $exitCode." -ForegroundColor Red
    }
    else {
        Write-Host "Selesai! Cek hasil lengkap di folder logs/." -ForegroundColor Green
    }
    return $exitCode
}

function Start-InteractiveWizard {
    param(
        [Parameter(Mandatory = $true)][string]$RootDir,
        [Parameter(Mandatory = $true)][string]$DefaultScriptPath
    )

    $allZips = @(Get-ChildItem -LiteralPath $RootDir -File -Filter "*.zip" -ErrorAction SilentlyContinue |
        Sort-Object -Property LastWriteTimeUtc -Descending)

    $step = 0
    $selectedZip = ""
    $shouldRemove = $false
    $shouldRun = $true

    while ($step -ge 0 -and $step -lt 4) {
        if ($step -eq 0) {
            Write-Host ""
            Write-Host "=== NusaData Interactive Unpack & Run ===" -ForegroundColor Cyan
            if ($allZips.Count -gt 0) {
                for ($i = 0; $i -lt $allZips.Count; $i++) {
                    Write-Host ("  {0}. {1}" -f ($i + 1), $allZips[$i].Name)
                }
                Write-Host ("  {0}. Lewati unpack (langsung jalankan {1})" -f ($allZips.Count + 1), $DefaultScriptPath)
                Write-Host "  0. Batal / Keluar"

                $pick = Read-SafePrompt -Question "Pilih nomor ZIP" -AllowBack $false -DefaultValue "1"
                if ($pick -eq $ACTION_CANCEL) {
                    Write-Host "Dibatalkan." -ForegroundColor Yellow
                    return 0
                }

                $num = 0
                if ([int]::TryParse($pick, [ref]$num)) {
                    if ($num -ge 1 -and $num -le $allZips.Count) {
                        $selectedZip = $allZips[$num - 1].FullName
                        $step = 1
                        continue
                    }
                    if ($num -eq ($allZips.Count + 1)) {
                        $selectedZip = ""
                        $shouldRemove = $false
                        $step = 2
                        continue
                    }
                }
                Write-Host "Pilihan tidak valid. Masukkan angka yang tersedia." -ForegroundColor Red
            }
            else {
                Write-Host "Belum ada file .zip di folder: $RootDir" -ForegroundColor Yellow
                $manual = Read-SafePrompt -Question "Masukkan path file ZIP (atau ketik 'skip' untuk langsung run)" -AllowBack $false -DefaultValue "skip"
                if ($manual -eq $ACTION_CANCEL) {
                    Write-Host "Dibatalkan." -ForegroundColor Yellow
                    return 0
                }
                if ($manual.ToLowerInvariant() -eq "skip") {
                    $selectedZip = ""
                    $shouldRemove = $false
                    $step = 2
                }
                else {
                    $resolved = Resolve-NormalizedPath -RelativeOrFull $manual
                    if (-not (Test-Path -LiteralPath $resolved -PathType Leaf)) {
                        Write-Host "File tidak ditemukan: $resolved" -ForegroundColor Red
                        continue
                    }
                    $selectedZip = $resolved
                    $step = 1
                }
            }
        }
        elseif ($step -eq 1) {
            $ans = Read-SafePrompt -Question "Hapus file ZIP setelah berhasil di-unpack? (y/n)" -AllowBack $true -DefaultValue "n"
            if ($ans -eq $ACTION_CANCEL) {
                Write-Host "Dibatalkan." -ForegroundColor Yellow
                return 0
            }
            if ($ans -eq $ACTION_BACK) {
                $step = 0
                continue
            }
            $shouldRemove = ($ans.ToLowerInvariant() -in @("y", "ya", "yes"))
            $step = 2
        }
        elseif ($step -eq 2) {
            $ans = Read-SafePrompt -Question "Langsung jalankan 'node $DefaultScriptPath' setelah unpack? (y/n)" -AllowBack $true -DefaultValue "y"
            if ($ans -eq $ACTION_CANCEL) {
                Write-Host "Dibatalkan." -ForegroundColor Yellow
                return 0
            }
            if ($ans -eq $ACTION_BACK) {
                $step = if ($selectedZip) { 1 } else { 0 }
                continue
            }
            $shouldRun = ($ans.ToLowerInvariant() -in @("y", "ya", "yes"))
            $step = 3
        }
        elseif ($step -eq 3) {
            $zipLabel = if ($selectedZip) { Split-Path -Leaf $selectedZip } else { "(skip unpack)" }
            Write-Host ""
            Write-Host "Ringkasan Aksi:" -ForegroundColor Cyan
            Write-Host "  ZIP         : $zipLabel"
            Write-Host "  Hapus ZIP   : $shouldRemove"
            Write-Host "  Jalankan JS : $shouldRun ($DefaultScriptPath)"

            $confirm = Read-SafePrompt -Question "Lanjut eksekusi? (y/n)" -AllowBack $true -DefaultValue "y"
            if ($confirm -eq $ACTION_CANCEL) {
                Write-Host "Dibatalkan." -ForegroundColor Yellow
                return 0
            }
            if ($confirm -eq $ACTION_BACK) {
                $step = 2
                continue
            }
            if ($confirm.ToLowerInvariant() -notin @("y", "ya", "yes")) {
                Write-Host "Dibatalkan oleh pengguna." -ForegroundColor Yellow
                return 0
            }

            return (Invoke-UnpackAndRun `
                -TargetZipFullPath $selectedZip `
                -RootDir $RootDir `
                -TargetScriptRelPath $DefaultScriptPath `
                -ShouldRemoveZip $shouldRemove `
                -ShouldSkipRun (-not $shouldRun))
        }
    }
    return 0
}

try {
    if ($Help) {
        Show-Help
        exit 0
    }

    $rootDir = (Get-Location).ProviderPath

    if ($Interactive) {
        $code = Start-InteractiveWizard -RootDir $rootDir -DefaultScriptPath $ScriptPath
        exit $code
    }

    $resolvedZip = ""
    if ($ZipPath) {
        $resolvedZip = Resolve-NormalizedPath -RelativeOrFull $ZipPath
    }
    else {
        $candidates = @(Find-CandidateZips -RootDir $rootDir -Pattern "nusadata-bundle-inspector*.zip")
        if ($candidates.Count -ge 1) {
            $resolvedZip = $candidates[0].FullName
            if ($candidates.Count -gt 1) {
                Write-Host "Ditemukan $($candidates.Count) ZIP cocok, memakai yang terbaru: $($candidates[0].Name)" -ForegroundColor Yellow
            }
        }
        else {
            $scriptExists = Test-Path -LiteralPath (Resolve-NormalizedPath -RelativeOrFull $ScriptPath) -PathType Leaf
            if ($scriptExists) {
                $resolvedZip = ""
            }
            else {
                Write-Host "ZIP 'nusadata-bundle-inspector*.zip' tidak ditemukan di $rootDir." -ForegroundColor Yellow
                Write-Host "Beralih ke mode interaktif..." -ForegroundColor Cyan
                $code = Start-InteractiveWizard -RootDir $rootDir -DefaultScriptPath $ScriptPath
                exit $code
            }
        }
    }

    $exitCode = Invoke-UnpackAndRun `
        -TargetZipFullPath $resolvedZip `
        -RootDir $rootDir `
        -TargetScriptRelPath $ScriptPath `
        -ShouldRemoveZip ([bool]$RemoveZip) `
        -ShouldSkipRun ([bool]$NoRun)
    exit $exitCode
}
catch [System.Management.Automation.PipelineStoppedException] {
    Write-Host ""
    Write-Host "[Dibatalkan oleh pengguna - Ctrl+C]" -ForegroundColor Yellow
    exit 0
}
catch {
    Write-Host ""
    Write-Host "[ERROR] $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
