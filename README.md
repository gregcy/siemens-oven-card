# Siemens Oven Card

A Home Assistant Lovelace card for Siemens ovens connected through either of these integrations. One is enough:

- **Local:** [Home Connect Direct](https://github.com/Asmir1975/homeconnect_direct) (`homeconnect_ws`)
- **Cloud:** [Home Connect Alt](https://github.com/ekutner/home-connect-hass) (`home_connect_alt`)

Displays the oven's current heating program, timer, and cooking progress in a panel that matches the oven's physical display aesthetic.

## Supported models

- Siemens HB676G5S6 (designed and tested)
- Expected to work on any Siemens/Bosch oven using the Home Connect integration

## Installation (HACS)

1. Open HACS → Frontend → Explore & Download Repositories
2. Search for **Siemens Oven Card** → Download
3. Add the card to your dashboard and configure your entity IDs

## Manual installation (for testing)

1. Copy `dist/siemens-oven-card.js` → `config/www/siemens-oven-card.js`
2. Copy `dist/images/` → `config/www/siemens-oven-card/images/`
3. Copy `dist/fonts/` → `config/www/siemens-oven-card/fonts/`
4. Add `/local/siemens-oven-card.js` as a Lovelace resource (Settings → Dashboards → Resources)
5. Use `resources_path: /local/siemens-oven-card` in your card config

## Configuration

Use the entities of one integration only; don't mix them. The card tells which one it is from the values.

With the local integration (Home Connect Direct):

```yaml
type: custom:siemens-oven-card
operation_state_entity: sensor.kitchen_siemens_oven_operation_state
active_program_entity: sensor.kitchen_siemens_oven_active_program
remaining_time_entity: sensor.kitchen_siemens_oven_remaining_program_time
elapsed_time_entity: sensor.kitchen_siemens_oven_elapsed_program_time    # optional
cavity_temp_entity: sensor.kitchen_siemens_oven_current_temperature
setpoint_temp_entity: number.kitchen_siemens_oven_setpoint_temperature
program_progress_entity: sensor.kitchen_siemens_oven_program_progress
door_entity: binary_sensor.kitchen_siemens_oven_door
connected_entity: binary_sensor.kitchen_siemens_oven_connection          # optional
childlock_entity: switch.kitchen_siemens_oven_child_lock                 # optional
door_state_entity: sensor.kitchen_siemens_oven_door_state                # optional, shows the door lock
cleaning_level_entity: select.kitchen_siemens_oven_pyrolysis_level       # optional
remote_control_entity: binary_sensor.siemens_oven_remote_start_allowed   # optional, see below
name: Oven            # optional
resources_path: /hacsfiles/siemens-oven-card  # default — omit for HACS installs
```

With the cloud integration (Home Connect Alt):

```yaml
type: custom:siemens-oven-card
# Rename the prefix to match your oven's device serial
operation_state_entity: sensor.siemens_hb676g5s6_68a40e6a233e_bsh_common_status_operationstate
active_program_entity: sensor.siemens_hb676g5s6_68a40e6a233e_active_program
remaining_time_entity: sensor.siemens_hb676g5s6_68a40e6a233e_bsh_common_option_remainingprogramtime
cavity_temp_entity: sensor.siemens_hb676g5s6_68a40e6a233e_cooking_oven_status_currentcavitytemperature
setpoint_temp_entity: sensor.siemens_hb676g5s6_68a40e6a233e_cooking_oven_option_setpointtemperature
program_progress_entity: sensor.siemens_hb676g5s6_68a40e6a233e_bsh_common_option_programprogress
door_entity: binary_sensor.siemens_hb676g5s6_68a40e6a233e_bsh_common_status_doorstate
connected_entity: binary_sensor.siemens_hb676g5s6_68a40e6a233e_connected                                              # optional
childlock_entity: binary_sensor.siemens_hb676g5s6_68a40e6a233e_bsh_common_setting_childlock                           # optional
remote_control_entity: binary_sensor.siemens_hb676g5s6_68a40e6a233e_bsh_common_status_remotecontrolstartallowed       # optional
cleaning_level_entity: sensor.siemens_hb676g5s6_68a40e6a233e_cooking_oven_option_pyrolysislevel                      # optional, appears when cleaning starts
name: Oven            # optional
```

The local integration's remote start entity ("Remote start allowed") is disabled by default. Enable it on the
oven's device page to use it.

Rename each entity ID to match your oven. Find them in **Developer Tools → States**.

## What is shown

| | Local | Cloud |
|---|---|---|
| Running, timer set | time left | time left |
| Running, no timer | time running | nothing |
| Paused, timer set | time left, amber, frozen | time left, amber, frozen |
| Paused, no timer | time running, amber, frozen | "paused", amber |
| Finished | "finished", or "cooling down" while the door is locked | "finished" |
| The integration can't reach the oven | "offline" | "offline" |

The cloud integration reports the running time in whole minutes only, so the card doesn't show it.

During self-cleaning the card looks like the oven's display: the name and level, and a yellow progress line.

After any program, and while the oven is off, a red bar shows the remaining heat until the oven has cooled to 60 °C.

## Notes

- The padlock means the oven has locked its door, as it does for self-cleaning until it has cooled down. Only the
  local integration reports this. The key is the child lock.
- When remote start is allowed, its icon replaces the Wi-Fi icon.
- On cards narrower than 480 px, such as on a phone, the oven image is hidden to make room for the rest.
- The progress percentage is shown only when a timer is set.
- The 7-segment font (© Jan Bobrowski, OFL) is bundled in the release.
