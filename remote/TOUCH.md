# VacuGlide Touch in Relay

Select VacuGlide in Devices, or open `/remote/?toy=vacuglide`. The host enters the device token, pairs Civet and checks the calibration. Verify your guest before enabling them. Opossum and Lush keep their existing speed controls.

## Zero Civet

Stop guest control, open Devices and connect Civet. Remove all pressure and tap **Zero Civet**. Keep the sensor unloaded until the app shows **Zero set**. Relay sends the [Civet pressure reset command](https://github.com/dungeonlab-open/dglab-bluetooth-protocol/tree/main/civet-edging-sensor), waits half a second, then checks 12 fresh readings. If the stream is interrupted or unstable, repeat the reset.

The mean of these readings becomes the displayed zero. The small reference value is the sensor offset, which may be negative. Live pressure, captured levels and the editable cutoff use the same reference. The saved values and the detection logic stay in sensor units, so Solo can still import the calibration.

Every reset invalidates the previous calibration. Capture **Base**, **Half** and **Full** again, then check the cutoff before enabling your guest. In the receiver demo, stop first and use Devices to practise with simulated readings.

## Host controls

- **Hold to seal** opens Stroke −. **Let air in** opens Stroke +. The controls are local to the host and independent of the pad. They do not start the motor. Set the short mechanical stroke on the unit. The app cannot read the seal, position or vacuum pressure.
- Releasing either button requests closure. A two-second timer also requests closure on a long hold. A delayed open triggers a second close after it resolves. The app blocks further commands on a failed valve operation. Check the unit directly, then use Devices to reconnect at zero. A closed valve does not release existing vacuum. Network interruptions or browser suspension can delay or prevent delivery. Keep the physical controls accessible.
- The app does not run timed suction pulses. The [manufacturer’s API](https://developers.autoblow.com/reference/http-api-v1-vacuglide/) exposes two independent valves without an identified Medium maintenance preset.
- **Max motor speed** sets the VacuGlide motor target ceiling directly in 1% steps from 0% to 100%. The default is 40%. The bottom of the pad requests 5% unless the ceiling is lower. A ceiling of 1–5% gives a constant speed while held. Raising the ceiling or setting it to zero cancels the current touch. Lowering it limits the next command and requests a stop if a higher speed is still in transit.
- Both the host and the guest can press **Stop**. The host must enable control again before a new touch can start playback.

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

The pad uses a fixed scale. Touching the top immediately requests the host limit, even on first contact. Start at the bottom for the slowest speed. A touch at the same height always requests the same speed for a given limit. At the default limit the bottom requests 5%, the middle 23% (rounded to a whole percentage) and the top 40%. **Lift to stop.** Both screens show the target and the limit.

A 450 ms contact timeout, lost connection, hiding the guest pad or the Civet cutoff cancels contact. Neither a heartbeat nor a delayed move can start the motor. The host sets a minimum cooldown from 1 to 60 seconds (default 10, remembered in this browser). Changes during a pause apply from the original edge. The guest sees the minimum, time remaining before the minimum, total elapsed time since the edge and live pressure changes. Once time and pressure checks pass, the guest can wait indefinitely, then tap **Resume control** and touch again. The vertical sleeve illustrates requested speed, not measured motion. The separate five-second local test without Civet stays limited to 1%.

**Edge level** runs from your calibrated Base to the host cutoff (100%). A predictive stop can occur earlier. The number describes pressure and cannot predict orgasm.

**Live pulses** appears only during an edge cooldown, from the automatic stop until the guest resumes. It marks brief rises followed by a fall in pressure. Movement can also produce peaks. The detector uses readings before the meter is capped, so pulses can still appear at 100%. Each mark lasts six seconds. The cooldown ring lights up with each peak. The guest can switch on **Vibrate during cooldown** in advance on compatible touch devices. The pulse trace is inside the cooldown dialog only. During play the background and receiver light stay steady, while the sleeve follows the speed target and the edge level tracks pressure. Larger peaks request longer taps on the guest’s phone. Vibration starts off, stays local to the guest and resets when play stops. Pulse feedback cannot change motor speed, valve settings, stop detection or recovery.

The 30-second graph compares relative pace with the calibrated Civet signal. The end summary counts contact time, excluding gaps and cooldowns from build durations. The reported speed is a requested setting. Arousal is a pressure proxy. Session history stays in page memory.

## Testing

- `/remote/?demo=receiver&toy=vacuglide` simulates the host and valves.
- `/remote/?preview=vacuglide` simulates the guest pad and cooldown. Tap **Preview next edge** for a series of fading pressure pulses.
- `node --test tests/*.test.mjs remote/*.test.mjs solo2/tests/*.test.mjs` runs the suites with mock transports.

The simulations do not establish actual valve direction, motor movement or cloud response times on a physical device.
