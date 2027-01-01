# Yggdrasil Home

**Yggdrasil Home** is an open-source, spatial 2D/3D smart-home command center and Home Assistant OS (HAOS) add-on designed to unify your entire home into one fast, tablet-ready interface.

> **Personal Project Notice:** Yggdrasil Home is primarily built as a personal smart-home system tailored to my own needs and Home Assistant setup. It is shared publicly as open source for anyone who wants to try it, fork it, or adapt it to their own home — with zero personal entity IDs hardcoded (everything starts clean or auto-detects from your own Home Assistant).
>
> **Current Release:** `0.1.3-alpha.15` (`experimental`) · [Changelog](yggdrasil_home/CHANGELOG.md)  
> Energy monitoring, animated 2D/3D multi-floor modeling (with optional auto-import of your real Home Assistant Floors & Areas), and custom HA entity dashboards are live today — serving as the foundation for a complete whole-home operating interface.

## Highlights
- **3D Multi-Floor House & 2D Blueprint Editor:** View all floors stacked in 3D with animated power flows, click any floor to lift upper levels and focus inside, customize 3D roofs (Gable, Sloped, Flat, Hip), sculpt real polygon room shapes with exact `m²` & `W/m²`, or import your own floorplan image (`PNG`/`JPG`/`SVG`/`WebP`).
- **Build Your Own Dashboards:** Create custom views from scratch and place built-in modules or **any Home Assistant entity** (`climate`, `switch`, `light`, `sensor`, `input_boolean`) as metric cards, gauges, switches, or thermostats — with 1-click minimize all.
- **Live Energy, Elhub Audit & Long-Term Archive:** Real-time power and hourly forecast gauges with your own power limit, 6h/12h/24h history chart, interactive power breakdown donut, What-If load shedding simulator, guided multi-load **Smart Load Control** wizard (up to 12 prioritized thermostats/switches, 7-day replay & standalone HA Core YAML package), legacy single-heater Peak Guard YAML exporter, Elhub CSV/XLSX reconciliation with Elvia capacity-tier tracking, background SQLite usage archiving (`/data/history/usage.sqlite`), SHA-256 project snapshots, and Home Assistant backup integration (Google Drive, OneDrive, NAS, or local).
- **Blueprints (`Vanaheim`) Visual Automation Engine:** Blueprint-style node/graph editor with typed data pins, drag-and-drop HA entities, custom virtual buttons, schedule/time nodes, per-node YAML + raw overrides, sandboxed Dry-Run Simulator, HA Trace projection, 1-click HA Core deploy (`vanaheim_*` prefix, preflight diff & rollback snapshots), and one-way HA-YAML import.
- **System Health (`Heimdall`) Diagnostics:** Live health monitoring for unavailable/unknown entities, low batteries, Zigbee LQI warnings, invalid/unchanged sensor readings, broken references across setup/dashboards/floorplan/Blueprints graphs, optional HA automation trace failure checks, 3D house alert markers, and downloadable JSON diagnostic reports.
- **Devices & Network (`Ratatosk`, Ingress-only):** Live new-device discovery inbox (rename, assign area, open in HA, dismiss/acknowledge), interactive ZHA Zigbee mesh network map with LQI/RSSI link quality colors, filters, zoom, and on-demand topology scans, plus ZHA **Permit joining** (whole network or via a specific router).
- **Backup (`Mímir`) & Archive:** Dedicated Ingress-protected tab for Home Assistant automatic backup configuration, status & triggers, SHA-256 local project snapshots with 1-click restore, SQLite energy history exports (`CSV`/`JSON`), and operational event logs.
- **Activity Log (`Hugin`) & 2-Row Navigation:** Dedicated text activity log backed by Home Assistant Logbook (`logbook/get_events`) and inline HA automation traces plus live activation streaming with category filters, search, copy, and `.txt` export — organized inside a clean 2-row navigation bar (System modules on top, custom user views below).
- **Native HAOS Add-on + Standalone Tablet PWA:** Runs inside the Home Assistant sidebar via Ingress (zero manual token setup via `SUPERVISOR_TOKEN`) **and** supports HTTPS/WSS on port `8099` for standalone fullscreen tablet apps with Wake Lock support.
- **App for Wall-Mounted Android Tablets:** [Yggdrasil WallPanel](wallpanel/README.md) shows the dashboard in full screen and wakes the screen on movement. Download it from **HA Setup** in the browser on the tablet. It then gets new versions from your own server.
- **Central Sync Between PC & Tablets:** All views, 3D house geometry, rooms, and device placements are stored centrally in `/data/yggdrasil-state.json` on HAOS.
- **Norwegian & English (`NO` / `EN`)** built in.

---

## Install in Home Assistant OS (HAOS)
1. In Home Assistant, go to **Settings → Apps (Add-ons) → App Store**.
2. Open the top-right menu (**`⋮`**) → **Repositories**.
3. Add this repository URL:
   ```text
   https://github.com/Roburmaster/yggdrasil-home
   ```
4. Refresh the store (**`⋮` → Check for updates**), select **Yggdrasil Home**, and click **Install** (first local Docker build takes 1–3 minutes).
5. Enable **Start on boot**, **Watchdog**, and **Show in sidebar**, then click **Start**.

### Access
- **Home Assistant Sidebar:** Click **Yggdrasil Home** (Ingress).
- **Standalone tablet:** Open **HA Setup** through Ingress to find the HTTPS link and pairing code.

### Set up encrypted tablet access

