# Local Windows tests only. Neither build nor release invokes this script.
[CmdletBinding(SupportsShouldProcess, DefaultParameterSetName = 'Sign')]
param(
    [Parameter(Mandatory, ParameterSetName = 'Create')]
    [switch] $Create,

    [Parameter(Mandatory, ParameterSetName = 'Sign')]
    [ValidatePattern('^[A-Fa-f0-9]{40}$')]
    [string] $Thumbprint,

    [Parameter(Mandatory, ParameterSetName = 'Sign')]
    [string] $ExePath
)

$ErrorActionPreference = 'Stop'
$subject = 'CN=Folia Local Test Only'
$folder = Join-Path $PSScriptRoot '..\.test-data\signing'
if ($PSCmdlet.ParameterSetName -eq 'Create') {
    if (!$Create) { throw 'Use -Create to create a temporary local test certificate.' }
    if (!$PSCmdlet.ShouldProcess('Cert:\CurrentUser\My', 'Create 7-day Folia test certificate')) { return }
    $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $subject -HashAlgorithm SHA256 -KeyLength 2048 -KeyExportPolicy NonExportable -CertStoreLocation 'Cert:\CurrentUser\My' -NotAfter (Get-Date).AddDays(7)
    [void][IO.Directory]::CreateDirectory($folder)
    $publicFile = Join-Path $folder ($cert.Thumbprint + '.cer')
    Export-Certificate -Cert $cert -FilePath $publicFile -NoClobber | Out-Null
    [PSCustomObject]@{ Thumbprint = $cert.Thumbprint; PublicFile = $publicFile; Expires = $cert.NotAfter }
    return
}

$inputFile = Get-Item -LiteralPath $ExePath
if ($inputFile.PSIsContainer -or $inputFile.Extension -ine '.exe') { throw 'Expected an existing .exe file.' }
$destination = Join-Path $folder ($inputFile.BaseName + '-' + [guid]::NewGuid().ToString('N') + '.exe')
if (!$PSCmdlet.ShouldProcess($destination, 'Sign a separate test copy')) { return }
$cert = Get-Item -LiteralPath ("Cert:\CurrentUser\My\" + $Thumbprint)
if ($cert.Subject -ne $subject -or !$cert.HasPrivateKey -or $cert.NotAfter -le (Get-Date)) {
    throw 'Expected a non-expired Folia local test certificate with its private key.'
}
[void][IO.Directory]::CreateDirectory($folder)
[IO.File]::Copy($inputFile.FullName, $destination, $false)
$result = Set-AuthenticodeSignature -LiteralPath $destination -Certificate $cert -HashAlgorithm SHA256
if ($result.Status -ne 'Valid' -or $result.SignerCertificate.Thumbprint -ne $cert.Thumbprint) {
    throw ("Test signature is not valid. Check certificate trust. " + $result.StatusMessage)
}
$result | Select-Object Path, Status, SignerCertificate
