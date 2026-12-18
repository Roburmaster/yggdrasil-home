# Energy history, exports and recovery

Design proposal for HAOS, based on alpha.7. No collection, retention or backup settings change until implemented and configured.

## Where the data belongs

| Data | Location | Proposed default |
| --- | --- | --- |
| Raw sensor changes | Home Assistant Recorder | Keep the user's existing retention |
| Energy and power summaries | `/data/history/energy.sqlite` | 5 minutes for 90 days, hourly for 5 years |
| Operational events | `/data/history/events.sqlite` | 30 days or 10,000 entries, whichever comes first |
| Temporary troubleshooting | App stdout | Errors and state transitions, verbose mode expires after 15 minutes |
| Dashboard and graphs | Existing `/data/yggdrasil-state.json` and `/data/vanaheim/` | Preserve existing writers and revisions |
| Project recovery points | `/data/recovery/` | Last 7 daily snapshots and one before a migration or reset |
| Disaster recovery | HA encrypted backup including the app, copied off the HA host | Daily, retain 7 local and 30 external copies where supported |

Use paths relative to DATA_DIR in code. Keep history outside static assets, browser storage, Git and dashboard sync. SQLite supports indexed range queries and transactional updates with no additional service. Verify SQLite support on all shipped Node images before choosing a driver. One household series produces 25,920 five-minute rows and about 43,800 hourly rows at steady state. Measure actual disk and backup size before expanding to individual devices. A separate time-series server adds maintenance for little benefit at this scale.

## Collection and download

