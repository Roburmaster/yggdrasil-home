# Yggdrasil Home (Alpha 0.1)

**Yggdrasil Home** is a modern, spatial 2D/3D smart-home control center built to run directly alongside Home Assistant OS (HAOS). It is designed as a unified interface for operating your entire home — across desktop, Home Assistant sidebar, and dedicated wall-mounted tablets.

> **Note:** Yggdrasil Home is primarily built as a personal smart-home project for my own home and shared openly as open source. It starts completely clean (zero personal entities hardcoded) and lets you start from scratch, auto-detect sensors & import your real Floors/Areas from Home Assistant, or explore Demo mode.
>
> **Status: Alpha 0.1 (`experimental`)** — Core architecture, 2D/3D multi-floor house engine, HA Floor/Area auto-import, custom view builder, central sync, and the real-time Energy & Peak Guard module are live. Additional whole-home modules are planned next.

## Features in Alpha 0.1
- **Interactive 3D House & 2D Floorplan:** Stack multiple floors in 3D, click any floor to lift upper levels and inspect/control devices, choose customizable 3D roof types (Gable, Sloped, Flat, Hip), draw custom polygon room shapes with live `m²` & `W/m²`, or import your own floorplan image.
- **Universal Custom Views & Cards:** Create unlimited custom views and add built-in modules or **any Home Assistant entity** (thermostats, switches, lights, sensors, gauges), with per-card and global minimize controls.
- **Real-Time Energy & Peak Guard Module:** Live power gauges, hourly forecast, interactive power history, animated power flow breakdown ("Consumers" + What-If load simulator), Peak Guard controls, and capacity-tariff tracking.
- **Zero-Token HAOS Integration:** Uses `homeassistant_api` (`SUPERVISOR_TOKEN`) to bridge WebSocket telemetry and controls automatically inside HAOS.
- **Centralized Multi-Device Sync:** Layouts, 3D house geometry, rooms, roof settings, and custom views are persisted in `/data/yggdrasil-state.json` on HAOS and included in Home Assistant backups — sharing settings across devices on reload.
- **Bilingual UI:** Instant Norwegian (`NO`) and English (`EN`) language switch.

## Getting Started
1. Click **Install** (initial Docker build takes 1–3 minutes).
2. Enable **Start on boot**, **Watchdog**, and **Show in sidebar**.
3. Click **Start**.

## Accessing Yggdrasil Home
- **Inside Home Assistant:** Open **Yggdrasil Home** from the sidebar (Ingress).
- **Standalone tablet:** Open **HA Setup** through Ingress to find the HTTPS link and pairing code.

### Set up encrypted tablet access

1. Open Home Assistant over HTTPS. Ingress uses the connection to Home Assistant. Its internal port 8100 stays private. This app does not change Home Assistant's own HTTPS configuration.
2. The app reads /ssl/fullchain.pem and /ssl/privkey.pem by default. If you already have a certificate, check **HA Setup** for the detected link. Otherwise provision a server certificate from your certificate provider or local CA. Include the tablet server's DNS name or IPv4 address in the subject alternative names. Use a PEM chain with the server certificate first and its matching unencrypted PEM private key. Never copy private keys into Git or onto the tablet.
3. For a private CA, install only its public root certificate on each client through a trusted channel. Ensure the hostname resolves to the HAOS host on your network. Never bypass browser certificate warnings.
4. In the app configuration, change certfile and keyfile only if your file names differ. Set tablet_host for wildcard certificates or to select another name covered by the certificate. Use a bare hostname without a scheme or port. Restart after changing app options.
5. Open the HTTPS link from **HA Setup** on the tablet. If you remapped the host port, use that port instead of 8099. Add the page to your home screen and pair from the installed app.

The app checks certificate files every minute and warns within 30 days of expiry. Renew certificates with your provider. Missing, invalid or expired credentials stop direct access while Ingress remains available. Disabling SSL turns off the tablet listener. There is no HTTP fallback. Existing HTTP bookmarks must be replaced.

### Pair a standalone device

From the Home Assistant sidebar, open Yggdrasil Home → **HA Setup** and generate a tablet pairing code. Enter it on the standalone device. Each code works once, expires after five minutes and allows five attempts. A paired tab can use the shared settings and control Home Assistant through the add-on. Pair only trusted devices. Pair again after closing the tab, restarting the add-on or reaching the 24-hour session limit.

Keep port 8099 on a trusted private network and never forward it to the internet. Use Ingress for remote access.

### Sensor settings and shared edits

In live mode, open **HA Setup → Select sensors and controls**. Choose the main meter, climate and peak guard entities. Select **None** to clear a field. Re-detection previews new choices. Select **Save bindings** to apply the whole set.

Reload to see another device's changes. If two devices edit the same section, the first save wins. Download the local copy before reloading and reapply any missing edits. Keep the download private. If storage cannot be read, stop the add-on, preserve the original state file and restore a known-good backup before restarting. To start over intentionally, use **HA Setup → Reset to fresh install** from Home Assistant (Ingress), which clears shared state, local browser settings, and active tablet sessions.
