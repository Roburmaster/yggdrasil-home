# Yggdrasil Home (Alpha 0.1)

**Yggdrasil Home** is a modern, spatial 2D/3D smart-home control center built to run directly alongside Home Assistant OS (HAOS). It is designed as a unified interface for operating your entire home — across desktop, Home Assistant sidebar, and dedicated wall-mounted tablets.

> **Note:** Yggdrasil Home is primarily built as a personal smart-home project for my own home and shared openly as open source. It starts completely clean (zero personal entities hardcoded) and lets you start from scratch, auto-detect sensors & import your real Floors/Areas from Home Assistant, or explore Demo mode.
>
> **Status: Alpha 0.1 (`experimental`)** — Core architecture, 2D/3D multi-floor house engine, HA Floor/Area auto-import, custom view builder, central sync, and the real-time Energy & Peak Guard module are live. Additional whole-home modules are planned next.

## Smart load control

Open **Smart load control** from the navigation bar or Peak Guard. Drafts stay in the current tab until reload or a change of meter bindings or mode. The wizard sends no device commands. Demo mode is preview-only.

1. Choose an hourly budget and verify both whole-home sensors. Use instantaneous power in W or kW and energy since the top of the hour in Wh or kWh. The second must reset every clock hour. Use a Home Assistant hourly Utility Meter if needed. The add-on fallback cannot replace HA sensors for independent operation.
2. Add only loads you can safely defer. Enter normal running watts, not standby power. Drag or use arrows to place the first load to pause at the top. Unlisted devices are excluded. Use single-setpoint Celsius thermostats in heat mode or switches explicitly approved for automatic restart. Avoid critical equipment. A manual thermostat target change or a switch turned back on releases the pause when observed. A switch already paused cannot signal a manual request to stay off through its unchanged state.
3. Try a sample hour or the last seven days of available home history. Historical data comes from the existing dashboard meter history, independent of the wizard selectors. Each complete hour is modeled separately with constant demand and all selected devices initially available. The estimate omits actual device activity, comfort and rebound. It cannot predict savings or guarantee a tariff tier.
4. Before installation, disable conflicting automations including legacy Peak Guard for the same devices. Download the package and review it privately. With HA packages enabled via `homeassistant.packages: !include_dir_named packages` (nested under `homeassistant`), place `yggdrasil_load_control.yaml` in the packages directory. Check HA configuration and restart. Verify the helper IDs and turn on `input_boolean.yggdrasil_load_control` in HA. Leave the automation enabled for recovery. The helper starts off after every restart.

HA Core evaluates at `:xx:10` every minute (leaving 10 seconds at the top of each hour for Utility Meters to reset) and projects the current hour from energy spent and the remaining time at current power. It pauses at most one eligible device each minute and rechecks demand. Thermostats keep their mode and receive a lower target only above the comfort threshold. Normal recovery considers loads in reverse order with 0.1 kWh headroom after the estimated load returns. A ten-minute cooldown also applies after helper initialization.

A timeout, low room reading, disabling control, or missing or stale meter data (5 minutes for instantaneous power, 60 minutes for hourly energy using `last_reported` with `last_updated` fallback) prioritizes restoration, possibly for several devices together. Deadlines and saved targets use HA helpers. Recovery depends on HA, intact helpers and reachable devices. Check actual device states after failures. Before replacing or removing the package, turn the helper off and wait for all devices to recover and all `input_number.ygg_load_*` deadlines to return to zero.

## System Health (`Heimdall`)

Open **System Health** to search findings by name, entity ID or source. Counts refer to entities. A single device can expose several entities. The 3D house marks affected nodes and linked controls with an amber exclamation mark. Missing references are checked against configured bindings, dashboard cards and the floorplan after Home Assistant supplies its state list.

Battery warnings use 20% or less or a low-battery binary sensor. Link quality below 50 is a heuristic for exposed LQI sensors. A power, temperature or humidity sensor with no state or attribute changes in 24 hours may still be reporting normally. Check history before taking action.

In live mode, **Check Blueprints and HA traces** reads saved graphs and the latest available trace per automation on demand. It checks literal entity IDs in node configuration, skipping wired targets, disabled nodes, templates and YAML overrides. Trace availability depends on permissions and retention. Run the check again after edits. No automation is executed.

