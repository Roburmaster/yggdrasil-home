# Changelog

All notable changes, additions, and fixes to **Yggdrasil Home** are documented in this file.  
Home Assistant OS displays this changelog directly in the add-on's **Changelog** tab.

---

## v0.1.3-alpha.15 (2027-01-01)

### Added
- **Used this hour:** Power Now and Hourly Forecast can show the energy used so far this hour. Choose **Used this hour** under the pencil on the card. It is off until you choose it.

---

## v0.1.3-alpha.14 (2027-01-01)

### Added
- **Place cards freely:** On screens at least 1024 pixels wide, **Customize** now lets you put a card anywhere in a grid of 12 columns, and leave empty space where you want it. Cards in the way move, and never end up on top of each other.
- **Change the size of cards:** Drag the right or bottom edge, or the corner. Gauges and the power history grow with the card. A card never gets smaller than its content.
- **More ways to place a card:** Choose a card for buttons that move it and change its size, or use the arrow keys, with Shift for the size. **Undo** (Ctrl+Z) takes back changes, also a removed card, and **Tidy up** removes empty space.
- **Round light button:** A light can be a round button instead of a card, chosen under **Display** when you add or edit it. Tap to switch it on or off, hold to open the color wheel and sliders. Right-click and Shift+Enter open them too. The buttons stand side by side, and grow when you make them larger.

### Changed
- Views you already have look as before, until you move or resize a card in them. Phones still show one column, in reading order.
- The size of a card is changed in the grid, and no longer under the pencil.
- Cards for devices are drawn again only when something about them changes, and not every second. This should be easier on slow wall tablets.

---

## v0.1.3-alpha.13 (2027-01-01)

### Added
- **Clock card:** A large clock with digits or hands, and a face for each theme. Choose what it shows: date, the weather now, a forecast, a living sky, battery and Power Now. Each tablet shows its own battery and whether it is charging, or you can choose a battery sensor from Home Assistant. Find it under **Add Card**.

---

## v0.1.3-alpha.12 (2027-01-01)

### Added
- **Energy core:** Power Now and Hourly Forecast can be a living energy core that moves faster and glows brighter as the power rises. Numeric sensors can use it too. The simple arc is still there.
- **Edit every card:** The pencil in **Customize** now works on all cards. Choose the card type (energy core, simple arc, throttle or 24-hour ring), title, width, and which key figures to show. The same choices, with a preview, come up when you add a card.
- **Drag and drop:** Drag a card to where you want it in **Customize**, with a mouse or a finger. A line shows where it lands.
- **Peak cut on the meters:** Power Now and Hourly Forecast tell when automations hold devices back, and which ones, for both the peak guard and Smart Load Control. They also warn when the peak guard is about to cut.
- **Levels on the throttle:** Hourly Forecast shows where a cut ends and starts, and the target, as on the arc gauge, with an explanation below.
- **Animated cards with pictures:** **Add Card** now opens with the animated cards, shown as they look. Pick one, then the device.

### Changed
- **Themes change every card:** Gauges, rings, charts, numbers, corners and colors now follow the chosen theme on all cards, including the animated ones. Before, mostly the frame and the Power Throttle card changed. Standard looks the same as before.
- While you customize, the buttons on the cards themselves are off, so nothing is switched by accident.

---

## v0.1.3-alpha.11 (2027-01-01)

### Added
- **Themes:** Choose **Standard**, **Smooth Modern**, **Sci-Fi HUD** or **Classic Luxury** under **Theme** at the top, or combine card surface, backdrop, colors, typography, Power Throttle style and accent color yourself. You see the result before you save. Standard looks the same as before.
- **One theme for the home, or one per device:** Administrators save the theme for the whole home. Any device, including wall tablets, can have its own theme without changing the others.

---

## v0.1.3-alpha.10 (2026-12-31)

### Added
- **Choose your own power limit:** The 5 kW limit was fixed. Choose 2, 5, 10, 15 or 20 kW, another number or no limit under **HA Setup → Power limit**. Gauges, colors, charts, forecasts and texts follow it on all devices. You keep 5 kW until you choose something else. New installations start without a limit. Automations already in Home Assistant are not changed.

---

## v0.1.3-alpha.9 (2026-12-31)

