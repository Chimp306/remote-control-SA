# CTMP

Static site served at ctmp.uk. No build step.

- The menu at `/` has a local privacy cover. Sections can be opened directly.
- `/remote/` hosts Relay. Pair a toy and Civet under Devices. Remove pressure, tap [Zero Civet](remote/TOUCH.md#zero-civet), then capture Base, Half and Full. Create a guest link, share it privately, confirm your guest has joined and choose Enable guest. A short invite is a convenience, not proof of identity. End invite closes the channel. Stop disarms it. Guest controls use PeerJS. Live pressure is represented by a bar only while remote control is enabled.
- `/solo/` opens Solo with Adaptive and Manual controls. `/SOLO/` redirects there. The two older sections at `/solo2/` and `/suc/` remain separate.
- Try `/solo/?test=1`, `/remote/?preview=opossum` or `/remote/?demo=receiver` for simulated sessions. Solo demo settings and readings are temporary and never replace real calibration. No demo sends device commands.

## Solo

Choose Opossum, Lush Mini or VacuGlide under Devices. Pair each device before starting. Civet uses a live pressure reading in kPa as a proxy for arousal. The initial threshold is the midpoint of Half and Full. Adjust it in 0.1 kPa steps or type an exact value. You can copy a valid Relay calibration stored in this browser, then check it against the live reading. The dial measures progress from Base to the cutoff.

Adaptive requires Civet. Slow burn, Tease and Wildcard vary the time to build power, the depth of dips and how often patterns change. Patterns lets you restrict the rotation. Output eases near the cutoff. Crossing the cutoff requests zero straight away and counts one edge. Active build time excludes pauses and cooldowns. The latest interval contributes 70% to a running average after the first edge. Fast builds of eight seconds or less use the longest rest. At 70 seconds or more the controller uses the shortest. Faster builds soften the next restart. Recovery also requires at least 900 ms of readings at or below 78% of the calibrated span. The countdown can finish before the sensor settles.

Manual runs a chosen pattern or shuffles at each edge, with optional Civet cutoff. When enabled it uses the same release check and random rests. Solo starts with a 15-minute session limit. Pause preserves the timer, edge count and remaining cooldown. Stop keeps a summary until the next Start. Setup and pattern selection pause active play. A timing gap over 500 ms, loss of required hardware or stale Civet readings interrupt playback. Reconnection never authorises output. Press Escape to stop.

Both pages use the device manager under `solo2/`. Relay's VacuGlide limit is a direct motor percentage, adjustable from 0% to 100% and initially set to 40%. Solo Adaptive ceilings remain 40% for Opossum, 65% for Lush Mini and 35% for VacuGlide. The graphs show requested levels. VacuGlide uses the Autoblow cloud with its device token. Speed changes are spaced out. A cutoff or Stop takes priority. Keep physical controls accessible because Bluetooth loss, network delays and browser suspension can prevent delivery of a stop.

## Switching apps and stopping early

**Background play** starts on for Solo Adaptive, Solo Manual and the Relay host. Switching tabs or apps leaves the current session running while the browser delivers timely updates. Switch it off to pause Solo or disarm Relay on hiding the page. Guest touch, local tests and private valve holds always end when their page is hidden. The guest must touch again to resume control.

The clock uses a worker, a page timer and live Civet or guest events. Hidden hosts skip screen updates. A freeze, navigation or clock gap above 500 ms in Solo or 550 ms in Relay requests a stop and requires an explicit restart. A missing required Civet signal still interrupts control after 1.5 seconds. Android can suspend or discard a tab without time to deliver a stop. Keep physical controls accessible. Split screen lets you keep this page visible beside another app.

**Stop early** defaults to 0.35 seconds. Options are Off, 0.2, 0.35, 0.5 and 0.75 seconds. Within the final 12% of the Base-to-cutoff span the app estimates time to cutoff from rising readings over the last half second. An anticipated cutoff requests zero and counts once towards the normal cooldown. A sudden jump to the cutoff always triggers the original immediate stop. Actual timing depends on the readings, connection and device. Manual with Civet off has no automatic cutoff.

Both settings are remembered in this browser across Solo and the Relay host. For VacuGlide, Relay uses its own [three Stop early presets and cooldown feedback](remote/TOUCH.md#stop-early). Demos use temporary settings.

## Development

Run `npm run dev` to serve the site locally. Run all suites with
`node --test tests/*.test.mjs remote/*.test.mjs solo2/tests/*.test.mjs`.
Tests use simulated devices and do not establish physical firmware behaviour.
