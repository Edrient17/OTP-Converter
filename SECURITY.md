# Security

Use OTP Converter only with accounts you own or are authorized to manage.

## Reporting a vulnerability

Use the repository's private security reporting option if available. If it is unavailable, ask a maintainer for a private contact channel without disclosing exploitation details publicly.

Include the affected version, platform, expected behavior, and reproduction steps using only synthetic data. Never send a real QR code, setup key, OTP URI, or a screenshot of a real account.

## Exposure of a real secret

If a real setup key, QR code, or OTP URI was shared, use your service's security settings to replace the affected authenticator secret. Confirm that the replacement works and check your recovery options. Deleting the image alone cannot revoke a copied secret.

## Scope

The source is available for inspection. The app cannot protect secrets on a compromised host, prevent screen capture, or guarantee the erasure of memory, clipboard history, crash dumps, or saved images. Windows and browser protections differ. See the README before use.