### Added
- **Power Throttle card:** A new horizontal power meter with 48 colored segments, next to the arc gauge you already have. It shows the 5 kW limit, the peak of the last 15 minutes, voltage, current, and how much is left before the limit. Choose it under **Add Card**, or use the **Throttle Bar** style for any numeric sensor.

---

## v0.1.3-alpha.8 (2026-12-31)

### Added
- **Charging between 40 and 80% for wall tablets:** Choose the smart plug a tablet charges from under **Paired devices** in HA Setup. Yggdrasil turns it off at 80% and on at 40%, also when the screen is dark. HA Setup shows the battery, and tells if the plug does not respond or is the wrong one. If the tablet is silent for 20 minutes, the plug is turned on so that the tablet does not run empty. Needs WallPanel 0.2.1.

### Fixed
- **WallPanel 0.2.1 comes back after an update:** Android does not let the panel open itself after an update just because it is the home screen, so the tablet could be left on Android's own home screen. Automatic updates now also need **Display over other apps**, with a button under **Settings → About**. If you have 0.2.0, allow both choices there before you update.

---

## v0.1.3-alpha.7 (2026-12-31)

### Fixed
- **Readings no longer race after a dark screen:** When a tablet had been asleep, **Power Now** and other cards could play back every reading since the last time, one by one. They now go straight to the current value, and the power graph loads the missing hours.

---

## v0.1.3-alpha.6 (2026-12-31)

### Added
- **App for wall-mounted Android tablets:** Yggdrasil WallPanel 0.2.0 now comes with the add-on. Open **HA Setup** in the browser on the tablet to download it, with short setup steps, the version and the SHA-256 checksum. If Home Assistant is opened over plain HTTP, the page links to the same file on GitHub over HTTPS.
- **The app updates from your own server:** Paired tablets with WallPanel 0.2.0 or later get new versions through Yggdrasil Home, over the connection they already trust. On Android 12 or later they can install them alone when nobody is using the panel. Allow that once on the tablet under **Settings → About**, and let the panel open itself (home screen, or display over other apps). Otherwise you confirm each update on the tablet. Install 0.2.0 over an earlier version by hand once. The pairing is kept.
- **HA Setup** shows the app version of each named tablet, and can ask a tablet to update.
- The source code of the app is now in the `wallpanel` folder of the repository.

---

## v0.1.3-alpha.5 (2026-12-31)

### Added
- **More room on wall tablets:** The header and menus are now a small tab at the top of paired tablets. Tap it or pull it down to open the menu. It closes when you choose something, or after 20 seconds.
- **Access and behavior on tablets:** A new section in **HA Setup** decides which views, modules and devices paired tablets can use, for all tablets or separately for each named one. You can also choose a start view, a clock as screen saver and hours when the screen is dimmed. Tablets reload by themselves within half a minute of a change to the dashboard, their access or the add-on version.
- **Lock a view with a PIN:** Open a view as an administrator and choose **PIN**. Tablets and regular users must then enter four digits to open it. It locks again when they leave it, or after two minutes without touch. The server checks the PIN, stores only a hash, and makes the device wait after five wrong attempts.
- Tablets show a clear message when the connection to Home Assistant is lost.

### Changed
- **Paired tablets no longer have Smart load control, Blueprints, System Health, the Activity log or HA Setup.** The first four can be turned on again for tablets in **HA Setup**. The server also refuses these requests.

---

## v0.1.3-alpha.4 (2026-12-31)

### Added
- **Wall tablets stay paired:** Give a tablet or PC a name when you enter the pairing code, and it stays connected after browser, tablet and add-on restarts instead of needing a new code every 24 hours. **HA Setup** lists paired devices with their last contact, and you can revoke one without disconnecting the others. Device keys are replaced weekly and stored only as hashes. A device that has been away for 90 days must pair again. Turn off **Remember this device** to get a 24-hour session as before. Tablets that are already paired must be paired once more.

### Security
- Updated the WebSocket library (`ws`) to fix two denial-of-service vulnerabilities.

---

## v0.1.3-alpha.3 (2026-12-28)

