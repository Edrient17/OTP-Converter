# OTP Converter

Move accounts between compatible authenticator apps. Convert setup and transfer QR codes into individual QR codes, Base32 setup keys, or `otpauth://` URIs. Everything runs offline on your device.

**[Download for Windows x64](https://github.com/Edrient17/OTP-Converter/releases/latest/download/OTP-Converter-Windows-x64.zip)** · **[Download standalone HTML](https://github.com/Edrient17/OTP-Converter/releases/latest/download/OTP-Converter.html)** · [Release notes and checksums](https://github.com/Edrient17/OTP-Converter/releases/latest)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview-dark.png">
  <img alt="OTP Converter showing the sample account and three available output formats" src="docs/preview.png">
</picture>

## Get started

- **Windows x64** — Extract the full Windows ZIP, keep the DLLs beside `OTP-Converter.exe`, and launch the executable. It requires the Microsoft Edge WebView2 Runtime and .NET Framework 4.6.2 or later.
- **Browser** — Open `OTP-Converter.html` locally in a current desktop browser such as Edge or Chrome. The file includes both QR libraries. No install, account, or web server is required.
- **From source** — Run `node build.cjs` with Node.js 20 or later and open `dist/OTP-Converter.html`. See [Building OTP Converter](BUILDING.md) for tests and the Windows build.

Start with **Try a sample QR code**. The sample is public test data. Never use its key to secure an account.

### Appearance

Use the sun and moon buttons next to **How to use** to choose Light or Dark. The app follows your system theme until you make a choice. Switching themes keeps imported accounts in place and leaves setup QR codes black on white.

Only the theme name is saved as a preference. Windows uses `%LOCALAPPDATA%\OTP-Converter\theme.txt`. The browser uses local storage when available.

## Transfer your own accounts

1. Look for **Show QR code**, **Export**, or **Transfer accounts** in your authenticator. You can also use a site's original setup QR code.
2. Use **Scan with camera** for one QR at a time, **Choose images** for single codes or grids, or **Paste URIs** for one OTP link per line. The app detects the format automatically. For a numbered multi-part transfer, read each part and check the missing-part indicator.
3. Select a format above the accounts and transfer one account at a time.

| Format | Use it when… | What to do |
| --- | --- | --- |
| Setup key | The new app offers manual entry | Copy the Base32 key and match the type, algorithm, digits, and period or counter. |
| QR code | The new app has a scanner | Select **Show QR** and scan the code with your new device. Use **Previous** and **Next** to switch accounts. |
| OTP URI | The app accepts an OTP setup link | Paste the URI into its import field. Keep it out of browsers, chats, and search bars. |

4. Verify access before removing your original setup. For TOTP, compare codes during the same time window. For HOTP, keep the counter in sync and avoid advancing the original after transfer.
5. Choose **Clear all**, close the app, and remove any saved QR image copies you no longer need. Keep your recovery codes somewhere safe.

## Compatibility

Compatibility depends on what the QR contains. You do not need to pick an app or a vendor.

| Input | Supported content |
| --- | --- |
| Standard setup QR | A single [TOTP or HOTP setup URI](https://github.com/google/google-authenticator/wiki/Key-Uri-Format) from a site or authenticator. |
| Transfer QR | Compatible `otpauth-migration://offline` exports, including Google Authenticator multi-account and multi-part codes. |
| Grid of QR codes | An image containing separate setup or transfer codes. For example, [Ente Auth's Plain HTML export](https://ente.com/help/auth/faq/) displays an individual QR for each account. Select a local screenshot of the codes. HTML files cannot be imported directly. |
| OTP URI list | Up to 100 links per paste, one per line. Only explicit OTP URIs are accepted. |

Grid detection is best effort and processes up to 20 QR codes per image. Check the imported account count against the source. Crop missing QR codes into individual images and import them again. The app skips exact duplicates. Keep QR images out of shared folders and cloud photo backups.

- Supports TOTP and HOTP with SHA-1, SHA-256, or SHA-512 and 6 or 8 digits. MD5 entries are marked unsupported. HOTP counters are handled without converting them to floating-point numbers.
- If the TOTP period is missing, OTP Converter assumes 30 seconds. Check the original service for exceptions. Standard TOTP URIs can specify other periods.
- Exported QR codes contain a single otpauth:// URI. Some apps ignore optional parameters. Check the destination app's support for HOTP and custom settings. Very long URIs may exceed QR capacity.
- App-specific backups, push approvals, passkeys, and recovery codes are outside the supported formats. OTP Converter does not generate login codes or modify your accounts.

## Import results

The account count shows distinct imported accounts. Empty scan results and exact duplicates do not count as failures. A completely unreadable image is reported as a file error. If an image has several codes, valid accounts remain available when another code fails.

The expanded error list shows the image number, filename, and cause for each failure. A QR number identifies its position among distinct nonempty detections in that image. When available, a line or account number narrows down the problem. The list never displays the decoded QR text. Clear all or start another import to dismiss it.

## Privacy

A setup key, URI, or QR code can be used to generate your OTPs. Treat each one like a password. Use a trusted device and keep the screen private.

- QR processing happens locally. The app has no analytics, upload service, or account database. It does not intentionally write imported secrets to files. The operating system, browser, and runtime can retain their own data.
- Revealed text hides after 20 seconds. Output QR codes close after 60 seconds. Both hide when the window loses focus. The list clears after 5 minutes without activity.
- Windows copy buttons request exclusion from built-in clipboard history and sync, and attempt to clear unchanged copies after 30 seconds, on reset, or on normal exit. Third-party clipboard managers may still capture them.
- The browser version cannot guarantee clipboard cleanup or history exclusion. Disable clipboard sync and history, and clear copied data yourself. Avoid untrusted extensions.
- This independent project has not undergone an external security audit. The Windows build is unsigned.

See [security reporting](SECURITY.md) and [third-party notices](THIRD_PARTY_NOTICES.md).

## Contributing

Run the tests in [BUILDING.md](BUILDING.md). Use synthetic accounts for all tests, screenshots, issues, and pull requests. Never attach a real export, even if you believe it is expired.

## License

[MIT](LICENSE) for the original project code. Bundled libraries have their own licenses.
