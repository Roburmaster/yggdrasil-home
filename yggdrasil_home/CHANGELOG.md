# Changelog

All notable changes, additions, and fixes to **Yggdrasil Home** are documented in this file.  
Home Assistant OS displays this changelog directly in the add-on's **Changelog** tab.

---

## v0.1.0-alpha.10 (2026-12-18)

### Added
- **Vanaheim Schedule Node (`trigger.schedule` — Start → End):** Single Blueprint node with `Start at` and `End at` times plus optional weekday toggles and two exec outputs (`On Start` / `On End`); compiles to two native HA `time` triggers with `choose:` so schedules survive Home Assistant restarts.
- **Vanaheim Wait Until Time Node (`flow.wait_until_time`):** Execution-flow node with both `In` and `Next` pins to chain time-based pauses directly (`action → wait until HH:MM → next action`) via HA `wait_for_trigger`.
- **Vanaheim Time Window Condition Node (`data.time_condition`):** Pure `boolean` node (`after`, `before`, optional `weekdays`) that wires straight into `Branch (If / Else)` and compiles to native HA `condition: time`.
- **Automated Release Changelog:** `release.ps1` now automatically promotes `## Unreleased` (or prepends a new dated release section) in `yggdrasil_home/CHANGELOG.md` on every release.

### Improved
- **Windows Certificate Trust Guide:** Clarified in `HA Setup` (`NO`/`EN`) not to use Windows' automatic store selection — select *Trusted Root Certification Authorities* manually and restart the browser.

---

## v0.1.0-alpha.9 (2026-12-18)

### Added
- **Vanaheim Entities Palette (`Enheter` / `Entities`):** Searchable, domain-grouped list of live Home Assistant entities (Climate & Heating, Lights, Switches & Plugs, Buttons, Motion/Door/Window, Sensors, HA Helpers, Scenes & Scripts) with live state badges and drag-and-drop onto the Blueprint canvas.
- **Entity Action Picker:** Dropping or clicking any HA entity lets you spawn pre-filled, HA-compilable triggers, actions, waits, or data readers in one click (e.g., Set Temperature °C, Heat/Off, Turn On/Off Light, Press Button, Motion Trigger).
- **Custom Button Node (`trigger.virtual_button`) & HA Button Support:** Create custom named buttons compiling to `event_type: vanaheim_button_press` (`button_id`, zero extra `configuration.yaml` needed) or bind existing HA `button.*` / `input_button.*` entities.
- **Context-Aware Pin-Drop Suggestions:** Dragging from any input or output pin into empty canvas space opens a searchable menu of compatible next/previous nodes and your own HA devices, automatically wiring the edge on selection.
- **Quick Visual Service Controls:** Dedicated Target Temperature (°C + quick presets), HVAC Mode (`heat`/`off`/`auto`/`cool`), and Light Brightness (%) controls in the Vanaheim Node Inspector synced live with JSON and per-node YAML.

---

## v0.1.0-alpha.8 (2026-12-18)

### Added
- **Hybrid Energy Engine (`W → kWh`):** Built-in backend Riemann-sum energy integrator persisted atomically to `/data/yggdrasil-energy.json` with exact clock-hour/midnight splits, 45-day hourly peak history, and seamless fallback when only a live power (`W`/`kW`) sensor is bound.
- **HA Core Peak Guard YAML Package Exporter:** Generates a validated single-file HA package (`yggdrasil_peak_guard.yaml`) keeping active load shedding 100% inside Home Assistant Core.
- **Remaining Hourly Budget (`kWh`):** Updated Hourly Forecast card to display remaining budget toward the 5.0 kWh threshold.

### Fixed & Improved
- **Vanaheim Node Visibility:** Fixed a `@xyflow/react` v13 node measurement reset that could hide nodes on selection or live-state re-renders.
- **Standalone `:8099` Pairing & HTTPS Setup UX:** Centered the blocking pairing screen, surfaced the 10-digit one-time pairing code button directly up front in HA Setup, and added clear bilingual explanations of local HA HTTP vs. standalone `:8099` HTTPS.
- Removed third-party branding references from Vanaheim UI copy.

---

## v0.1.0-alpha.7 (2026-12-18)

### Added
- **Automatic Local Tablet TLS Certificates & Offline QR Wizard:** Automatically generates a unique local CA under `/data/tablet-tls` and 90-day server certificates (auto-renewed at 30 days remaining), preserves existing `/ssl` external certificates, adds Ingress-only `.cer` download with SHA-256 verification, and provides a bilingual setup wizard with an offline-generated QR code.
- **Vanaheim Blueprint Automation Studio (Phases 1–3):**
  - Top-level **Vanaheim** tab (lazy-loaded, `NO`/`EN`) with per-graph revisioned storage under `/data/vanaheim/` (`409`/`428`/`503`, fail-closed).
  - Typed Blueprint pins (`exec`, `boolean`, `number`, `string`, `entity`, `duration`, `object`, `any`), per-node **YAML** tab with validated raw YAML override on every node, and full compiled HA Automation YAML with clickable line-to-node sync.
  - Advanced logic: graph variables (`Get/Set Variable`), HA Helpers (`input_*`), `Switch / Choose`, `Repeat` (`count`/`while`/`until`/`for_each`), `Parallel`, `Wait for Trigger / Template` with timeout routing, `Stop`, `continue_on_error` + `response_variable`, reusable **Macros / Subgraphs**, and generic automation templates.
  - **Sandboxed Dry-Run Simulator & Live HA Trace:** Step-by-step playback with virtual clock, mocked entity overrides, animated glowing wires, live HA entity badges on nodes, and real HA automation trace projection (`trace/list` + `trace/get`).

---

## v0.1.0-alpha.6 (2026-12-18)

### Added
- **TLS 1.2+ Standalone Tablet Access & Ingress Pairing:** Private Ingress listener (`:8100`), encrypted HTTPS/WSS tablet port (`:8099`) with single-use 5-minute pairing codes and 24-hour tab sessions.
- **Revisioned Atomic Storage:** Serialized single-writer persistence (`storage.mjs`) with per-field UUID revisions (`409`/`428`/`503`), fail-closed corruption handling, and conflict local download.
- **Manual 14-Field Sensor Picker & Unit Normalization:** Explicit manual override and empty (`None`) choice for every dashboard binding, plus `W`/`kW` and `Wh`/`kWh` normalization.
- **Factory Reset:** Two-step *Reset to fresh install* (`POST /api/storage/reset`, Ingress/dev only).

---

## v0.1.0-alpha.5 (2026-12-18)

### Added
- Optional **HA Floors & Areas Auto-Import** (`config/floor_registry`, `area_registry`, `device_registry`, `entity_registry`).
- Generic entity auto-detection (`autoDetectEntityBindings`) with zero hardcoded personal entity IDs.
- Transparent personal-project open-source notice across docs and UI.

---

## v0.1.0-alpha.4 (2026-12-18)

### Added
- Clean first-run setup wizard (*Start Clean* / *Smart Auto-Setup from HA* / *Demo Mode*).
- One-click standalone `:8099` launcher button in header.

---

## v0.1.0-alpha.1 – v0.1.0-alpha.3 (2026-12-18)

### Added
- Initial HAOS Add-on release with automatic `SUPERVISOR_TOKEN` WebSocket bridge, central `/data/yggdrasil-state.json` PC/tablet sync, 2D/3D multi-floor house & roof modeling, polygon rooms (`m²`, `W/m²`), energy/consumers simulator, custom entity views, and English/Norwegian UI (`NO`/`EN`).