### Added
- **Advanced animated cards:** Eight new card types are available next to the existing ones. Cards you already have are not changed.
  - **Light:** a color wheel or white tone wheel inside a brightness ring, with quick settings for night, evening, reading and focus. The card takes on the color of the lamp.
  - **Thermostat:** a round dial that shows the measured and set temperature, with embers while heating and cold particles while cooling.
  - **Blinds, curtains and garage doors:** a drawn window or door that follows the real position, with the current sky outside. Drag the blind or curtain to move it. Garage doors, gates and doors must be pressed and held, so they never start by accident.
  - **Fan:** a rotor that turns with the real speed, with speed ring, presets, oscillation and direction.
  - **Weather:** a living sky with sun height, clouds, rain, snow, lightning, stars and moon phase, plus hourly and daily forecasts. Drag along the hours to see the sky change.
  - **Media player:** cover art, progress, playback, volume and source.
  - **24-hour ring:** the last 24 hours of any numeric sensor as a clock face around a glowing orb.
  - **Room card:** up to 16 devices from one room, filled from a Home Assistant area. Dim all lights together, and open the full card for each device.
- To use them, choose the card type under **Advanced** when you add or edit a card, or use the new **Room card** tab. Weather, media players and covers use the new cards by default when you add them, since they had no card of their own.
- Paired tablets and regular users can set fan speed and control playback and volume for devices in the project. The server checks every value and never allows them to play arbitrary addresses. **Media players** is a new choice under **Access for regular users**. If you have already saved your own access settings, it is off until you turn it on.

### Changed
- Animations stop while a card is off screen, use fewer frames on slow devices and respect the reduced motion setting.
- Demo mode includes blinds, a garage door, a fan, a speaker and weather.

---

## v0.1.3-alpha.2 (2026-12-28)

### Added
- **Combined sensor cards with graphs:** One card can now show up to six measurements, for example temperature, humidity and air pressure from the same weather sensor, or just one of them. When you pick a sensor, other measurements from the same device are suggested. Choose no graph, a small graph or a large graph, and a period of 6 hours, 24 hours, 3 days or 7 days. The period of a large graph can also be changed directly on the card. Measurements with different units get separate panels on a shared timeline, and outages show as gaps.
- **Edit existing entity cards:** In customize mode, the pencil button changes the measurements, title, style, graph and width of a card you already have.

### Changed
- **New look for sensor value cards:** Existing value cards for numeric sensors get an icon, the change over the last 3 hours and a 24-hour graph automatically. Entity IDs are shown as a tooltip instead of on the card.
- Time since the last update is shown in minutes, hours or days instead of only seconds.

---

## v0.1.3-alpha.1 (2026-12-28)

### Added
- **Light cards with dimming and colors:** Light cards now have a large brightness slider, a warm-to-cool white slider, color choices with hue and saturation, and light effects. Each light shows only the controls it reports support for. Existing light cards using the **Switch / Toggle** style are upgraded automatically. Paired tablets and regular users who may control lights can use the new controls too, and the server checks every value.

### Changed
- **Clearer thermostat cards:** The measured temperature and the set temperature are now shown separately, and the set temperature can be changed with large buttons or a slider that follow the thermostat's own limits and steps. Several quick presses are sent as one change. Thermostats with more than on and off also show their modes. The Norwegian label "Måltemperatur", which was easily read as the measured temperature, is now "Innstilt temperatur".
- **Cleaner on/off cards:** Switch, fan and helper cards share the new layout with a clearer icon, status and power switch. Minimized cards show a translated on/off state, and lights also show their brightness.

---

## v0.1.2-alpha.10 (2026-12-28)

### Fixed
- **"Open Standalone" on phones and tablets:** The button, link and QR code opened `homeassistant.local`, which many phones and tablets cannot find ("site can't be reached"). Yggdrasil Home now asks Home Assistant for its local IPv4 address, adds it to the automatic certificate and uses it for the link. `homeassistant.local` still works, so paired devices keep their address, and the trusted root certificate is unchanged. A configured `tablet_host` and external certificates work as before.

---

## v0.1.2-alpha.9 (2026-12-28)

### Added
- **Access settings for regular users:** Administrators can now choose in **HA Setup → Access for regular users** which views and modules non-admin Home Assistant users see, and which device types they can control (lights, switches and peak guard, climate, fans and humidifiers, covers). The server enforces the choice for device control, hidden views, the floorplan, Blueprints and the activity log. Without a saved choice, access is unchanged. Locks, alarm panels and project editing stay blocked. Paired tablets are not affected.

