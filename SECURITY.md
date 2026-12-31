# Security Policy

## Supported Versions

Yggdrasil Home is currently in active alpha development (`0.1.x`). Security fixes are applied to the latest release on `main`.

| Version | Supported |
| --- | --- |
| Latest `0.1.x-alpha.*` on `main` | Yes |
| Older alpha releases | No |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

Instead, report vulnerabilities privately using GitHub **Private Vulnerability Reporting**:

1. Open the repository **Security** tab on GitHub.
2. Select **Advisories** -> **Report a vulnerability**.
3. Include a clear description of the issue, affected component/version, reproduction steps, and potential impact.

You will receive an acknowledgement as soon as possible, and validated issues will be fixed and credited (if desired) in a coordinated release.

## Security Model & Operational Boundaries

Yggdrasil Home is designed for **trusted local-network operation** inside Home Assistant OS (HAOS):

- **Home Assistant Ingress (`:8100`):** Internal HTTP listener restricted to the Home Assistant Supervisor socket (`172.30.32.2`). Never expose or publish port `8100`.
- **Standalone Tablet Access (`:8099`):** Enforces TLS 1.2+ (HTTPS/WSS) with no plaintext HTTP fallback, single-use Ingress-issued pairing codes (5-minute expiry, 5-attempt limit), device keys that are stored only as SHA-256 hashes and can be revoked one by one (or 24-hour tab sessions for unnamed devices), read-only project state, per-tablet module access and view PINs that the server enforces, and a strict WebSocket service allowlist. **Never port-forward port `8099` to the public internet.**
- **Wall panel app:** The add-on image contains one exact release of the Android app, pinned by SHA-256. It is only served to paired devices and through Ingress. The app installs nothing but a newer version of itself with the same signature. The signing key is not in this repository, its CI or the add-on.
- **Certificates & Secrets:** `/ssl` is mounted read-only (`ssl:ro`). Private keys, certificates (`.pem`, `.key`, `.crt`, `.pfx`, `.p12`, `.csr`), and personal HA tokens must never be committed to this repository.
- **Public Repository Privacy:** This repository is public and must remain completely generic (no personal Home Assistant entity IDs, LAN IP addresses, MAC/IEEE addresses, or private credentials).
