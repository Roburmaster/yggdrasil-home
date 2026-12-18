# Yggdrasil Home — HAOS Add-on & Smarthus-system

**Yggdrasil Home** er et totalsystem for styring og visualisering av hele boligen koblet til Home Assistant (HAOS) — bygget for PC, nettbrett og HAOS-sidefeltet.

## Funksjoner (v1.0)
- **Automatisk HAOS-tilkobling (`homeassistant_api: true`):** Kobler rett mot Home Assistant WebSocket via `SUPERVISOR_TOKEN` uten manuell token-liming per enhet.
- **Sentral synkronisering (`/data/yggdrasil-state.json`):** 3D-hus, etasjer, romformer (`m²`), taktype, plassering av enheter og egne visninger lagres sentralt på HAOS og synkes automatisk mellom PC og nettbrett.
- **Moduler:** Strøm & Effektvakt, Elvia kapasitetsledd, Strømbrukere-oversikt med effekt-simulator, 2D/3D Energikart & fleretasjes 3D-hus, egne visninger med valgfrie HA-kort, samt NO/EN-språk.

---

## Installere i HAOS direkte fra GitHub
1. I Home Assistant: gå til **Innstillinger → Tillegg → Tilleggsbutikk**.
2. Klikk menyen (**`⋮`**) øverst til høyre → **Repositorier** (*Repositories*).
3. Lim inn URL-en og klikk **Legg til**:
   ```
   https://github.com/Roburmaster/yggdrasil-home
   ```
4. Oppdater siden, finn **Yggdrasil Home** nederst i Tilleggsbutikken og klikk **Installer** (første bygg tar 1–3 min).
5. Slå på **Start ved oppstart**, **Watchdog** og **Vis i sidefeltet** → klikk **Start**.

### Tilgang etter oppstart
- **I Home Assistant:** Klikk **Yggdrasil Home** i sidefeltet (Ingress).
- **På nettbrett (egen fullskjerms app):** Åpne `http://homeassistant.local:8099` (eller `<HA-IP>:8099`) og velg **Legg til på startskjermen**.

---

## Arbeidsflyt: Lokal testing → Publisering til HAOS

### 1. Test lokalt på PC (endrer ingenting på HAOS)
```powershell
.\dev.ps1
```
- Frontend (hot-reload): `http://localhost:5174`
- Backend (synk-API): `http://localhost:8099`

### 2. Publiser ny versjon til GitHub & HAOS
Når alt er testet lokalt:
```powershell
.\release.ps1 "Kort beskrivelse av endringen"
```
Skriptet bygger og sjekker koden, øker versjonsnummeret i `yggdrasil_home/config.yaml`, committer og pusher til GitHub. Deretter trykker du bare **Sjekk etter oppdateringer → Oppdater** i HAOS!
