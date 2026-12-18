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

From the Home Assistant sidebar, open Yggdrasil Home → **HA Setup** and generate a tablet pairing code. Enter it on the standalone device. Each code works once, expires after five minutes and allows five attempts. A paired tab can use the shared settings and control Home Assistant through the add-on. Pair only trusted devices. Pair again after closing the tab, restarting the add-on or reaching the 24-hour session limit.

Keep port 8099 on a trusted private network and never forward it to the internet. Use Ingress for remote access.

### Sensor settings and shared edits

In live mode, open **HA Setup → Select sensors and controls**. Choose the main meter, climate and peak guard entities. Select **None** to clear a field. Re-detection previews new choices. Select **Save bindings** to apply the whole set.

Reload to see another device's changes. If two devices edit the same section, the first save wins. Download the local copy before reloading and reapply any missing edits. Keep the download private. If storage cannot be read, stop the add-on, preserve the original state file and restore a known-good backup before restarting. To start over intentionally, use **HA Setup → Reset to fresh install** from Home Assistant (Ingress), which clears shared state, local browser settings, and active tablet sessions.

## Electricity audit

Open **Elhub · Usage audit** on the dashboard capacity card. Choose a consumption CSV from [Elhub](https://elhub.no/artikler/veiledning-til-mine-strommalere) or a value-only XLSX export with a **Time** sheet, text timestamps and a consumption column. The upload limit is 8 MB. Files are parsed locally in this tab. Clear the import before handing the screen to another person. Downloaded reports contain private usage history.

1. Check that the file and the bound HA cumulative import sensor represent the same meter and direction. The app cannot verify the physical meter automatically. Choose a month and verify the start, end and consumption columns using the sample row. With no end column, select 60 or 15 minutes.
2. Choose **Compare with HA**. The app queries closed hours in the selected Oslo month. Without usable HA statistics it can show recent estimated power integration history for the same bound power sensor. Demo values never enter a report. A failed HA request still allows review of the imported data.
3. Compare available totals, the three largest daily maxima on separate dates and each tier. The signed difference uses matched hours only. An empty value means missing or incomplete data. A tilde marks an estimate. The hourly CSV includes UTC boundaries, local labels and quality flags. The JSON report also includes the calculation settings, summary and hourly CSV.

CSV supports semicolon, comma and tab separators, decimal commas in quoted or semicolon-separated values, and Wh or kWh (assumed when unspecified). Example headers are Fra, Til and Forbruk (kWh). Use timestamps such as 2025-01-01 00:00 or 01.01.2025 00:00. Supply explicit offsets for repeated autumn hours. Ambiguous or nonexistent local times are skipped with a warning. Duplicate intervals and mixed metering point IDs in a recognized ID column are rejected.

The report applies [Elvia residential tiers 1–5](https://www.elvia.no/nettleie/alt-om-nettleiepriser/nettleie-pris/) to every selected month as a comparison. A three-day average of exactly 5.00 kW starts tier 3. The separate dashboard budget is 4.9 kWh per clock hour. Existing HA automations and cut thresholds remain unchanged. Check historical tariffs independently. The report does not calculate invoice charges or synchronize imported data to a server.