### Changed
- **Cleaner limited access:** Paired tablets and non-admin users no longer see **New view**, **Add card** and **Customize view**, since those edits were never saved for them.
- **Snapshots:** Project snapshots include the access settings. Restoring an older snapshot without them keeps the current settings.

---

## v0.1.2-alpha.8 (2026-12-27)

### Added
- **Access for non-admin Home Assistant users:** Yggdrasil Home now appears in the sidebar and companion app for every Home Assistant user, not only administrators. Non-admin users get the same limited access as paired tablets: they can view the project and control its lights, switches, fans, climate and covers. Locks, alarm panels, project editing, backups, deployment, device pairing and other administrator functions stay blocked by the server. The server checks each user's role with Home Assistant and denies administrator access when the role cannot be confirmed.

---

## v0.1.2-alpha.7 (2026-12-20)

### Fixed
- **CI Server Integration Tests & Docker LTS Pinning:** Build `frontend/dist` inside the `Server Security & TLS Tests` CI job so live static/TLS endpoint checks pass on fresh GitHub runners, and pin Dependabot Docker updates to the Node 22 LTS major line.

---

## v0.1.2-alpha.6 (2026-12-20)

### Security
- **GitHub Repository Security & CI Hardening:** Added `SECURITY.md` (Private Vulnerability Reporting policy and operational security boundaries), `.github/CODEOWNERS`, `.github/dependabot.yml` (npm, Docker, and GitHub Actions updates), SHA-pinned `.github/workflows/ci.yml` (frontend unit tests + build, sequential server security/TLS/storage tests, `npm audit`, privacy/secret leak guard, and Docker build verification), and `.github/workflows/dependency-review.yml` for pull requests.
- **Deterministic Server Builds & Secret Ignore Rules:** Switched the add-on `Dockerfile` server stage from `npm install` to lockfile-enforced `npm ci --omit=dev` (with synced `server/package-lock.json`) and expanded `.gitignore` to block `.env*`, keystores, and SQLite/database files.

---

## v0.1.2-alpha.5 (2026-12-20)

### Improved
- **Clear Display Names for System Modules:** Renamed the user-facing navigation tabs, headings, tooltips, and bilingual (`NO` / `EN`) UI copy for the five Norse-codenamed subsystems to self-explanatory display names while keeping all internal project names, API paths, storage keys, and `vanaheim_` HA automation prefixes unchanged:
  - `Vanaheim` → **Blueprints** (`Blueprints`)
  - `Heimdall` → **Systemhelse** / **System Health**
  - `Ratatosk` → **Enheter & nett** / **Devices & Network**
  - `Hugin` → **Aktivitetslogg** / **Activity Log**
  - `Mímir` → **Sikkerhetskopi** / **Backup**

---

## v0.1.2-alpha.4 (2026-12-19)

### Added
- **Vanaheim Restart-Safe & Always-Enforce Numeric Threshold Modes:** Added a 3-mode **Trigger mode** selector on `Numeric Threshold` (`trigger.numeric_state`) nodes:
  - **Crossing + on HA restart (recommended, default for new nodes):** Fires once on threshold crossing (never fighting manual adjustments) plus catches already-out-of-range values on `homeassistant: start` via a native `condition: numeric_state`.
  - **Always enforce (every reading + restart):** Compiles to a sensor `state` trigger + `homeassistant: start` guarded by `condition: numeric_state` so hard safety/frost overrides fire immediately even when the sensor is already below/above the threshold.
  - **Threshold crossing only (standard HA):** Classic edge-triggered behavior (preserved for existing graphs).

---

## v0.1.2-alpha.3 (2026-12-19)

### Improved
- **Vanaheim Full-Graph Multi-Trigger Simulation & Climate Label Auto-Sync:** Added an **All triggers (full graph)** mode (default when a graph has multiple triggers) to the Vanaheim Simulator so graphs combining `Schedule (Start → End)` with sensor triggers simulate every trigger and branch in one run. Updating target temperature (`°C`) or HVAC mode (`heat`/`off`/`auto`/`cool`) in the Inspector now also keeps preset node titles (`· 17.5°C`, `· Heat`, `· Off`) in sync automatically.

---

## v0.1.2-alpha.2 (2026-12-19)

