# Third-party notices

OTP Converter's original code is distributed under the MIT license. Bundled dependencies retain their own terms.

| Component | Upstream | Distribution |
| --- | --- | --- |
| jsQR 1.4.0 | [jsQR](https://github.com/cozmo/jsQR) | Apache-2.0, see vendor/jsQR-LICENSE.txt |
| qrcode-generator 1.4.4 | [Kazuhiko Arase](https://github.com/kazuhikoarase/qrcode-generator) | MIT, copyright (c) 2009 Kazuhiko Arase, see vendor/qrcode-LICENSE.txt |
| Microsoft.Web.WebView2 1.0.3351.48 | [NuGet package](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3351.48) | Windows build only. See WebView2-LICENSE.txt and WebView2-NOTICE.txt in the Windows distribution. |

The HTML embeds both JavaScript notices and the full license texts. The desktop package includes a copy of each JavaScript license in its root directory. The system WebView2 Runtime is installed separately.

The vendored JavaScript files come from jsqr@1.4.0 (dist/jsQR.js) and qrcode-generator@1.4.4 (qrcode.js) on the npm registry. The build normalizes line endings and adds notices before embedding the files.

Product names belong to their respective owners. OTP Converter is an independent project.
