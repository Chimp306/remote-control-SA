# VacuGlide Touch in Relay

Select VacuGlide in Devices, or open `/remote/?toy=vacuglide`. The host enters the device token, pairs Civet and checks the four readings. The four-letter invite works as before. Verify your guest before enabling them. Opossum and Lush keep their existing controls.

## Host controls

- **Hold to seal** opens Stroke −. **Let air in** opens Stroke +. The controls are local to the host and independent of the pad. They do not start the motor. Set the short mechanical stroke on the unit. The app cannot read the seal, position or vacuum pressure.
- Releasing either button requests closure. A two-second timer also requests closure on a long hold. A delayed open triggers a second close after it resolves. The app blocks further commands on a failed valve operation. Check the unit directly, then use Devices to reconnect at zero. A closed valve does not release existing vacuum. Network interruptions or browser suspension can delay or prevent delivery. Keep the physical controls accessible.
- The app does not run timed suction pulses. The [manufacturer’s API](https://developers.autoblow.com/reference/http-api-v1-vacuglide/) exposes two independent valves without an identified Medium maintenance preset.
- The host chooses 0–50% of Relay’s 20% VacuGlide range in steps of five. The default of 40% allows motor targets from 1% to 8%. The highest cap allows 10%. Zero cancels contact.
- Perfect marks the guest’s position and relative pace. Slower and Close send messages. Pause disarms control and requires a fresh host grant. The guest and host can both stop playback.

## Stop early

Use the buttons below the live pressure bar to change prediction while the guest is playing. The percentage is measured from Base to your Civet cutoff. It sets where a rising trend can trigger a stop. Reaching the percentage alone does nothing.

| Setting | Prediction starts | Look ahead |
| --- | ---: | ---: |
| Default | 88% | 0.35 s |
| Cautious | 75% | 0.50 s |
| Extra cautious | 60% | 0.75 s |

The host can rate each stop once during cooldown. **Too early** steps down one level, **Just right** keeps the setting and **Too close!** steps up one level. **Back to host controls** lets you choose any level. The timer, recovery checks and absolute cutoff stay in effect. A sudden jump may give no advance warning.

The selection stays in this browser. The guest receives neither the choice nor your feedback. If you previously selected 0.5 or 0.75 seconds, Relay starts with the corresponding preset. Other previous settings start at Default. The receiver demo uses temporary settings.

## Switching apps

Background play is on by default. While the host uses another app the guest can keep controlling the pad. The host’s private valve holds end on switching away. Local tests always stop. Disabling Background play disarms the guest when the host page is hidden. A browser freeze or timing gap requests a stop. Keep physical controls handy in case Android suspends the page before delivery.

After an early stop, the timer must finish and pressure must fall below both the cutoff and the reading that triggered the early stop. The guest then needs a new touch.

## Guest controls

Hold anywhere to begin at minimum speed. Slide up to increase pace or down to decrease it. The first 70% of travel controls half the speed range. Lift to request a stop. A 450 ms contact timeout, lost connection, hiding the guest pad or the Civet cutoff cancels contact. Neither a heartbeat nor a delayed move can start the motor. After an edge the guest can select a 15, 30 or 60 second cooldown. Wait for a reading below cutoff and touch again.

The 30-second graph compares relative pace with the calibrated Civet signal. The end summary counts contact time, excluding gaps and cooldowns from build durations. The reported speed is a requested setting. Arousal is a pressure proxy. Session history stays in page memory.

## Testing

- `/remote/?demo=receiver&toy=vacuglide` simulates the host and valves.
- `/remote/?preview=vacuglide` simulates the guest pad, feedback and cooldown.
- `node --test tests/*.test.mjs remote/*.test.mjs solo2/tests/*.test.mjs` runs the suites with mock transports.

The simulations do not establish actual valve direction, motor movement or cloud response times on a physical device.
