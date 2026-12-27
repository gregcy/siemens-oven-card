# Self-cleaning (pyrolysis) with both integrations, 2026-12-27

One full self-cleaning run, level 3, on the HB676G5S6, compared with photos of the oven's display. Card versions
0.3.0 and 0.4.0 came out of it. States: [log](data/2026-12-27-oven-cleaning-log.txt) (line times are local, `lu`/`lc`
are UTC; nothing between 11:17:50 and 11:36:13, or 14:21 and 14:30). Full temperature curve, from Home Assistant:
[csv](data/2026-12-27-oven-cleaning-temperature.csv).

| Time | What happened |
|---|---|
| 10:50:09 | Started, 2 h |
| 10:51:56 | Door locked (local integration only) |
| 11:00 | 344 °C, then a dip to 293 °C before it went on rising. Both integrations show it; cause unknown |
| 11:25 | About 475 °C, and it stayed there |
| 12:50:11 | `finished`, door still locked |
| 13:00:03 | Door unlocked, at about 353 °C |
| 13:00:46 | Switched off, 346 °C |
| 14:53:55 | 60 °C, and the oven's red bar went out |

## What the integrations report

| | Local | Cloud |
|---|---|---|
| Program | `cooking_oven_program_cleaning_pyrolysis` | `Cooking.Oven.Program.Cleaning.Pyrolysis` |
| Level | `select.…_pyrolysis_level` = `level03` | `sensor.…_cooking_oven_option_pyrolysislevel` = `Cooking.Oven.EnumType.PyrolysisLevel.Level03`; created when cleaning starts |
| Door lock | `sensor.…_door_state` = `locked`; the binary door sensor says closed | not reported |
| Target temperature | `unknown` | `unavailable` |
| Cooling down | not reported: `finished` | not reported: `finished` |
| Remote start allowed | `binary_sensor.…_remote_start_allowed`, disabled by default | reported |

- Duration, time left, progress and temperature work in both, as for any program with a timer.
- The temperature keeps updating in standby while the oven cools down.
- An unlocked door doesn't mean a cool oven.

## What the oven shows

- **Running:** "Self-cleaning level 3", no program icon, no temperature. Padlock, time left and remote start icon at the
  top; a yellow line at the bottom with a thicker bar for the progress.
- **Finished, door locked:** the same name, "Appliance cooling down" with the padlock, a yellow line at the top and a
  red bar at the bottom.
- **Off and hot:** the clock, and the red bar. It also shows after normal cooking.

The time between unlocking and switching off was not photographed; the card's "finished" there is a guess.

## The red bar

| Temperature | Oven | Card's scale, 60 to 295 °C |
|---|---|---|
| 475 and 346 °C | full | full |
| 233 °C | 74.1 % | 73.6 % |
| 151 °C | 38.9 % | 38.7 % |
| 100 °C | same as the card | 17 % |
| 60 °C | gone | gone |

The first three rows are measured from photos; the last two were compared by eye, oven against card.