### Added
- **Ratatosk · Devices and Zigbee mesh:** a new module, available in Ingress and with your own token but not on paired tablets. It has three parts:
  - **New devices inbox:** follows the Home Assistant device and entity registries live and lists devices added since your last acknowledgement. You can set name and area, open the device in HA, or dismiss it. The acknowledgement survives restarts in add-on storage.
  - **ZHA network map:** shows coordinator, routers and end devices with LQI/RSSI and neighbour links coloured by link quality, with filters, zoom, device details and an on-demand **Scan now**.
  - **ZHA pairing:** **Permit joining** for 60–254 seconds through the whole network or one chosen router, with live join progress.
  Demo mode includes an anonymous sample network. Paired tablets are blocked from the registry subscriptions, ZHA commands and device updates Ratatosk uses.

### Security
- **Paired tablets no longer get full Home Assistant admin access through the WebSocket bridge:** `/api/ha-ws` previously forwarded every command from paired tablets (port `8099`) to Home Assistant using the add-on's admin token. Tablets are now limited to a server-side allowlist: reading states, registries, history, statistics and logbook, `state_changed` subscriptions, automation traces, and simple control of `light`, `switch`, `fan`, `input_boolean`, `humidifier`, `climate` and `cover` entities that are part of the Yggdrasil project (bindings, layout or floorplan). Everything else, including user/config changes, scripts, templates, backups, locks and alarm panels, is rejected. Messages are re-serialized before forwarding; batched, binary and non-JSON frames from tablets are dropped. Ingress (Home Assistant admins) is unchanged.
- **Tablets are read-only for the shared project:** paired tablets can no longer change layout, floorplan, bindings or Vanaheim graphs and snapshots (`403`); they can still change their own UI language. The tablet settings show a short notice explaining this.
- **Disconnect all tablets:** a new Ingress-only **Disconnect all tablets** button signs out every paired tablet and closes their live connections immediately. Factory reset now also closes live tablet connections instead of leaving them open until the 24-hour session expiry.
- **Hardening:** the unauthenticated pairing request body is limited to 4 KB, tablet WebSocket frames are limited to 256 KB, and upstream connection errors no longer echo internal error text to clients.

---

## v0.1.2-alpha.1 (2026-12-19)

### Improved
- **Vanaheim Simulator Start → End Schedule Walkthrough & Persistent Simulation Log:** Running the Dry-Run Simulator on `Schedule (Start → End)` now walks through both Start and End phases by default (with real clock delta between Start and End), validates missing actions, invalid JSON data, and unknown entities with clear error messages, and automatically saves simulation logs locally with 1-click **Copy log** / **Download `.txt`** and a **Saved logs** history drawer inside the Simulator.
- **Hugin · Activity Log Duplicate Trigger Collapse:** Collapsed duplicate live `triggered` rows when Home Assistant Logbook already recorded the richer `triggered by time` entry within the same 2-second window.

---

## v0.1.1-alpha.10 (2026-12-19)

### Improved
- **Vanaheim Live HA Out-of-Sync Warning & Entity Title Auto-Sync:** Vanaheim now continuously compares the active graph against the deployed Home Assistant automation and highlights an amber **Update in HA now** banner/button whenever local edits have not been pushed to HA Core yet (preventing confusion after clicking Save). Changing `target.entity_id` on an action node now also displays the resolved entity friendly name + live state and automatically updates matching node titles so the canvas label never misleads about which device is controlled.

---

## v0.1.1-alpha.9 (2026-12-19)

### Improved
- **Hugin · Activity Log Live Trace Auto-Refresh & Per-Automation Fallback:** Automatically refreshes HA automation traces 1.5s after any live automation activation arrives, falls back to per-automation `item_id` queries (prioritizing Vanaheim automations) if global `trace/list` is empty/unsupported, and surfaces any trace API error directly in **Hugin · Log**.

---

## v0.1.1-alpha.8 (2026-12-18)

### Improved
- **Hugin · Activity Log Embedded Automation Traces:** Merged Home Assistant automation execution traces (`trace/list` + inline expandable `trace/get` step-by-step details) directly into **Hugin · Log** alongside Logbook and live events — showing exact trigger source, `last_step`, running/waiting pauses, skipped/aborted runs, manual-trigger `choose` hints, and HA errors with a 1-click **Errors & warnings** filter and **Copy trace** button so troubleshooting happens in one place without digging into HA Settings.

---

