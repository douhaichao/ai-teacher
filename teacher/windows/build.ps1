param(
 [Parameter(Mandatory=$true)][string]$OutputDir,
 [string]$Runtime=$env:AT_RUNTIME
)
$ErrorActionPreference='Stop'
if(!$OutputDir){throw 'Choose output directory'}
$dir=[IO.Path]::GetFullPath($OutputDir)
$root=$PSScriptRoot
$info=[IO.File]::ReadAllText((Join-Path $root 'Version.cs'))
$product=[regex]::Match($info,'const string Name="([^"]+)"').Groups[1].Value
$version=[regex]::Match($info,'const string Version="([0-9.]+-preview[.][0-9]+)"').Groups[1].Value
if(!$product -or $product.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0 -or !$version){throw 'Invalid product metadata'}
$base=Join-Path $dir $product
if(!$Runtime){throw 'Specify a reviewed portable runtime'}
if(Test-Path -LiteralPath $dir){throw 'Use a new output directory outside the checkout'}
$desktop=(Resolve-Path -LiteralPath "$root\..\desktop").Path
$target=Join-Path $desktop 'target'
& cargo build --manifest-path "$desktop\Cargo.toml" --target-dir $target --locked --release --target x86_64-pc-windows-msvc
if($LASTEXITCODE){throw 'Tauri desktop build failed'}
$client=Join-Path $target 'x86_64-pc-windows-msvc\release\zhiban-desktop.exe'
$metadata=[Diagnostics.FileVersionInfo]::GetVersionInfo($client)
if($metadata.FileVersion -ne $version -or $metadata.FileDescription -ne $product){throw 'Tauri version or product name does not match the installer'}
& python -B -I -X utf8 "$root\stage.py" $base $Runtime
if($LASTEXITCODE){throw 'Staging failed'}
$sig=Get-AuthenticodeSignature -LiteralPath (Join-Path $base 'node\node.exe')
if($sig.Status -ne 'Valid'){throw 'Node signature check failed'}
Copy-Item -LiteralPath $client -Destination "$base\$product.exe"
$csc="$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$flags=@('/nologo','/target:winexe','/platform:x64','/codepage:65001','/optimize+','/r:System.Drawing.dll','/r:System.Windows.Forms.dll',"/win32manifest:$root\app.manifest","/win32icon:$root\icon.ico")
$zip=Join-Path $dir "$product-$version-win-x64.zip"
$installer=Join-Path $dir "$product-Setup-$version-win-x64.exe"
$build=Join-Path $dir 'build'
[void][IO.Directory]::CreateDirectory($build)
& python -B -X utf8 "$root\bundle.py" $base $zip
if($LASTEXITCODE){throw 'Archive creation failed'}
$hash=(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
[IO.File]::WriteAllText("$build\Payload.cs",'static class Payload { public const string Hash="'+$hash+'"; }')
& python -B -c 'import sys,zipfile,pathlib; pathlib.Path(sys.argv[2]).write_bytes(bytes([10]).join(n.encode() for n in zipfile.ZipFile(sys.argv[1]).namelist()))' $zip "$build\files.txt"
if($LASTEXITCODE){throw 'Invalid ZIP file'}
$shared=@('/r:System.IO.Compression.dll','/r:Microsoft.CSharp.dll')
& $csc @flags @shared '/define:REMOVE' "/resource:$build\files.txt,files.txt" "/out:$build\Remove.exe" "$root\Version.cs" "$root\Setup.cs"
if($LASTEXITCODE){throw 'Maintenance utility build failed'}
& $csc @flags @shared /define:INSTALLER "/resource:$zip,bundle.zip" "/resource:$build\Remove.exe,remove.exe" "/out:$installer" "$root\Version.cs" "$build\Payload.cs" "$root\Setup.cs"
if($LASTEXITCODE){throw 'Installer build failed'}
$lines=foreach($file in $installer,$zip){
    (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()+'  '+[IO.Path]::GetFileName($file)
}
[IO.File]::WriteAllLines("$dir\SHA256SUMS.txt",[string[]]$lines,[Text.UTF8Encoding]::new($false))
$lines
