# Write sha256sum-compatible lines next to the installer. Use UTF-8 without BOM.
[CmdletBinding()]
param([Parameter(Mandatory)][string] $Installer)

$ErrorActionPreference = 'Stop'
$file = Get-Item -LiteralPath $Installer
if ($file.PSIsContainer -or $file.Extension -ine '.exe') { throw 'Expected a Windows installer.' }
$files = @($file)
$latest = Join-Path $file.DirectoryName 'latest.yml'
if (Test-Path -LiteralPath $latest -PathType Leaf) { $files += Get-Item -LiteralPath $latest }
$lines = foreach ($asset in $files) {
    $stream = [IO.File]::OpenRead($asset.FullName)
    try {
        $sha = [Security.Cryptography.SHA256]::Create()
        try { $hash = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
        finally { $sha.Dispose() }
    } finally { $stream.Dispose() }
    "$hash  $($asset.Name)"
}
$path = Join-Path $file.DirectoryName 'SHA256SUMS.txt'
[IO.File]::WriteAllText($path, (($lines -join [char]10) + [char]10), [Text.UTF8Encoding]::new($false))
$path