## v0.1.1-alpha.7 (2026-12-18)

### Added
- **Hugin · Activity Log (Dedicated Text Log Tab):** Live + persistent text activity log showing what activates, triggers, turns on/off, or changes temperature across Home Assistant — combining persistent HA Recorder Logbook history (`logbook/get_events`, 1h–72h, survives restarts) with real-time activation streaming, category filters (`Automations`, `Climate`, `Lights & switches`, `Sensors`), search, copy, and `.txt` export.

### Improved
- **Clean 2-Row Navigation Layout:** Separated top-level **System modules** (`2D/3D Floorplan`, `Power Consumers`, `Smart Load Control`, `Vanaheim`, `Heimdall`, `Hugin · Log`, `Mímir · Backup`) into the top row and **User custom views** (`Overview`, custom views, `+ New view`, and view controls) into the bottom row.
- **Clean `HH:MM` Clock-Time Inputs in Vanaheim:** Updated clock-time nodes (`Time of Day`, `Schedule`, `Wait Until Time`, `In Time Window?`) to use native `HH:MM` time pickers and display `23:00` instead of `23:00:00` in the UI while compiling cleanly to HA Core `HH:MM:00`.
- **Restart-Proof Chained Time Automations in Vanaheim:** Linear chains using `Time of Day → Actions → Wait Until Time → Actions` (including multiple chained time waits) are now automatically compiled into independent native Home Assistant `time` triggers with `choose:` routing instead of volatile in-memory `wait_for_trigger` pauses — surviving HA Core restarts, automation reloads, and re-deploys seamlessly. Conditional/event-triggered `Wait Until Time` nodes continue to use `wait_for_trigger` and now emit an explicit restart warning diagnostic.

---

## v0.1.1-alpha.6 (2026-12-18)

### Fixed
- **Vanaheim Deploy Diff Clarity & Time Format Normalization:** Normalized HA Core default empty fields (`description: ""`, empty `conditions: []`), key ordering, and `HH:MM` → `HH:MM:00` time strings across Vanaheim time nodes (`trigger.time`, `trigger.schedule`, `flow.wait_until_time`, `data.time_condition`) so freshly deployed automations immediately show **Saved & synced in HA** instead of false diff lines that could tempt a duplicate deploy.

---

## v0.1.1-alpha.5 (2026-12-18)

### Added
- **Full In-App Mímir · Backup Setup:** Configure Home Assistant's automatic backup schedule (daily/weekdays/off), time, retention (copies/days), database & add-on inclusion, and storage locations (local, Google Drive, OneDrive, NAS, HA Cloud) with encryption toggles directly inside **Mímir · Backup** via HA Core's `backup/config/info`, `backup/config/update`, `backup/agents/info`, `backup/info`, and `backup/delete` WebSocket APIs (preserving existing encryption keys).
- **1-Click Local Project Snapshot Restore & JSON Import:** Restore any saved SHA-256 snapshot or upload a downloaded `.json` project snapshot directly inside **Mímir · Backup** (`POST /api/archive/restore`, Ingress-only) with automatic pre-restore safety snapshot while preserving tablet TLS certificates and SQLite energy history.

### Fixed
- **Cold-Backup Trigger Reliability:** Automatic backup now initiates asynchronously via `backup/generate_with_automatic_settings` (with fallback to `backup.create_automatic`), preventing false error alerts when `backup: cold` briefly stops Yggdrasil Home during snapshotting.

---

## v0.1.1-alpha.4 (2026-12-18)

### Added
- **Mímir · Backup (Dedicated Tab):** Promoted Home Assistant backups, SHA-256 local project snapshots, SQLite energy history exports (`CSV`/`JSON`), and operational event logs to a dedicated top-level **Mímir · Backup** tab (Ingress / trusted loopback only, preserving existing paired-tablet restrictions), with a direct shortcut link in **HA Setup**.

---

## v0.1.1-alpha.3 (2026-12-18)

