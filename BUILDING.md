# Building OTP Converter

Run these commands in the repository root. Only use the synthetic fixtures under `tests/fixtures` for development, screenshots and bug reports. A real export can give anyone who reads it access to your OTP secrets.

## Standalone HTML

Use Node.js 20 or newer. The browser libraries and their licenses are included under `vendor`. The HTML build needs no package installation or network connection.

```sh
node tests/parser-test.js
node build.cjs
```

Open `dist/OTP-Converter.html` in a current desktop browser. The builder embeds both QR libraries, the application code, license notices and the synthetic demo QR. It calculates SHA-256 hashes of the embedded scripts for the Content Security Policy. Edit the source files and rebuild to keep those hashes in sync.

## Windows desktop app

Use 64-bit Windows, PowerShell 5.1 or newer, Node.js and the .NET Framework C# compiler at `%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe`. The app runs on the Microsoft Edge WebView2 Runtime.

```powershell
.\build-windows.ps1
```

This also rebuilds the HTML. On the first build, the script downloads Microsoft.Web.WebView2 SDK 1.0.3351.48 from NuGet, verifies the package SHA-256 digest and extracts it under `.build`. Later builds reuse that directory. The script checks the digests of the three required DLLs and both SDK notices before use.

For a fully offline build, supply the folder containing an extracted copy of the same SDK. The folder must contain `lib`, `runtimes`, `LICENSE.txt` and `NOTICE.txt`.

```powershell
.\build-windows.ps1 -SdkPath 'C:\SDKs\Microsoft.Web.WebView2.1.0.3351.48'
```

The compiler embeds the HTML as an assembly resource. Run `dist\OTP-Converter\OTP-Converter.exe` and keep the DLLs in that folder. The build does not sign the executable. Close any running copy before rebuilding.

## Before sharing a build

1. Start from a clean checkout. Run the parser tests and build both versions.
2. Disconnect the network. Open each version and read `tests/fixtures/single.png`. Check that the demo account appears. Read the same image again to verify duplicate handling.
3. Import `part1.png` and `part2.png` together and verify six accounts. Check that the app rejects `broken.png` and `unrelated.png`.
4. Use only the demo data to test exporting a QR and reading it back. Clear the account list when finished.
5. Distribute the standalone HTML or the entire `dist/OTP-Converter` folder with its DLLs, license and notices. Keep local caches and private test data out of the release.

## Optional browser tests

After building the HTML, use a locally installed Edge browser and the Playwright Core test dependency. Installing the optional test package requires registry access. Neither application build depends on it.

```sh
npm install --no-save --package-lock=false --ignore-scripts playwright-core@1.55.0
node tests/browser.cjs
node tests/theme.cjs
node tests/transfer.cjs
node tests/import-report.cjs
```

Set the BROWSER_CHANNEL environment variable to chrome to use Chrome. The browser context runs offline with synthetic QR images and mock camera and clipboard APIs. The test checks generated QR codes by scanning them again. It saves sample screenshots under dist.