1. Open **Yggdrasil Home → HA Setup** through Home Assistant Ingress. Use a trusted HTTPS connection to Home Assistant. This app does not configure the Home Assistant server itself.
2. Check the displayed tablet address. The automatic certificate defaults to `homeassistant.local`. If the tablet cannot resolve that name, set `tablet_host` to a resolvable DNS name or stable IPv4 address for the HAOS host, without a scheme or port. Restart after changing options.
3. For a local certificate, use **Download** on the tablet through Ingress, or transfer the public `.cer` file securely. Before trusting it, compare the downloaded certificate's SHA-256 fingerprint with the app log viewed over a separate trusted connection. For example, on Windows use `Get-FileHash .\yggdrasil-home-ca.cer -Algorithm SHA256`. Ignore spaces, colons and letter case. Stop if the values differ.
4. Follow **Trust** for your device. A trusted root can authorize other websites. Install it only on devices you control. See [Apple's trust instructions](https://support.apple.com/en-us/102390) or [Android certificate settings](https://support.google.com/pixelphone/answer/2844832?hl=en). Never bypass certificate warnings.
5. Choose **Connect** and scan the QR code or open the link. The QR code is generated on the device and contains only the HTTPS address. If you changed the host port, use your mapped port instead of 8099. For a home screen app, install it first and then pair from inside the app.

#### Certificate management

- **Automatic mode** is on by default. When both default files are absent on first use, the app creates a unique local certificate authority (CA) and a 90-day server certificate. Every minute it checks for changes. It renews the server certificate with 30 days left or when the hostname changes. The same CA remains trusted. If issuance fails during renewal, a still-valid matching certificate remains active while the app retries.
- **External certificates** take priority. Supply a PEM chain with the server certificate first and its matching unencrypted key in `/ssl/fullchain.pem` and `/ssl/privkey.pem`, or set `certfile` and `keyfile` to other filenames in that directory. Set `tablet_host` for wildcards. Renew through your provider. After an external pair is detected, the app records that choice in `/data/tablet-external`. Missing, partial or invalid files then disable direct access. Restore the external pair instead of switching trust silently.
- **Ingress only** is available by turning off HTTPS tablet access. To require external files, disable automatic local certificates. There is no HTTP fallback. Port 8100 stays private.
- **Backups and retirement**. The private CA and keys stay under `/data/tablet-tls`. Protect and encrypt backups. Dashboard reset preserves the CA. Never share private keys or copy them to clients. The root lasts about ten years. To retire it or respond to a suspected key leak, remove trust from all clients, stop the app and replace the certificate setup before pairing again. To start over with local credentials, securely archive the entire `tablet-tls` directory outside the data directory while stopped. Only remove the external marker if deliberately leaving external mode with both external files absent. Restart and verify the new fingerprint on every device.

### Pair a standalone device

From the Home Assistant sidebar, open Yggdrasil Home → **HA Setup** and generate a tablet pairing code. Enter it on the standalone device. Each code works once, expires after five minutes and allows five attempts. A paired tab can view the shared project (read-only except UI language) and control project entities (`light`, `switch`, `fan`, `input_boolean`, `humidifier`, `climate`, `cover`) through a server-side WebSocket allowlist — locks, alarm panels, scripts, backups, ZHA, and admin commands are blocked. Use **Disconnect all tablets** in HA Setup (Ingress) to sign out all paired devices and close live connections immediately. Pair only trusted devices. With **Remember this device** on, the device gets a name and stays paired through browser, tablet and add-on restarts until you revoke it, or until it has been away for 90 days. With it off, pair again after closing the tab, restarting the add-on or reaching the 24-hour session limit. **Paired devices** in HA Setup shows each named device with its last contact, and **Revoke** signs out that one device and closes its live connection. The server stores only a hash of each device key, in `/data/tablet-devices.json`. Check the list after restoring an older add-on backup, because devices revoked since that backup are paired again.

Keep port 8099 on a trusted private network and never forward it to the internet. Use Ingress for remote access.

### Sensor settings and shared edits

In live mode, open **HA Setup → Select sensors and controls**. Choose the main meter, climate and peak guard entities. Select **None** to clear a field. Re-detection previews new choices. Select **Save bindings** to apply the whole set.

Reload to see another device's changes. If two devices edit the same section, the first save wins. Download the local copy before reloading and reapply any missing edits. Keep the download private. If storage cannot be read, stop the add-on, preserve the original state file and restore a known-good backup before restarting. To start over intentionally, use **HA Setup → Reset to fresh install** from Home Assistant (Ingress), which clears shared state, local browser settings, and active tablet sessions.

---

## Local Development & Release Workflow

### 1. Develop & test locally (without affecting HAOS)
```powershell
.\dev.ps1
```
- Frontend with hot-reload: `http://127.0.0.1:5174`
- Local sync server: `http://localhost:8099`

### 2. Publish a new version to GitHub & HAOS
```powershell
.\release.ps1 "Short description of changes"
```
Automatically verifies `tsc` + Vite production build, increments the version in `yggdrasil_home/config.yaml`, commits, and pushes to `origin main`. Then click **Check for updates → Update** in HAOS.

---

## Roadmap
- [x] Real-time Home Assistant WebSocket engine & HAOS Supervisor bridge
- [x] Interactive 2D/3D multi-floor house, polygon rooms (`m²`), 3D roofs & layout import
- [x] Real-time Energy, Peak Guard, Capacity Tariff & Power Consumers simulator
- [x] Custom View Builder for any Home Assistant entity + centralized HAOS sync
- [ ] Dedicated Lighting & Room Scenes module
- [ ] Whole-Home Climate & Heating Schedules module
- [ ] Security, Presence & Sensor Overview module
- [x] Native Android app for wall tablets ([`wallpanel`](wallpanel/README.md)), updated from your own server