### Added
- **Smart Load Control (3-Step Wizard & Standalone HA Core Package):** Guided bilingual (`NO` / `EN`) wizard for setting an hourly kWh target, prioritizing up to 12 thermostats (`°C`) and approved switches via drag-and-drop or arrows with 1-tap wattage presets and auto-suggested measured power, running live + 7-day historical simulations, previewing/copying YAML, and exporting an opt-in Home Assistant Core package (`packages/yggdrasil_load_control.yaml`, starts `off` after every restart).
- **Safety Guardrails & Conflict Protection:** Enforces per-device temperature floors (with `0.5 °C` hysteresis), max pause timeouts, reverse-order gradual recovery (`0.1 kWh` margin), 10-minute anti-chattering cooldowns, `:xx:10` hour-rollover protection against Utility Meter reset races, deadlock-free helper recovery, automatic sensor-sanity and legacy Peak Guard conflict warnings, and zero helper/automation ID overlap with the existing single-heater Peak Guard.

---

## v0.1.1-alpha.2 (2026-12-18)

### Added
- **Heimdall System Health & Diagnostics:** Dedicated bilingual (`NO` / `EN`) diagnostics tab showing unavailable/unknown entities, low battery (`≤ 20%` or low-battery binary sensors), low Zigbee link quality (`LQI < 50`), out-of-range/invalid readings, 24h unchanged sensor advisories, broken references across HA Setup, dashboard cards, and the floorplan, 3D house alert markers with hover details, and a downloadable JSON diagnostic report.
- **On-Demand Vanaheim & HA Automation Trace Checks:** Live-mode scan inspects saved Vanaheim graphs (skipping wired `entity_in` targets, disabled nodes, templates, and YAML overrides) and checks the latest available Home Assistant trace per automation with friendly automation names (omitting raw trace error payloads).

### Fixed
- Removed Home Assistant entities (`new_state: null`) now clear immediately from live state instead of lingering until reconnect.

---

## v0.1.1-alpha.1 (2026-12-18)

### Added
- **Vanaheim Phase 4 — 1-Click Deploy & Activate to Home Assistant Core:** Deploy any valid Vanaheim graph directly into Home Assistant Core via Ingress (`/api/vanaheim/deploy/:id`, blocked `403` on paired tablets) with strict `vanaheim_` automation ID prefixing so non-Vanaheim automations can never be overwritten or removed. Includes a preflight YAML diff viewer, live **Active / Off in HA** toolbar pill with quick toggle and **Run now**, and safe **Remove from HA** removal.
- **Vanaheim Version Snapshots & 1-Click Rollback:** Automatic pre-deploy and manual per-graph snapshots (`/api/vanaheim/graphs/:id/snapshots`, bounded to 15 per graph) with 1-click restore into the editor.
- **Vanaheim One-Way HA-YAML Import:** Paste any existing Home Assistant automation YAML (`Import YAML`) to convert triggers, conditions, actions, waits, and branches into visual Vanaheim nodes (preserving unsupported blocks as Raw YAML nodes).
- **Elhub CSV/XLSX Usage Audit & Corrected Elvia Capacity Tiers:** Import Elhub CSV or Excel (`Time` sheet) files locally in the browser, compare hour-by-hour against Home Assistant Recorder or archived history, inspect Oslo DST-safe daily peaks and signed deltas, and export CSV/JSON audit reports. Corrected capacity tier threshold so exact `5.00 kW` enters Tier 3 and unified the dashboard hourly safety target at `4.9 kWh`.
- **Background SQLite Usage Archive, Operational Logs & Snapshots:** Continuous background logging in `/data/history/usage.sqlite` (10s for 30d, 1m for 5y, 1h for 20y, operational events up to 30d / 10,000 rows) with persisted monotonic watermarks to prevent restart double-counting, daily/manual/pre-reset SHA-256 project snapshots in `/data/recovery/`, offline `recover-project.mjs` CLI, HA cold backup (`backup: cold`), and an Ingress-only **Logs and backups** panel in HA Setup with HA automatic backup status/trigger (supporting Google Drive, OneDrive, NAS, or local destinations configured in HA).

### Fixed
- **Restart Double-Counting Guard in SQLite History:** Persisted per-source watermarks (`watermarks` table) in `usage.sqlite` prevent stale HA `get_states` timestamps replayed after a restart from double-counting already-flushed intervals.
- **Archive & UI Consistency:** Trimmed `totalEnergyKwh` binding whitespace in `energyEngine.mjs`, returned proper `400`/`404` status codes for invalid or missing project snapshot names, aligned the hourly forecast gauge tone at exact `4.90 kWh`, and fixed a React `0`-rendering edge case when database size is zero.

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
