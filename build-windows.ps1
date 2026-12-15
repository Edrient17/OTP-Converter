param(
    [string]$SdkPath
)

# Build the x64 desktop app. Use -SdkPath for a completely offline build.
$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $compiler -PathType Leaf)) {
    throw 'The .NET Framework C# compiler for 64-bit Windows was not found.'
}
& node (Join-Path $PSScriptRoot 'build.cjs')
if ($LASTEXITCODE -ne 0) { throw 'The HTML build failed.' }

$version = '1.0.3351.48'
$archiveHash = 'AD98E9D951361E62B6EDC137273EC1787242C5C28539C1A101F98A1E07D060F9'
$sdkFiles = [ordered]@{
    'lib\net462\Microsoft.Web.WebView2.Core.dll' = '4DB5DF6A1DC787B96F16A4363282125A6AD4C51F46F6055F08B49F621E025826'
    'lib\net462\Microsoft.Web.WebView2.WinForms.dll' = '829F067BDC37D3C7DAAE8AF1A01D53C9DF61227AA6000E981D563B7919740F97'
    'runtimes\win-x64\native\WebView2Loader.dll' = '2D64A312551930DC56612CF358FCFD23133C0596A88C3EC1C467C392FF00B493'
    'LICENSE.txt' = '0AF8F1B807512AAE39C2AC1AA4D0CAE65CABECB6FD554B8439A5162A0D6ECA55'
    'NOTICE.txt' = '106423785C5B7EBA0A8E61D1837F2132E9C828E20AD530F565D981C1DF60DD90'
}

function Assert-ConverterFileHash([string]$File, [string]$Expected) {
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $File).Hash -ne $Expected) {
        throw "SHA-256 mismatch for $File. Check the WebView2 SDK version and source."
    }
}

if (!$SdkPath) {
    $cache = Join-Path $PSScriptRoot '.build'
    $SdkPath = Join-Path $cache "webview2-$version"
    if (!(Test-Path -LiteralPath $SdkPath -PathType Container)) {
        $null = New-Item -ItemType Directory -Path $cache -Force
        $archive = Join-Path $cache "webview2-$version.zip"
        $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
        Write-Output "Downloading Microsoft.Web.WebView2 $version from NuGet."
        Invoke-WebRequest -Uri $url -OutFile $archive -UseBasicParsing
        Assert-ConverterFileHash $archive $archiveHash
        Expand-Archive -LiteralPath $archive -DestinationPath $SdkPath
    }
}
$sdk = (Resolve-Path -LiteralPath $SdkPath).Path
foreach ($item in $sdkFiles.GetEnumerator()) {
    Assert-ConverterFileHash (Join-Path $sdk $item.Key) $item.Value
}

$core = Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.WinForms.dll'
$loader = Join-Path $sdk 'runtimes\win-x64\native\WebView2Loader.dll'
$html = Join-Path $PSScriptRoot 'dist\OTP-Converter.html'
$hostCode = Join-Path $PSScriptRoot 'src\Host.cs'
$icon = Join-Path $PSScriptRoot 'src\icon.ico'
$dest = Join-Path $PSScriptRoot 'dist\OTP-Converter'
$null = New-Item -ItemType Directory -Path $dest -Force
$exe = Join-Path $dest 'OTP-Converter.exe'
$options = @(
    '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001',
    '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll',
    "/reference:$core", "/reference:$forms", "/resource:$html,app.html",
    "/win32icon:$icon", "/out:$exe"
)
& $compiler @options $hostCode
if ($LASTEXITCODE -ne 0) { throw 'The Windows build failed.' }
Copy-Item -LiteralPath $core,$forms,$loader -Destination $dest -Force
foreach ($file in @('LICENSE.txt', 'NOTICE.txt')) {
    Copy-Item -LiteralPath (Join-Path $sdk $file) -Destination (Join-Path $dest "WebView2-$file") -Force
}
foreach ($file in @('LICENSE', 'README.md', 'THIRD_PARTY_NOTICES.md', 'SECURITY.md', 'BUILDING.md')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $dest -Force
}
foreach ($file in @('jsQR-LICENSE.txt', 'qrcode-LICENSE.txt')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "vendor\$file") -Destination $dest -Force
}
$docs = Join-Path $dest 'docs'
$null = New-Item -ItemType Directory -Path $docs -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'docs\preview.png') -Destination $docs -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'docs\preview-dark.png') -Destination $docs -Force
Write-Output $exe