**Download all findings** saves a local JSON snapshot including names and IDs, even when filters are active. Keep reports private.

## Devices & Network (`Ratatosk`)

**Devices & Network** (project module `Ratatosk`) is available to administrators in Home Assistant Ingress and with your own access token. It is hidden with limited access, and the server rejects its commands there.

- **New devices:** Follows the Home Assistant device and entity registries live. Devices added since you last pressed **Acknowledge all** appear in the inbox. There you can set a name and area, open the device in Home Assistant, or dismiss it. The first visit shows devices added in the last 7 days. Only the acknowledgement time and dismissed device IDs are stored. The inbox needs a Home Assistant version that reports when devices were added.
- **Network map (ZHA only):** shows the coordinator, routers and end devices, with device LQI/RSSI and each neighbour link coloured by the weaker direction (good ≥ 170, fair 100–169, weak < 100). Dashed lines are router-to-router links. The map uses the last neighbour scan that ZHA stored. **Scan now** asks ZHA for a new scan, which adds traffic and can slow the Zigbee network for up to a couple of minutes.
- **Add device (ZHA only):** **Permit joining** opens the Zigbee network for 60–254 seconds, either through the whole network or through one chosen router (**Pair through this** on the map). Join progress is shown live. Any nearby Zigbee device can join while the network is open. **Stop joining** and leaving the tab close the network again.

Zigbee2MQTT and Z-Wave JS networks are not shown yet. Network data is kept in memory only.

## Features in Alpha 0.1
- **Interactive 3D House & 2D Floorplan:** Stack multiple floors in 3D, click any floor to lift upper levels and inspect/control devices, choose customizable 3D roof types (Gable, Sloped, Flat, Hip), draw custom polygon room shapes with live `m²` & `W/m²`, or import your own floorplan image.
- **Universal Custom Views & Cards:** Create unlimited custom views and add built-in modules or **any Home Assistant entity** (thermostats, switches, lights, sensors, gauges), with per-card and global minimize controls. Sensor cards can combine up to six measurements with trend and graph, and the pencil button in customize mode edits a card later. Lights, thermostats, covers, fans, weather, media players and numeric sensors also have an **Advanced** animated card type, and the **Room card** tab collects up to 16 devices from a Home Assistant area on one card. Cover art is shown when Yggdrasil Home is opened inside Home Assistant.
- **Real-Time Energy & Peak Guard Module:** Live power gauges, hourly forecast, interactive power history, animated power flow breakdown ("Consumers" + What-If load simulator), Peak Guard controls, and capacity-tariff tracking.
- **Zero-Token HAOS Integration:** Uses `homeassistant_api` (`SUPERVISOR_TOKEN`) to bridge WebSocket telemetry and controls automatically inside HAOS.
- **Centralized Multi-Device Sync:** Layouts, 3D house geometry, rooms, roof settings, and custom views are persisted in `/data/yggdrasil-state.json` on HAOS and included in Home Assistant backups — sharing settings across devices on reload.
- **Bilingual UI:** Instant Norwegian (`NO`) and English (`EN`) language switch.

## Getting Started
1. Click **Install** (initial Docker build takes 1–3 minutes).
2. Enable **Start on boot**, **Watchdog**, and **Show in sidebar**.
3. Click **Start**.

