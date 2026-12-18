# Yggdrasil Home

**Yggdrasil Home** is an open-source, spatial 2D/3D smart-home command center and Home Assistant OS (HAOS) add-on designed to unify your entire home into one fast, tablet-ready interface.

> **Personal Project Notice:** Yggdrasil Home is primarily built as a personal smart-home system tailored to my own needs and Home Assistant setup. It is shared publicly as open source for anyone who wants to try it, fork it, or adapt it to their own home — with zero personal entity IDs hardcoded (everything starts clean or auto-detects from your own Home Assistant).
>
> **Current Release:** `0.1.0-alpha.6` (`experimental`)  
> Energy monitoring, animated 2D/3D multi-floor modeling (with optional auto-import of your real Home Assistant Floors & Areas), and custom HA entity dashboards are live today — serving as the foundation for a complete whole-home operating interface.

## Highlights
- **3D Multi-Floor House & 2D Blueprint Editor:** View all floors stacked in 3D with animated power flows, click any floor to lift upper levels and focus inside, customize 3D roofs (Gable, Sloped, Flat, Hip), sculpt real polygon room shapes with exact `m²` & `W/m²`, or import your own floorplan image (`PNG`/`JPG`/`SVG`/`WebP`).
- **Build Your Own Dashboards:** Create custom views from scratch and place built-in modules or **any Home Assistant entity** (`climate`, `switch`, `light`, `sensor`, `input_boolean`) as metric cards, gauges, switches, or thermostats — with 1-click minimize all.
- **Live Energy & Consumers Suite:** Real-time power and hourly forecast gauges, 6h/12h/24h history chart, interactive power breakdown donut, What-If load shedding simulator, Peak Guard controls, and capacity-tariff tracking.
- **Native HAOS Add-on + Standalone Tablet PWA:** Runs inside the Home Assistant sidebar via Ingress (zero manual token setup via `SUPERVISOR_TOKEN`) **and** supports HTTPS/WSS on port `8099` for standalone fullscreen tablet apps with Wake Lock support.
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
- [ ] Native tablet app packaging (Capacitor / Android APK)