1. Start with a date-range CSV export from [Recorder](https://www.home-assistant.io/integrations/recorder/) using the existing statistics call in `haWebSocket.ts`. Replace browser-local month boundaries with the HA time zone. Explain when no statistics are available.
2. Reuse the background collector in the concurrent energyEngine.mjs work once integrated. Keep yggdrasil-energy.json as its private checkpoint. Its current limit of 1,080 hourly entries is useful for recent history. Reuse those entries for the first export, flag missing hours and add SQLite only when longer retention or finer resolution is needed. Never start a second collector. Use the saved live bindings only. Prefer a validated cumulative import meter and its hourly statistics. Reconcile completed hours on startup and after reconnect using an overlapping query and unique source, interval and UTC start keys. Replace provisional estimates when authoritative data arrives. Never add both together. Keep meter changes separate.
3. For power-only homes, integrate the previous watts multiplied by elapsed seconds divided by 3,600,000. Split at interval boundaries. Subscribe to live readings and verify freshness. Stop integration across unavailable states, restarts and stale readings. Use a configurable gap limit matched to the sensor's reporting cadence. Flag resets, gaps and partial hours. Never count unknown consumption as zero or assume negative power is import.
4. Store UTC boundaries and calculate local days using HA's time zone, including 23- and 25-hour days. Keep energy in kWh and time-weighted mean and observed peak power in W. Derive daily and monthly totals from hours. Mark aggregates incomplete if any required interval is missing. Commit rollups before pruning details.
5. Offer date range, resolution and preview in Energy, in English and Norwegian. Stream UTF-8 CSV for spreadsheets and versioned JSON for reuse. Include UTC start/end, local time with offset, kWh, mean W, peak W, source method, coverage and quality. Use blank values for missing measurements. Use fixed headers and validated numeric or enumerated fields. Generate downloads on demand with bounded ranges, relative URLs, existing authentication and no caching. Keep bulk exports Ingress-only by default.

## Norwegian billing reconciliation

Keep an independent record of imported energy for each metering point and interval. Preserve original readings, meter register start and end when available, source resolution, measurement method, completeness, ingestion time and correction history. Keep exported energy separate. Preserve exact zeros. The rolling collector history currently skips zero hours, so absence there cannot prove zero consumption. Never overwrite the local record with the supplier series.

Use [Elhub's monthly CSV](https://elhub.no/artikler/veiledning-til-mine-strommalere) as a reference after validating the file format, units, metering point and timezone. Archive the original privately with its checksum. Keep each corrected version. Store the applicable grid operator, tariff version, effective dates, time bands, energy rates, capacity thresholds and monthly charges separately from the power supply contract. Retain the invoiced tier and charges for comparison. Show differences in kWh and whether they change the monthly tier.

The [dashboard audit](yggdrasil_home/DOCS.md#electricity-audit) reads CSV and hourly XLSX files in the browser. The standalone Node utility accepts **normalized JSON**. Both share the same reconciliation code. Run from the repository root with a private input file outside Git.

```sh
node yggdrasil_home/server/energyAudit.mjs input.json
node yggdrasil_home/server/energyAudit.mjs input.json --csv
```

Example with a single hour and a deliberately incomplete reference:

```json
{
  "month": "2026-01",
  "meter": "sample",
  "tariff": "Elvia residential 2026 tiers 1-5",
  "thresholdsKw": [2, 5, 10, 15, 20],
  "local": [{"point":"sample","startMs":1767222000000,"endMs":1767225600000,"kwh":3.82,"quality":"estimated"}],
  "reference": [{"point":"sample","startMs":1767222000000,"endMs":1767225600000,"kwh":3.84,"quality":"measured"}]
}
```

Provide closed intervals only, with UTC epoch milliseconds, up to six decimal places in kWh and quality measured, corrected, estimated or partial. Use four distinct quarters or one full clock hour. CSV delta equals local minus reference. UTC distinguishes repeated autumn hours. The summary uses the three highest daily maxima on separate Oslo dates. Missing or estimated hours make results provisional. A null tier means insufficient days or a value beyond the supplied table. Under [Elvia's 2026 residential rules](https://www.elvia.no/nettleie/alt-om-nettleiepriser/nettleie-pris/) the next tier begins at the threshold itself. Verify the applicable tariff and any billing precision rules before comparing an invoice. This utility does not price energy or update the dashboard.

## Useful events

Record timestamp, category, severity, event code, outcome and optional duration or count. Log collector outages and recovery, binding changes, storage errors and conflicts, graph saves and deployments, backup results, restores and resets. Group repeated failures. Keep HA automation traces in HA. Avoid recording raw states, graph contents, names, addresses, request bodies, URLs, tokens, pairing details and keys. Restrict diagnostics to Ingress. A logging failure must leave dashboard sync and HA automations operational. Show stale data and disk pressure explicitly.

## Choosing backup destinations

Home Assistant owns the schedule, retention, credentials and destination selection. Yggdrasil should guide users to Settings → System → Backups and respect existing choices. Allow local storage alone or any combination of destinations enabled in HA, including network storage, Google Drive and OneDrive. Never preselect a cloud provider, require a cloud account or silently redirect a failed upload.

For example, add the [Google Drive integration](https://www.home-assistant.io/integrations/google_drive/) in HA, authorize the desired account there, then enable both local storage and Google Drive under backup locations. Keep encryption enabled for both. Run a backup, check that Yggdrasil Home is included and confirm the archive appears in the integration's Home Assistant folder in Drive. Keep the emergency kit outside that account.

Project snapshots and retained logs travel inside the encrypted app backup. CSV and JSON downloads remain local to the requesting user. Uploading individual reports would require a separate opt-in and verified file upload support for the chosen destination. A successful local backup alone cannot confirm cloud delivery.

## Backup and restore

- Configure [HA automatic backups](https://www.home-assistant.io/common-tasks/general/backups/) in Settings → System → Backups. Include HA configuration, Recorder history, Yggdrasil Home and other required apps. Verify the selected contents on the target installation. Keep a copy on a separate NAS or cloud destination and store the emergency kit separately. Protect the whole archive as it can contain the tablet CA private key.
- Start with [cold app backups](https://contributors.home-assistant.io/apps/reference/configuration/#backups) for consistent database files. Expect a short dashboard and collector outage. Reconcile from HA on restart and report any unrecoverable gaps. If interruption is unacceptable, test hot backups using consistent SQLite snapshots and coordinated project writes before excluding live files. Never copy an active SQLite file alone.
- Use the [Backup integration](https://www.home-assistant.io/integrations/backup/) for last success, next run and failure notification in HA, even when Yggdrasil is down. Mirror status in Yggdrasil and warn after 36 hours without success on a daily schedule. Report unknown status separately. Verify external delivery independently. No extra Supervisor privileges required for the proposed status view.
- For quick project rollback, coordinate existing writers to snapshot dashboard settings, bindings, language and graphs together with schema version, app version and checksums. Exclude credentials, TLS material, previous snapshots and history. Keep history through dashboard reset and offer separate explicit deletion. Explain retained snapshots before reset. Keep source releases in Git and independently back up unpublished development work on the development machine.
- Restore a project through Ingress with validation, a change preview and explicit confirmation. Save the current state first, block concurrent writes, recover interrupted restores, issue fresh revisions and reload clients. For host loss, restore the encrypted HA backup on an isolated system with automations disabled. Verify graphs, energy totals, gaps, certificate continuity and the next scheduled backup before reconnecting devices.

## Acceptance checks

Test with closed browsers, two clients, Wh and kW conversion, power-only integration, meter replacement, delayed statistics, daylight saving transitions and missing data. Compare CSV and JSON totals with the same HA period. Check access denial, redaction, bounded growth, full disk, corrupt databases and restart during writes. Test recovery from an external backup and a project snapshot separately. Record elapsed restore time and the last recovered interval. Never use a production reset as a test.
