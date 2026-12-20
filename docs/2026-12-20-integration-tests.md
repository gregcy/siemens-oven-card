# Oven tests: local vs cloud integration (2026-12-20)

On 2026-12-20, three tests ran on the HB676G5S6 with both integrations installed side by side, to see whether
the local integration fixes the card's timer problems and what the card must change to support it.

- **Cloud:** `home_connect_alt` (ekutner/home-connect-hass 1.5.1), entities `*.siemens_hb676g5s6_68a40e6a233e_*`.
- **Local:** Home Connect Direct (`homeconnect_ws`, Asmir1975/homeconnect_direct 1.13.4), entities
  `*.kitchen_siemens_oven_*`. The oven is reached on port 80 of its LAN IP; the cloud is used only once, at setup.

A script polled HA's `/api/states` every 2 s and logged each change of state or `last_updated`, with HA's own
timestamps (UTC). The raw log is `data/2026-12-20-oven-test-log.txt`, and the script is
`data/2026-12-20-oven-test-poll.py`, run on the HA host with `ssh root@homeassistant 'python3 -u -' < poll.py`.

## Requirement for the card

The card is going to drop the cloud integration. It has to work fully with **either** integration on its own:
local only, or cloud only. **It must never assume both are available.** One card config points at one
integration's entities, and every value the card shows has to come from that one source.

## What was tested

1. Hot air 180 °C, no timer: door open at 5 min, pause and resume at 10 min, switched off on the panel at 15 min.
2. Hot air 160 °C, 10 min timer: duration changed on the panel while running, door open for 39 s at 5 min, ran
   to the end, the finished prompt was left for about 2 min, then switched off on the panel.
3. Hot air 150 °C, 5 min, started from HA via `homeconnect_ws.start_program_with_options` from standby. It ran to
   the end and was switched off from HA with `switch.kitchen_siemens_oven_power`.

## Findings

### The oven itself (same in both integrations)

- **Paused time doesn't count.** Elapsed time stops while the door is open or the oven is paused, and the
  remaining time stops too. In test 1, elapsed was exactly 5:00 when the door closed, 5:16 after the start.
  Real time since `last_changed` on the operation state is therefore wrong after any pause.
- **Door open means pause.** Opening the door sets the operation state to `pause`, and closing it sets it back
  to `run`.
- **No timer means 100 % progress.** Without a timer, progress is 100 from the start. With a timer it goes 1→100
  in 1 % steps (every 6 s for 10 min, every 3 s for 5 min).
- **Opening the door after finishing** stops the beeping but leaves the state at `finished` until the oven is
  switched off.
- **Duration changes** made on the panel while running show up in both integrations within a second.
- **Temperature** updates about every 6 s, identical in both.

### Timing

Both integrations deliver state changes (run, pause, finished, inactive, door, program, setpoint) within
about 1 s of each other. The cloud is not noticeably slower for events. The differences are in what the values
contain.

| | Cloud (`home_connect_alt`) | Local (`homeconnect_ws`) |
|---|---|---|
| Operation state | `BSH.Common.EnumType.OperationState.Run` | `run` |
| Active program | `Cooking.Oven.Program.HeatingMode.HotAir` | `cooking_oven_program_heatingmode_hotair` |
| Elapsed time | text `h:mm`, whole minutes only; once a minute | number with unit (default min, e.g. `9.6`), exact to the second |
| When elapsed updates | only when the whole minute changes | every minute, on every progress step, and on every state change (resume included) |
| Remaining time | timestamp of the expected finish (`2026-12-20T10:36:13+00:00`), moved on resume | number with unit (default h, e.g. `0.0889`), exact to the second |
| Progress | `0`–`100` | `0.0`–`100.0` |
| Setpoint | `sensor.…_setpointtemperature` | `number.kitchen_siemens_oven_setpoint_temperature` |
| Door | `binary_sensor.…_doorstate`, on = open | `binary_sensor.kitchen_siemens_oven_door`, on = open |
| Program finished | none (operation state only) | `binary_sensor.kitchen_siemens_oven_program_finished` |
| After finished or off | elapsed, remaining, progress, setpoint go `unavailable` straight away | elapsed goes to 0 at finished; remaining, progress and setpoint **keep their last values** |
| No timer set | remaining `unavailable` | remaining `unavailable` (then `unknown`) |

### Stale values in the local integration

The integration's code (`sensor.py`, `_RESET_OPERATION_STATES = finished, inactive, error, aborting`) is meant
to show 0 for elapsed, remaining and progress once the oven reaches one of those states. In practice:

- After test 1 (switched off from `run`), elapsed stayed at 13.78 min, progress at 100 and setpoint at 180.
- After tests 2 and 3, remaining stayed at 3 s and progress at 100 after `finished` and after `inactive`.

So the reset is not written to HA's state unless the entity itself gets an update at the same moment;
`homeassistant.update_entity` doesn't help, because the entities are push-only. This could be reported
upstream. Meanwhile the card has to show times and progress only while the operation state is `run` or `pause`.

### Remote control (local)

- `homeconnect_ws.start_program_with_options` with `program: Cooking.Oven.Program.HeatingMode.HotAir` and
  `options: {Cooking.Oven.Option.SetpointTemperature: 150, BSH.Common.Option.Duration: 300}` started the oven from
  standby in one call. Remote start must be allowed on the oven.
- `switch.turn_off` on `switch.kitchen_siemens_oven_power` switched it to standby within a second.

## What this means for the card

The current card derives elapsed time from the operation state's `last_changed` and the cloud's minute-only
`h:mm` text, and patches over pauses with its own clock. That is where the April jumps came from.

For a card that works with either integration alone:

1. **Normalise the operation state** to lower case from the last dot-separated segment. `getOperationState`
   already does this, and it works for both `run` and `BSH.Common.EnumType.OperationState.Run`.
2. **Normalise the program key** the same way (the last segment, lower case, `.` and `_` removed), so one icon
   map serves both `Cooking.Oven.Program.HeatingMode.HotAir` and `cooking_oven_program_heatingmode_hotair`.
3. **Show times and progress only while the state is `run` or `pause`.** This is what makes the local
   integration's stale values harmless.
4. **Elapsed time:**
   - Numeric state with `unit_of_measurement` (local): convert it to seconds using the unit (s, min or h,
     since the user can change the display unit). Add the seconds since that entity's `last_updated` only while
     the state is `run`; freeze while `pause`. Every resume sends a fresh value, so there's nothing to patch.
   - `h:mm` text (cloud): keep the current approach; it is all that integration offers.
5. **Remaining time:**
   - Timestamp (cloud): seconds until that time, frozen while paused.
   - Numeric with a unit (local): convert to seconds, count down from `last_updated` while `run`.
6. **Progress:** accept both `40` and `40.0`. Treat 100 as "no timer" only while the state is `run` or `pause`
   and there's no remaining time; hide it otherwise.
7. **Setpoint:** accept a `sensor` or a `number` entity (both have a numeric state).
8. **Detect the source from the values, not from the entity IDs**, so renamed entities still work. Each entity
   is read on its own, and nothing assumes the other integration exists.
9. **Config and editor:** keep one set of `*_entity` keys. Update the editor's auto-fill and the README with
   example configs for both integrations.

Tests in `test/` should cover both value formats, pause/resume, a stale value after `finished`/`inactive`, and
unit conversion (s, min, h).
