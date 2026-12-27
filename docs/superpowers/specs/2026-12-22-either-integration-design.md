# Work with either integration on its own: design

Date: 2026-12-22. Tracked in Plane as HASS-50.
Evidence: [oven tests of 2026-12-20](../../2026-12-20-integration-tests.md) and
[their log](../../data/2026-12-20-oven-test-log.txt).

## Why

Greg is dropping the cloud integration (`home_connect_alt`) for the local one (Home Connect Direct,
`homeconnect_ws`). The card was built for the cloud one, whose running time comes in whole minutes. The card
filled the gaps with its own clock, and that clock jumped after pauses.

## Goals

- One card works fully with **either** integration alone, and never assumes both are present.
- Each element is shown only when the configured entities report it reliably.
- No clock state kept in the card: every time shown is worked out from the current Home Assistant states.

## Non-goals

- Mixing entities from both integrations in one card.
- New elements for data only the local integration has (light, alarm clock, power).
- Controlling the oven from the card.

It has failed if a time jumps, or if a value left over from an earlier program is shown.

## Decided by Greg

- The cloud running (elapsed) time is never shown, and the clock-jump logic goes.
- When the oven is paused and there is no time to show, the card shows "paused" in amber in its place.
- The source is read from the values (approach A below).
- An oven that can't be reached shows "offline", not off.
- A finished program shows "finished" until the oven is switched off.
- No searching for entities when a card is added; example entity names are enough.
- Test on a temporary dashboard before merging, because HACS installs from `main`.

## Approaches

- **A. Read it from the values (picked).** A number with a time unit is local; `h:mm` text is cloud. No new
  setting, and existing configs keep working. If an integration changes its format, that value disappears until
  the card is updated.
- **B. An `integration: local | cloud` setting.** Explicit, but one more thing to set, and a mismatch with the
  entities gives wrong or missing values.
- **C. Show whatever is configured.** Simplest, but existing cloud configs include the elapsed entity, so they
  would show a broken timer until edited.

## What is shown

| | Local | Cloud |
|---|---|---|
| Running, timer set | remaining `05:20` | remaining `05:20` |
| Running, no timer | elapsed `09:36` | nothing |
| Paused, timer set | remaining, amber, frozen | remaining, amber, frozen |
| Paused, no timer | elapsed, amber, frozen | "paused", amber |
| Finished | "finished", white | "finished", white |
| Operation state `unavailable`, `unknown` or missing | "offline", dim | "offline", dim |
| Any other state | nothing | nothing |

When offline, the blue lines are off and no program, temperature or details are shown.

Program, temperatures, preheat bar, door and progress work with both. The remote start icon needs the optional
`remote_control_entity`. The local integration's sensor for it (`…_remote_start_allowed`) is disabled by default;
without it the card shows the connection icon. (Corrected 2026-12-27.)

## Time rules

Times are shown only while the operation state is `run` or `pause`. Each is calculated at a reference moment:

- `run`: now.
- `pause`: the later of the operation state's `last_changed` (when the pause began) and the time entity's own
  `last_updated` (so a duration changed during the pause is picked up).

This freezes the time during a pause and still works after a page reload.

| Value | Seconds |
|---|---|
| Remaining, timestamp (cloud) | timestamp − reference |
| Remaining, number with unit (local) | value in seconds − (reference − counted from) |
| Elapsed, number with unit (local) | value in seconds + (reference − counted from) |
| Elapsed, `h:mm` text (cloud) | ignored |

- **Counted from:** the entity's `last_updated`, but while running never earlier than the operation state's
  `last_changed`. A value sent during a pause isn't sent again on resuming if it hasn't changed, so counting from
  `last_updated` alone would add the pause (seen in the live test of 2026-12-22: 35 s ahead for 25 s).
- **Cloud finish time after a resume:** hidden for up to 10 s, until it is updated. Until then it is still the one from
  before the pause (seen for 4 s in the live test of 2026-12-22, over a minute too early).
- **Units:** `s`, `min` and `h`, because the display unit can be changed in HA. A number with any other unit, or
  none, is ignored.
- **Old values:** a numeric time counted from more than 90 s before the reference is ignored. The local integration
  refreshes times at least once a minute while running. It keeps old ones after a program ends, but clears them in the
  same second the next one starts (checked on 2026-12-22 with a 20-minute timer switched off early).
- **Order:** remaining if there is one, otherwise elapsed, otherwise "paused" (`pause` only) or nothing.
- **End of a timer:** a remaining time between 0 and −10 s shows `00:00`, so the card doesn't flip to elapsed just
  before the oven reports `finished`. Below −10 s it is ignored.
- **Progress doesn't decide which time is shown.** It reaches 100 about 3 s before a timer ends.

Check against test 2, paused at 10:30:14 UTC: the cloud finish time 10:35:34 gives 5:20 left. The local value,
0.08917 h at 10:30:13, also gives 5:20.

## Other changes

- **Program icon and label:** look up by a normalised key (lower case, `.` and `_` removed), so
  `Cooking.Oven.Program.HeatingMode.HotAir` and `cooking_oven_program_heatingmode_hotair` match the same entry.
- **Operation state:** `unavailable`, `unknown` or a missing entity becomes a new `offline` state. A missing entity
  used to count as `inactive`, so its existing test changes.
- **Progress:** unchanged (100 is hidden); decimals such as `40.0` already work.
- **Current temperature:** shown as a whole number (the local integration sends `142.0`).
- **Setpoint:** a `sensor` or a `number` entity. No code change expected, but it gets a test.
- **Config:** the same `*_entity` keys. `elapsed_time_entity` stays optional; its "unused" notes in the editor and
  types become "local integration only".
- **New card defaults (`getStubConfig`):** fixed example names in the local integration's format.
- **README:** an example config for each integration, and what each one shows.
- **Version:** 0.2.0.

## Tests

- Time calculations for both formats and all three units: running, paused, reloaded while paused, duration
  changed while paused, leftover values, and the last seconds of a timer. Use values from the test log.
- Program lookup and operation state in both formats, including `unavailable`.
- The existing tests still pass, except those for the removed clock helpers and the missing-entity one above.
- Live, on the real oven, with the two cards below side by side: no timer, timer, pause and resume, page reload while
  paused, finish, and switching off mid-timer followed by a run without one.

## Rollout

1. Build on the `either-integration` branch and load that build from its own path in HA, not over the HACS copy.
2. Put two cards on a temporary dashboard: one with only local entities, one with only cloud ones. This has to happen
   before the cloud integration is removed (HASS-53).
3. Merge to `main` once both pass, update through HACS, then remove the temporary dashboard and test build.

The card is on no dashboard today; where it goes is decided after the test.

## Left to the builder

Function names and file layout, as long as the time calculation is a pure function (states and "now" in, display
out), so it can be tested without rendering the card.

## Known limits

The countdown compares HA's timestamps with the browser's clock, as it does today, so a device whose clock is wrong
shows a time that is off by the same amount. More than 90 s off can hide local times.

If the oven loses its connection while running, the local integration keeps its last state for up to 5 minutes. The
time disappears after 90 s, and "offline" shows once the integration gives up.

The cloud integration can correct its finish time by 2–3 s near the end of a timer (seen once in the log), which
shows as a small skip.
