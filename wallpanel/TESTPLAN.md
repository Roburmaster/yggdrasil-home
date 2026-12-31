# Trying the app on a real tablet

Take the parts in order. The first ones decide whether the rest is worth testing.

## 1. Can the tablet run it?

- [ ] The app installs and shows the welcome card.
- [ ] **Diagnostics > WebView version is 111 or newer.** The dashboard does not look right in older ones.
- [ ] Diagnostics shows the right model, screen size and memory.

## 2. Without a server

- [ ] Test page: the lines follow your fingers to the edges, and everything under the browser heading is green.
- [ ] Camera and motion: the status is running, and the squares follow you like a mirror.
- [ ] Stay out of the picture for five minutes: no movement is reported.
- [ ] Switch the light off and on: no movement is reported.
- [ ] Test dark screen: a touch wakes it. Movement wakes it too.
- [ ] Leave it in a dark room in the evening: it does not wake itself.

## 3. With Yggdrasil Home

- [ ] Without the household certificate the connection is refused with an explanation.
- [ ] With it the dashboard loads and is connected to Home Assistant.
- [ ] Restart the tablet, then the add-on: the pairing is remembered.
- [ ] Touch a light switch on a dark panel: the light does not change.
- [ ] Turn Wi-Fi off for two minutes: the dashboard reconnects.

## 4. Kiosk and startup

- [ ] Use as home screen and restart: the panel opens by itself.
- [ ] Optional: make the app device owner, test the full lock, and test giving the tablet back before you mount it.

## 5. Updates

- [ ] HA Setup shows the app version of the tablet.
- [ ] Update from the settings on the tablet: the pairing and settings are kept.
- [ ] Allow installation and display over other apps under Settings > About. HA Setup then offers to update the tablet.
- [ ] Update from HA Setup: the panel closes, opens again by itself and is still paired.
- [ ] Nothing is installed while you are using the panel.

## 6. Charging

- [ ] Choose the plug in HA Setup. The battery and whether it has power are shown there.
- [ ] At 80 % the plug turns off, and at 40 % it turns on.

## 7. A week on the wall

- [ ] The battery stays below 40 °C, and free memory does not fall day by day.
- [ ] The log has no repeated camera faults or restarts.
- [ ] The screen and the back are still flat.
