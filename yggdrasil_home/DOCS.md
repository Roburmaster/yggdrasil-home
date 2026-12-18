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
- **Centralized Multi-Device Sync:** Layouts, 3D house geometry, rooms, roof settings, and custom views are persisted in `/data/yggdrasil-state.json` on HAOS and included in Home Assistant backups — keeping PC and tablets automatically in sync.
- **Bilingual UI:** Instant Norwegian (`NO`) and English (`EN`) language switch.

## Getting Started
1. Click **Install** (initial Docker build takes 1–3 minutes).
2. Enable **Start on boot**, **Watchdog**, and **Show in sidebar**.
3. Click **Start**.

## Accessing Yggdrasil Home
- **Inside Home Assistant:** Open **Yggdrasil Home** from the sidebar (Ingress).
- **On a Tablet (Standalone Fullscreen PWA):** Open `http://homeassistant.local:8099` in Chrome or Safari and choose **Add to Home Screen** (includes fullscreen and screen wake-lock controls).
