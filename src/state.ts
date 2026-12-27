import { PROGRAM_ICON_MAP, PROGRAM_LABEL_MAP, SELF_CLEANING_PROGRAM } from './const';
import type { HomeAssistant, OperationState, SiemensOvenCardConfig } from './types';

const ACTIVE_STATES: OperationState[] = ['run', 'pause'];

/** Makes "Cooking.Oven.Program.X" (cloud) and "cooking_oven_program_x" (local) the same key. */
function normaliseProgram(program: string): string {
  return program.toLowerCase().replace(/[._]/g, '');
}

function byNormalisedProgram(map: Record<string, string>): Map<string, string> {
  return new Map(Object.entries(map).map(([program, value]) => [normaliseProgram(program), value]));
}

const PROGRAM_ICONS = byNormalisedProgram(PROGRAM_ICON_MAP);
const PROGRAM_LABELS = byNormalisedProgram(PROGRAM_LABEL_MAP);

/**
 * Returns the current operation state of the oven.
 * The cloud integration reports full BSH enum strings, e.g.:
 * "BSH.Common.EnumType.OperationState.Run" → we extract "Run" and lowercase it → "run"
 * The local integration reports "run" directly.
 * Returns 'offline' if the entity is missing, unavailable or unknown.
 */
export function getOperationState(
  hass: HomeAssistant,
  config: SiemensOvenCardConfig
): OperationState {
  const raw = hass.states[config.operation_state_entity]?.state ?? '';
  const parts = raw.split('.');
  const segment = parts[parts.length - 1]?.toLowerCase() ?? '';
  if (!segment || segment === 'unavailable' || segment === 'unknown') return 'offline';
  return segment as OperationState;
}

/** Returns true when the oven's panel is lit (the blue lines are on). */
export function isPanelActive(opState: OperationState): boolean {
  return opState !== 'inactive' && opState !== 'offline';
}

/**
 * Returns the full asset URL for the program icon, or null if not found.
 * Uses resourcesPath to support both HACS and manual installs.
 */
export function getProgramIconPath(programState: string, resourcesPath: string): string | null {
  const filename = PROGRAM_ICONS.get(normaliseProgram(programState));
  return filename ? `${resourcesPath}/images/${filename}` : null;
}

/** Returns the program's name as the oven shows it, or '' if not known. */
export function getProgramLabel(programState: string): string {
  return PROGRAM_LABELS.get(normaliseProgram(programState)) ?? '';
}

/**
 * Returns the program progress as a 0–99 integer, or null if unavailable/100.
 *
 * NOTE: The Home Connect integration reports 100 when no timer is set — this is
 * not meaningful progress. We treat it as null to hide the progress bar.
 */
export function getProgressPercent(
  hass: HomeAssistant,
  config: SiemensOvenCardConfig
): number | null {
  const state = hass.states[config.program_progress_entity]?.state;
  if (!state || state === 'unavailable' || state === 'unknown') return null;
  const value = parseInt(state, 10);
  if (isNaN(value) || value >= 100) return null;
  return value;
}

/**
 * Returns true when the conditional details row should be visible.
 * Shown only during active states (run, pause).
 */
export function showDetailsRow(opState: OperationState): boolean {
  return ACTIVE_STATES.includes(opState);
}

/**
 * Returns the number of preheat bar segments (0–10) to light up, or null if
 * either temperature entity is unavailable/missing.
 *
 * Formula: Math.min(10, Math.round((actual / setpoint) * 10))
 * Returns 10 once actual ≥ setpoint (bar stays full after reaching temperature).
 */
export function getPreheatBars(
  hass: HomeAssistant,
  config: SiemensOvenCardConfig
): number | null {
  const actualState = hass.states[config.cavity_temp_entity]?.state;
  const setpointState = hass.states[config.setpoint_temp_entity]?.state;

  if (
    !actualState || actualState === 'unavailable' || actualState === 'unknown' ||
    !setpointState || setpointState === 'unavailable' || setpointState === 'unknown'
  ) {
    return null;
  }

  const actual = parseInt(actualState, 10);
  const setpoint = parseInt(setpointState, 10);

  if (isNaN(actual) || isNaN(setpoint) || setpoint === 0) return null;

  return Math.min(10, Math.round((actual / setpoint) * 10));
}

/** Returns the oven's current temperature as a whole number, or null if it isn't known. */
export function getCavityTemp(hass: HomeAssistant, config: SiemensOvenCardConfig): number | null {
  const value = parseFloat(hass.states[config.cavity_temp_entity]?.state ?? '');
  return isNaN(value) ? null : Math.round(value);
}

/** Returns true while the self-cleaning program is running or paused, and once it has finished. */
export function isSelfCleaning(
  hass: HomeAssistant,
  config: SiemensOvenCardConfig,
  opState: OperationState
): boolean {
  const program = hass.states[config.active_program_entity]?.state ?? '';
  return (
    (ACTIVE_STATES.includes(opState) || opState === 'finished') &&
    normaliseProgram(program) === normaliseProgram(SELF_CLEANING_PROGRAM)
  );
}

/**
 * Returns the self-cleaning program's name as the oven shows it, e.g. "Self-cleaning level 3".
 * The level is "level03" (local) or "Cooking.Oven.EnumType.PyrolysisLevel.Level03" (cloud);
 * it is left out if not known.
 */
export function getSelfCleaningLabel(hass: HomeAssistant, config: SiemensOvenCardConfig): string {
  const state = config.cleaning_level_entity
    ? hass.states[config.cleaning_level_entity]?.state ?? ''
    : '';
  const level = /level0*([1-9]\d*)$/i.exec(state)?.[1];
  return level ? `Self-cleaning level ${level}` : 'Self-cleaning';
}

/** Returns how much of the self-cleaning progress line to fill, 0–100. The program always has a duration. */
export function getSelfCleaningProgress(hass: HomeAssistant, config: SiemensOvenCardConfig): number {
  const value = parseFloat(hass.states[config.program_progress_entity]?.state ?? '');
  return isNaN(value) ? 0 : Math.min(100, Math.max(0, value));
}

/** Returns true when the oven has locked its door. It stays locked after cleaning until it cools down. */
export function isDoorLocked(hass: HomeAssistant, config: SiemensOvenCardConfig): boolean {
  if (!config.door_state_entity) return false;
  const state = hass.states[config.door_state_entity]?.state ?? '';
  return state.split('.').pop()!.toLowerCase() === 'locked';
}

// The oven's red bar is full from about 295 °C and gone at 60 °C, going by photos of it cooling down.
// In standby the oven stops reporting at about 60 °C, so its last value must not show a bar.
const RESIDUAL_HEAT_EMPTY = 60;
const RESIDUAL_HEAT_FULL = 295;

/** Returns how much of the residual heat bar to fill, 0–100, or null when the oven doesn't show it. */
export function getResidualHeat(
  hass: HomeAssistant,
  config: SiemensOvenCardConfig,
  opState: OperationState
): number | null {
  if (opState !== 'finished' && opState !== 'inactive') return null;
  const temp = parseFloat(hass.states[config.cavity_temp_entity]?.state ?? '');
  if (isNaN(temp) || temp <= RESIDUAL_HEAT_EMPTY) return null;
  return Math.min(100, ((temp - RESIDUAL_HEAT_EMPTY) / (RESIDUAL_HEAT_FULL - RESIDUAL_HEAT_EMPTY)) * 100);
}
