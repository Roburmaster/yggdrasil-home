# Yggdrasil Home

**Yggdrasil Home** is an open-source, spatial 2D/3D smart-home command center and Home Assistant OS (HAOS) add-on designed to unify your entire home into one fast, tablet-ready interface.

> **Personal Project Notice:** Yggdrasil Home is primarily built as a personal smart-home system tailored to my own needs and Home Assistant setup. It is shared publicly as open source for anyone who wants to try it, fork it, or adapt it to their own home — with zero personal entity IDs hardcoded (everything starts clean or auto-detects from your own Home Assistant).
>
> **Current Release:** `0.1.0-alpha.5` (`experimental`)  
> Energy monitoring, animated 2D/3D multi-floor modeling (with optional auto-import of your real Home Assistant Floors & Areas), and custom HA entity dashboards are live today — serving as the foundation for a complete whole-home operating interface.

## Highlights
- **3D Multi-Floor House & 2D Blueprint Editor:** View all floors stacked in 3D with animated power flows, click any floor to lift upper levels and focus inside, customize 3D roofs (Gable, Sloped, Flat, Hip), sculpt real polygon room shapes with exact `m²` & `W/m²`, or import your own floorplan image (`PNG`/`JPG`/`SVG`/`WebP`).
- **Build Your Own Dashboards:** Create custom views from scratch and place built-in modules or **any Home Assistant entity** (`climate`, `switch`, `light`, `sensor`, `input_boolean`) as metric cards, gauges, switches, or thermostats — with 1-click minimize all.
- **Live Energy & Consumers Suite:** Real-time power and hourly forecast gauges, 6h/12h/24h history chart, interactive power breakdown donut, What-If load shedding simulator, Peak Guard controls, and capacity-tariff tracking.
- **Native HAOS Add-on + Standalone Tablet PWA:** Runs inside the Home Assistant sidebar via Ingress (zero manual token setup via `SUPERVISOR_TOKEN`) **and** exposes port `8099` for standalone fullscreen tablet apps with Wake Lock support.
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
- **Tablet / Standalone PWA:** Open `http://homeassistant.local:8099` (or `http://<HA-IP>:8099`) and choose **Add to Home Screen**.

---

## Local Development & Release Workflow

### 1. Develop & test locally (without affecting HAOS)
```powershell
.\dev.ps1
```
- Frontend with hot-reload: `http://localhost:5174`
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
