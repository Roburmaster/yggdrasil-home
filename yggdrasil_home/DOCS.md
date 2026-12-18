# Yggdrasil Home (Alpha 0.1)

Totalsystem for smarthus i 2D/3D med sanntids strøm, effektvakt, Elvia kapasitetsledd, egne visninger og sentral synkronisering mellom PC og nettbrett.

## Kom i gang
1. Klikk **Installer** (første bygg tar 1–3 minutter).
2. Aktiver **Start ved oppstart**, **Watchdog** og **Vis i sidefeltet**.
3. Klikk **Start**.

## Tilgang
- **I Home Assistant:** Klikk **Yggdrasil Home** i sidefeltet (bruker HAOS Ingress + automatisk tilkobling uten manuelt token).
- **På nettbrett (egen fullskjerms app):** Åpne `http://homeassistant.local:8099` i Chrome/Safari og velg **Legg til på startskjermen**.

## Sentral synkronisering
Alt oppsett (3D-hus, etasjer, rom, taktype, plassering av enheter og egne visninger) lagres automatisk i `/data/yggdrasil-state.json` på HAOS, og følger med i Home Assistant-sikkerhetskopier.