## Accessing Yggdrasil Home
- **Inside Home Assistant:** Open **Yggdrasil Home** from the sidebar (Ingress), also in the companion app. All Home Assistant users can open it. Users who are not administrators get [limited access](#limited-access).
- **Standalone tablet:** Open **HA Setup** through Ingress to find the HTTPS link and pairing code.

### Set up encrypted tablet access

1. Open **Yggdrasil Home → HA Setup** through Home Assistant Ingress. Use a trusted HTTPS connection to Home Assistant. This app does not configure the Home Assistant server itself.
2. Check the displayed tablet address. The automatic certificate covers the local IPv4 address of Home Assistant and `homeassistant.local`. The link and QR code use the IP address, because many phones and tablets cannot resolve `.local` names. Reserve the address in your router so it does not change. To use another address, set `tablet_host` to a resolvable DNS name or stable IPv4 address for the HAOS host, without a scheme or port. If the address cannot be detected, `homeassistant.local` is used. The link only works on your home network. Restart after changing options.
3. For a local certificate, use **Download** on the tablet through Ingress, or transfer the public `.cer` file securely. Before trusting it, compare the downloaded certificate's SHA-256 fingerprint with the app log viewed over a separate trusted connection. For example, on Windows use `Get-FileHash .\yggdrasil-home-ca.cer -Algorithm SHA256`. Ignore spaces, colons and letter case. Stop if the values differ.
4. Follow **Trust** for your device. A trusted root can authorize other websites. Install it only on devices you control. See [Apple's trust instructions](https://support.apple.com/en-us/102390) or [Android certificate settings](https://support.google.com/pixelphone/answer/2844832?hl=en). Never bypass certificate warnings.
5. Choose **Connect** and scan the QR code or open the link. The QR code is generated on the device and contains only the HTTPS address. If you changed the host port, use your mapped port instead of 8099. For a home screen app, install it first and then pair from inside the app.

#### Certificate management

- **Automatic mode** is on by default. When both default files are absent on first use, the app creates a unique local certificate authority (CA) and a 90-day server certificate. Every minute it checks for changes. It renews the server certificate with 30 days left or when the hostname or detected IP address changes. The same CA remains trusted. If issuance fails during renewal, a still-valid matching certificate remains active while the app retries.
- **External certificates** take priority. Supply a PEM chain with the server certificate first and its matching unencrypted key in `/ssl/fullchain.pem` and `/ssl/privkey.pem`, or set `certfile` and `keyfile` to other filenames in that directory. Set `tablet_host` for wildcards. Renew through your provider. After an external pair is detected, the app records that choice in `/data/tablet-external`. Missing, partial or invalid files then disable direct access. Restore the external pair instead of switching trust silently.
- **Ingress only** is available by turning off HTTPS tablet access. To require external files, disable automatic local certificates. There is no HTTP fallback. Port 8100 stays private.
- **Backups and retirement**. The private CA and keys stay under `/data/tablet-tls`. Protect and encrypt backups. Dashboard reset preserves the CA. Never share private keys or copy them to clients. The root lasts about ten years. To retire it or respond to a suspected key leak, remove trust from all clients, stop the app and replace the certificate setup before pairing again. To start over with local credentials, securely archive the entire `tablet-tls` directory outside the data directory while stopped. Only remove the external marker if deliberately leaving external mode with both external files absent. Restart and verify the new fingerprint on every device.

### Pair a standalone device

From the Home Assistant sidebar, open Yggdrasil Home → **HA Setup** and generate a tablet pairing code. Enter it on the standalone device. Each code works once, expires after five minutes and allows five attempts. A paired tab can view the shared project and control the devices placed in it. Pair only trusted devices. With **Remember this device** on, the device gets a name and stays paired through browser, tablet and add-on restarts until you revoke it, or until it has been away for 90 days. With it off, pair again after closing the tab, restarting the add-on or reaching the 24-hour session limit. **Paired devices** in HA Setup shows each named device with its last contact, and **Revoke** signs out that one device and closes its live connection. The server stores only a hash of each device key, in `/data/tablet-devices.json`. Check the list after restoring an older add-on backup, because devices revoked since that backup are paired again.

### App for wall-mounted Android tablets

Yggdrasil WallPanel shows the dashboard in full screen, wakes the screen when someone arrives and recovers by itself. The source is in the [`wallpanel`](https://github.com/Roburmaster/yggdrasil-home/tree/main/wallpanel) folder. It needs Android 11 or later.

1. On the tablet, open Home Assistant in a browser, sign in as an administrator and open Yggdrasil Home → **HA Setup** → **App for wall-mounted Android tablets**. The Home Assistant app may not be able to download files, so use a browser.
2. Choose **Download the app** and open the file. Android asks once whether the browser may install apps. Compare the SHA-256 with the one shown if you moved the file another way. If Home Assistant is opened over plain HTTP, the page links to the same file on GitHub instead, because someone on the network could otherwise replace it.
3. With the automatic certificate, download the root certificate on the same page. Choose it in the app. It does not have to be installed in Android.
4. Open the app, choose **Connect** and follow the steps. Pair with a one-time code.

**Updates:** The add-on brings the app along, so updating the add-on also offers a new app version when there is one. Tablets with version 0.2.0 or later install it by themselves when nobody is using them. This needs Android 12 or later and two choices made once on the tablet: **Settings → About → Allow installation**, and **Display over other apps**, so that the panel can open itself again. Being the home screen is not enough for that. Otherwise someone must choose **Settings → About → Update now** on the tablet. HA Setup shows the version of each named tablet, and a button that updates it when the tablet can do that alone. Install a newer version over 0.1.6 or earlier once by hand. The pairing is kept.

**Charging:** An old battery that is always full and warm can swell. Under **Paired devices** in HA Setup, choose the smart plug that powers the tablet, and only that tablet. The plug must be a `switch` in Home Assistant. Yggdrasil turns it off when the battery reaches 80% and on when it falls to 40%. The app (0.2.1 or later) reports the battery every minute, or every five minutes while the screen is dark. When nothing has been heard for 20 minutes, or the add-on is stopped normally, the plug is turned on. If the tablet still gets power after three attempts to turn the plug off, Yggdrasil turns it on again, leaves it alone and shows a warning, because the plug then feeds something else. If the host loses power or crashes while the plug is off, the tablet runs on its battery until the add-on is back.

The app is built and signed outside the add-on and published as a GitHub release. The add-on image contains one exact file, checked by SHA-256 when the image is built and again at startup. The app only accepts a newer version of itself with the same signature, from the server it is paired with.

### Connecting an app

A wall panel app uses the same API as the dashboard, over HTTPS on the tablet port. Trust the household CA for this connection only. Never put a code or key in a URL or a log.

| Step | Request | Response |
| --- | --- | --- |
| Pair | `POST /api/pair` with `Content-Type: application/json` and `{"code":"1234567890","name":"Hallway"}` | `200 {"session":"<64 hex characters>","device":{"id":"...","name":"Hallway"}}` |
| Use | Header `X-Yggdrasil-Session: <key>` on every `/api/` request | `GET /api/info` returns `device: {"id","name","rotate"}` |
| Live data | WebSocket `/api/ha-ws` with the key as `Sec-WebSocket-Protocol` | Home Assistant messages, starting with `auth_ok` |
| Report the wall panel app | `GET /api/info` with `X-Yggdrasil-App: wallpanel/<version>; update=auto\|manual\|failed` | The answer has `wallpanel` with `versionCode`, `versionName`, `size`, `sha256` and `requested`, when the add-on brings the app along |
| Report the battery | `GET /api/info` with the header above and `X-Yggdrasil-Battery: <0-100>; plugged=yes\|no` | As above. The server switches the chosen plug |
| Download the wall panel app | `GET /api/wallpanel/apk` with the key | The APK file, or `404` |
| Replace the key | `POST /api/tablet-key/rotate` with the current key, when `device.rotate` is true | `200 {"session":"<new key>"}` |

- `name` is 1 to 40 characters. Without `name` the response has no `device` and the session ends after 24 hours or a restart, as before.
- Pairing answers `400` for an invalid name (the code can still be used), `401` for a wrong, used or expired code and `503` when the device could not be saved.
- For a stored key, only `401` means that it has been revoked or has expired. Keep the key on `503`, other errors and lost connections, and try again later.
- Save a new key before using it. The old key works until the new one has been used, and for 24 hours after that.
- A request with an `Origin` header must use the server's own address. Native clients can leave the header out.

#### Limited access

Paired tablets, and Home Assistant users who are not administrators, have limited access:

- **Read:** entity states, area/device/entity registries, history and statistics. Logbook, automation traces and saved Blueprints only when a module that uses them is turned on for that client.
- **Control:** turn on/off/toggle for `light`, `switch`, `fan`, `input_boolean` and `humidifier`, temperature and HVAC mode for `climate`, and open/close/stop/position for `cover`, only for entities used in the project's bindings, layout or floorplan. Locks, alarm panels and other services are never available with limited access.
- **Read-only project:** layout, floorplan, bindings and Blueprints (`Vanaheim`) graphs can only be changed by an administrator through Ingress. The language can still be changed.
- **Not available:** backups, deployment, archive, tablet pairing and certificate download.

#### Access for regular users

Open **HA Setup → Access for regular users** as an administrator to narrow what users who are not administrators can see and control. The choice applies to all such users, not to one person, and does not affect administrators or paired tablets.

- **Views and modules:** untick what they should not see. At least one view must stay visible. New views are visible until you hide them.
- **Devices:** choose which device types they can control. Only devices in the project that are visible to the user can be controlled. Sensors chosen under **Select sensors and controls** always count as visible.

Changes to device control apply at once. Menus update when the user reloads the page. Hiding a view removes it from Yggdrasil Home for these users. It does not hide its entities elsewhere in Home Assistant.

The server asks Home Assistant for the user's role. If the role cannot be confirmed, access is limited. After changing a user's role, reload the page. A role change can take up to 30 seconds to apply, and pages that are already open keep their old access until they reload.

#### Access and behavior on tablets

Open **HA Setup → Access and behavior on tablets** as an administrator. The choices apply to all paired devices. Select a named device and turn on **Separate choices for this tablet** to give it its own.

- **Views, modules and devices** work as for regular users. Smart load control, Blueprints, System Health and the Activity log are off until you turn them on. Tablets never have HA Setup, backups or device pairing.
- **Start view** is shown when the page loads and after the chosen time without touch. The clock starts at the same time if it is on.
- **Dim the screen** darkens the page between two times of day. A touch makes it bright for half a minute. This does not change the backlight, which the tablet or a wall panel app controls.

The menu on a tablet is a small tab at the top of the screen. Tap it or pull it down. A tablet loads the page again within half a minute when the dashboard, its access, a PIN or the add-on version changes.

#### Lock a view with a PIN

Open the view as an administrator, choose **PIN** and enter four digits. Paired tablets and regular users must enter them to open the view, while administrators see it without. The view locks again when it is left, when the page reloads, or after two minutes without touch. After five wrong attempts the device must wait one minute, then two, up to an hour.

Until the view is opened, the server withholds its cards and refuses to control devices that are only on that view. Devices that are also on another view, in the floorplan or among the chosen sensors can still be controlled there. The PIN keeps family and guests out of a view. It is not protection against someone who can use the tablet's connection directly, because limited clients can read entity states from Home Assistant.

PINs are stored as salted hashes in `/data/view-locks.json`. If that file is damaged, no tablet or regular user can see the dashboard until it is restored or the dashboard is reset. Project snapshots do not contain PINs. Home Assistant backups do.

To sign out every paired device at once, open **HA Setup** through Ingress and choose **Disconnect all tablets**. Live connections close immediately.

Keep port 8099 on a trusted private network and never forward it to the internet. Use Ingress for remote access.

### Sensor settings and shared edits

In live mode, open **HA Setup → Select sensors and controls**. Choose the main meter, climate and peak guard entities. Select **None** to clear a field. Re-detection previews new choices. Select **Save bindings** to apply the whole set.

Reload to see another device's changes. If two devices edit the same section, the first save wins. Download the local copy before reloading and reapply any missing edits. Keep the download private. If storage cannot be read, stop the add-on, preserve the original state file and restore a known-good backup before restarting. To start over intentionally, use **HA Setup → Reset to fresh install** from Home Assistant (Ingress), which clears shared state, local browser settings, and active tablet sessions.

### Arranging and editing cards

Choose **Customize** above the cards. Buttons on the cards are off until you choose **Done**.

On screens at least 1024 pixels wide the cards stand in a grid of 12 columns:

- **Move:** Drag a card to where you want it. With a finger, tap the card first. A frame shows where it lands, and cards in the way move. Empty space stays where you leave it. Esc cancels.
- **Size:** Drag the right or bottom edge, or the corner. A card never gets smaller than its content. If the content needs more room later, the row grows.
- **Buttons and keyboard:** A chosen card has buttons at the bottom of the screen to move it, change its size, edit it or remove it. The arrow keys move a card, and Shift with the arrow keys changes its size.
- **Undo** (Ctrl+Z) takes back changes since you chose **Customize**. **Tidy up** pushes the cards up and removes the space between them.

All wide screens share the same layout. If a wall tablet needs its own, make a view for it and choose it as the start view of the tablet.

Narrower screens show one column, from the top left of the grid to the bottom right. There you can change the order by dragging the title bar or with the arrows. That order is set again when you move cards on a wide screen.

The pencil edits any card. Power Now and Hourly Forecast can be an energy core, a simple arc or a throttle, and Power Now can also show the last 24 hours as a ring. Both can also show the energy used so far this hour: choose **Used this hour**. All cards can have their own title, and the key figures card can leave out numbers you do not need.

**Add Card** starts with the animated cards. Pick one, then the device it should show. New cards are placed at the bottom.

A light can also be a round button. Choose **Circle button (hold)** under **Display**. Tap it to switch the light, and hold it to open the color wheel and sliders.

### Clock card

Choose **Clock** under **Add Card**, with digits or hands. Turn off what you do not need: date, weather now, forecast, living sky, battery and Power Now. The weather comes from the first `weather` entity in Home Assistant unless you choose another, and the forecast shows every third hour, or days when the source has no hours.

The battery is that of the device showing the card. The browser must be able to tell it: Chrome on Android can, Safari and Firefox cannot. Computers show none. You can choose a battery sensor from Home Assistant instead. Turn off the living sky if an old tablet becomes slow.

### Themes

Open **Theme** at the top of the page. Choose Standard, Smooth Modern, Sci-Fi HUD or Classic Luxury, or combine the parts yourself under **Compose your own theme**. The page shows the choice before you save it. All cards change their gauges, rings, charts, numbers and colors with the theme.

**Save for whole home** is for administrators and applies to every device without a theme of its own. **This device only** is stored in that browser or wall tablet, and **Follow shared theme** removes it again. The frosted surface can be heavy for older tablets.

### Power limit

Open **HA Setup → Power limit** and choose the limit for your home, for example the top of the capacity tier you want to stay in: 2, 5, 10, 15 or 20 kW, another number from 1 to 100, or no limit. Gauges, colors, the history chart, the hourly forecast and the capacity tariff card follow it on every device. New installations start without a limit. Installations from before v0.1.3-alpha.10 keep 5 kW until you choose something else.

The hourly target is 0.1 kWh below the limit, and the cut and reset levels follow it in the same proportion as before (4.6, 4.4 and 3.3 kWh for 5 kW). They are also the starting values of the Home Assistant package and of the load control wizard. The choice does not change automations that are already in Home Assistant.

## Electricity audit

Open **Elhub · Usage audit** on the dashboard capacity card. Choose a consumption CSV from [Elhub](https://elhub.no/artikler/veiledning-til-mine-strommalere) or a value-only XLSX export with a **Time** sheet, text timestamps and a consumption column. The upload limit is 8 MB. Files are parsed locally in this tab. Clear the import before handing the screen to another person. Downloaded reports contain private usage history.

1. Check that the file and the bound HA cumulative import sensor represent the same meter and direction. The app cannot verify the physical meter automatically. Choose a month and verify the start, end and consumption columns using the sample row. With no end column, select 60 or 15 minutes.
2. Choose **Compare with HA**. The app queries closed hours in the selected Oslo month. Without usable HA statistics it can show recent estimated power integration history for the same bound power sensor. Demo values never enter a report. A failed HA request still allows review of the imported data.
3. Compare available totals, the three largest daily maxima on separate dates and each tier. The signed difference uses matched hours only. An empty value means missing or incomplete data. A tilde marks an estimate. The hourly CSV includes UTC boundaries, local labels and quality flags. The JSON report also includes the calculation settings, summary and hourly CSV.

CSV supports semicolon, comma and tab separators, decimal commas in quoted or semicolon-separated values, and Wh or kWh (assumed when unspecified). Example headers are Fra, Til and Forbruk (kWh). Use timestamps such as 2025-01-01 00:00 or 01.01.2025 00:00. Supply explicit offsets for repeated autumn hours. Ambiguous or nonexistent local times are skipped with a warning. Duplicate intervals and mixed metering point IDs in a recognized ID column are rejected.

The report applies [Elvia residential tiers 1–5](https://www.elvia.no/nettleie/alt-om-nettleiepriser/nettleie-pris/) to every selected month as a comparison. A three-day average of exactly 5.00 kW starts tier 3. The separate dashboard target per clock hour is 0.1 kWh below the [power limit](#power-limit) you choose. Existing HA automations and cut thresholds remain unchanged. Check historical tariffs independently. The report does not calculate invoice charges or synchronize imported data to a server.

## Backup (`Mímir`)

Open the **Backup** tab (project module `Mímir`) through Ingress or use the shortcut in **HA Setup**. The development server also exposes this panel on loopback. Paired tablets cannot use the archive endpoints.

### Automatic backups

1. Add the [Google Drive integration](https://www.home-assistant.io/integrations/google_drive/) (or OneDrive / network storage) in Home Assistant and authorize your account there. The dashboard never asks for cloud credentials.
2. Open **Backup** via Ingress to configure Home Assistant's built-in automatic backup settings directly via HA Core's `backup/config/info`, `backup/config/update`, `backup/agents/info`, `backup/info`, and `backup/delete` WebSocket APIs: schedule (daily, selected weekdays, or off), backup time, retention (copies or days), database/add-on inclusion, and target destinations with per-location encryption toggles (preserving any existing HA encryption key). Use the direct link to **Settings → System → Backups** to add new OAuth cloud accounts or download your emergency kit.
3. Click **Start backup now** to initiate an automatic backup asynchronously via `backup/generate_with_automatic_settings` (with fallback to `backup.create_automatic`). Because Yggdrasil Home uses `backup: cold` to protect SQLite consistency, the app briefly pauses and reconnects during backup. Check the existing backups list in **Backup** and verify delivery at your external provider.
4. Test a restore on an isolated HA installation before relying on backups. Include the whole app data directory including logs, graphs, and tablet key material. Protect archives as secrets.

### Local snapshots and recovery

The server checks at startup and every 15 minutes. After the first nonempty project it takes a snapshot when the newest daily copy is at least 24 hours old. It retains seven daily snapshots and the latest manual, pre-reset, and pre-restore copy in `/data/recovery`. In **Backup**, you can create snapshots, download JSON copies, restore any saved snapshot in 1 click, or import and restore a previously downloaded `.json` snapshot file (`POST /api/archive/restore`, Ingress-only). Live restore validates the SHA-256 digest and schema in an isolated staging check before modifying live data, automatically creates a pre-restore safety snapshot first, and preserves `/data/tablet-tls` and `/data/history/usage.sqlite`.

For offline project recovery, run the following in a trusted source checkout with a trusted snapshot and an existing private output directory.

~~~sh
node yggdrasil_home/server/recover-project.mjs snapshot.json private-output
~~~

The tool checks the SHA-256 digest and rebuilds the project through the normal validators with new revisions in a new subdirectory. The checksum detects damage but does not authenticate a file. Inspect the output in an isolated instance. It never changes the active installation. Use HA restore for an entire installation.

### History and privacy

Background logging requires the managed server connection and saved live power or cumulative energy bindings. Streaming power estimates use the preceding sample, split at UTC interval boundaries. Unknown states, source changes, disconnects and gaps longer than two minutes interrupt coverage. Partial rows retain only the observed amount. Power data is buffered for about one minute. An abrupt shutdown can lose buffered intervals. Recorder data uses the bound cumulative sensor and can include later corrections. The first request covers roughly 32 days, then the latest 48 hours are checked every 15 minutes.

The private SQLite file /data/history/usage.sqlite requires Node 22.13 or later with node:sqlite. The server retains 10-second estimates for 30 days, minutes for 1,827 days and hours for 7,305 days. Cleanup runs every six hours. The event log keeps at most 10,000 grouped records for up to 30 days. The panel shows the database size and the latest 100 events. Logs can reveal occupancy patterns. Protect private downloads and avoid sharing them publicly.

Choose a UTC start date and interval to download CSV or JSON. The 10-second export spans one day, minutes span seven days and hours and events span 31 days. Each interval is identified by start, end, method and a pseudonymous source. Compare only one series at a time. The Elhub audit prefers live statistics and falls back to archived observations or complete estimates for current bindings. Missing data is never counted as zero by the archive.

## Blueprints (`Vanaheim`) automation deploy and snapshots

Blueprints (`Vanaheim`) graphs are stored under `/data/vanaheim/` and compiled to standard Home Assistant automation YAML. Direct deployment to Home Assistant Core (`/api/vanaheim/deploy/:id`) is restricted to Home Assistant Ingress (paired standalone tablets receive `403`). Every deployed automation is forced to use the `vanaheim_<graph_id>` ID prefix so Blueprints can never overwrite or remove non-Vanaheim automations. Before each deploy, the server saves a version snapshot under `/data/vanaheim/snapshots/<graph_id>/` (up to 15 per graph) for 1-click rollback. Existing HA automation YAML can also be imported one-way via **Import YAML** in the Blueprints toolbar.
