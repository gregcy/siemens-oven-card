import { describe, it, expect } from 'vitest';
import {
  getOperationState,
  getProgramIconPath,
  getProgramLabel,
  isPanelActive,
  getProgressPercent,
  showDetailsRow,
  getPreheatBars,
  getCavityTemp,
  isSelfCleaning,
  getSelfCleaningLabel,
  getSelfCleaningProgress,
  isDoorLocked,
  getResidualHeat,
} from '../src/state';
import type { HomeAssistant, SiemensOvenCardConfig } from '../src/types';

const BASE_CONFIG: SiemensOvenCardConfig = {
  operation_state_entity: 'sensor.oven_operationstate',
  active_program_entity: 'sensor.oven_active_program',
  remaining_time_entity: 'sensor.oven_remainingprogramtime',
  elapsed_time_entity: 'sensor.oven_elapsedprogramtime',
  cavity_temp_entity: 'sensor.oven_currentcavitytemperature',
  setpoint_temp_entity: 'sensor.oven_setpointtemperature',
  program_progress_entity: 'sensor.oven_programprogress',
  door_entity: 'binary_sensor.oven_doorstate',
};

function makeHass(states: Record<string, string>): HomeAssistant {
  return {
    language: 'en',
    states: Object.fromEntries(
      Object.entries(states).map(([id, state]) => [
        id,
        {
          state,
          attributes: {},
          last_changed: '2026-04-11T12:00:00Z',
          last_updated: '2026-04-11T12:00:00Z',
        },
      ])
    ),
  };
}

describe('getOperationState', () => {
  it('extracts and lowercases the last segment of BSH enum', () => {
    const hass = makeHass({ 'sensor.oven_operationstate': 'BSH.Common.EnumType.OperationState.Inactive' });
    expect(getOperationState(hass, BASE_CONFIG)).toBe('inactive');
  });

  it('returns run for BSH Run state', () => {
    const hass = makeHass({ 'sensor.oven_operationstate': 'BSH.Common.EnumType.OperationState.Run' });
    expect(getOperationState(hass, BASE_CONFIG)).toBe('run');
  });

  it('returns pause for BSH Pause state', () => {
    const hass = makeHass({ 'sensor.oven_operationstate': 'BSH.Common.EnumType.OperationState.Pause' });
    expect(getOperationState(hass, BASE_CONFIG)).toBe('pause');
  });

  it.each(['run', 'pause', 'finished', 'inactive'])('accepts local state %s', (s) => {
    expect(getOperationState(makeHass({ 'sensor.oven_operationstate': s }), BASE_CONFIG)).toBe(s);
  });

  it.each(['unavailable', 'unknown', ''])('treats "%s" as offline', (s) => {
    expect(getOperationState(makeHass({ 'sensor.oven_operationstate': s }), BASE_CONFIG)).toBe('offline');
  });

  it('treats a missing entity as offline', () => {
    expect(getOperationState(makeHass({}), BASE_CONFIG)).toBe('offline');
  });
});

describe('isPanelActive', () => {
  it('is false only when off or offline', () => {
    expect(isPanelActive('inactive')).toBe(false);
    expect(isPanelActive('offline')).toBe(false);
    expect(isPanelActive('run')).toBe(true);
    expect(isPanelActive('finished')).toBe(true);
  });
});

describe('program lookup in both formats', () => {
  const P = '/hacsfiles/siemens-oven-card';

  it.each([
    'Cooking.Oven.Program.HeatingMode.GrillLargeArea',
    'cooking_oven_program_heatingmode_grilllargearea',
  ])('finds the icon and label for %s', (p) => {
    expect(getProgramIconPath(p, P)).toBe(`${P}/images/grill-large.svg`);
    expect(getProgramLabel(p)).toBe('Grill, large area');
  });

  it('has no icon or label for a program it does not know', () => {
    expect(getProgramIconPath('Sunday roast', P)).toBeNull();
    expect(getProgramLabel('Sunday roast')).toBe('');
  });
});

describe('local number formats', () => {
  it('reads decimals and a number setpoint', () => {
    const hass = makeHass({
      'sensor.oven_programprogress': '40.0',
      'sensor.oven_currentcavitytemperature': '90.0',
      'number.oven_setpoint': '180',
    });
    expect(getProgressPercent(hass, BASE_CONFIG)).toBe(40);
    expect(getPreheatBars(hass, { ...BASE_CONFIG, setpoint_temp_entity: 'number.oven_setpoint' })).toBe(5);
  });
});

describe('getProgramIconPath', () => {
  const HACS_PATH = '/hacsfiles/siemens-oven-card';
  const MANUAL_PATH = '/local/siemens-oven-card';

  it('returns the correct HACS path for a known program', () => {
    expect(getProgramIconPath('Cooking.Oven.Program.HeatingMode.HotAir', HACS_PATH))
      .toBe('/hacsfiles/siemens-oven-card/images/hot-air.svg');
  });

  it('returns the correct manual install path for a known program', () => {
    expect(getProgramIconPath('Cooking.Oven.Program.HeatingMode.HotAir', MANUAL_PATH))
      .toBe('/local/siemens-oven-card/images/hot-air.svg');
  });

  it('returns null for unknown program state', () => {
    expect(getProgramIconPath('unknown', HACS_PATH)).toBeNull();
    expect(getProgramIconPath('unavailable', HACS_PATH)).toBeNull();
    expect(getProgramIconPath('', HACS_PATH)).toBeNull();
  });

  it('returns correct path for pizza', () => {
    expect(getProgramIconPath('Cooking.Oven.Program.HeatingMode.PizzaSetting', HACS_PATH))
      .toBe('/hacsfiles/siemens-oven-card/images/pizza.svg');
  });

  it('returns correct path for grill large area', () => {
    expect(getProgramIconPath('Cooking.Oven.Program.HeatingMode.GrillLargeArea', HACS_PATH))
      .toBe('/hacsfiles/siemens-oven-card/images/grill-large.svg');
  });
});

describe('getProgressPercent', () => {
  it('returns numeric value when sensor reports 0–99', () => {
    const hass = makeHass({ 'sensor.oven_programprogress': '14' });
    expect(getProgressPercent(hass, BASE_CONFIG)).toBe(14);
  });

  it('returns null when sensor reports 100 (no timer set — meaningless)', () => {
    const hass = makeHass({ 'sensor.oven_programprogress': '100' });
    expect(getProgressPercent(hass, BASE_CONFIG)).toBeNull();
  });

  it('returns null when sensor is unavailable', () => {
    const hass = makeHass({ 'sensor.oven_programprogress': 'unavailable' });
    expect(getProgressPercent(hass, BASE_CONFIG)).toBeNull();
  });

  it('returns null when sensor is unknown', () => {
    const hass = makeHass({ 'sensor.oven_programprogress': 'unknown' });
    expect(getProgressPercent(hass, BASE_CONFIG)).toBeNull();
  });

  it('returns null when entity is missing', () => {
    const hass = makeHass({});
    expect(getProgressPercent(hass, BASE_CONFIG)).toBeNull();
  });

  it('returns 0 when sensor reports 0', () => {
    const hass = makeHass({ 'sensor.oven_programprogress': '0' });
    expect(getProgressPercent(hass, BASE_CONFIG)).toBe(0);
  });
});

describe('showDetailsRow', () => {
  it('shows details for run and pause', () => {
    expect(showDetailsRow('run')).toBe(true);
    expect(showDetailsRow('pause')).toBe(true);
  });

  it('hides details for inactive, finished, error, aborting, actionrequired', () => {
    expect(showDetailsRow('inactive')).toBe(false);
    expect(showDetailsRow('finished')).toBe(false);
    expect(showDetailsRow('error')).toBe(false);
    expect(showDetailsRow('aborting')).toBe(false);
    expect(showDetailsRow('actionrequired')).toBe(false);
  });
});

describe('getPreheatBars', () => {
  it('returns null when cavity temp is unavailable', () => {
    const hass = makeHass({
      'sensor.oven_currentcavitytemperature': 'unavailable',
      'sensor.oven_setpointtemperature': '170',
    });
    expect(getPreheatBars(hass, BASE_CONFIG)).toBeNull();
  });

  it('returns null when setpoint temp is unavailable', () => {
    const hass = makeHass({
      'sensor.oven_currentcavitytemperature': '100',
      'sensor.oven_setpointtemperature': 'unavailable',
    });
    expect(getPreheatBars(hass, BASE_CONFIG)).toBeNull();
  });

  it('returns null when cavity temp is unknown', () => {
    const hass = makeHass({
      'sensor.oven_currentcavitytemperature': 'unknown',
      'sensor.oven_setpointtemperature': '170',
    });
    expect(getPreheatBars(hass, BASE_CONFIG)).toBeNull();
  });

  it('returns null when setpoint is 0 (avoids divide-by-zero)', () => {
    const hass = makeHass({
      'sensor.oven_currentcavitytemperature': '50',
      'sensor.oven_setpointtemperature': '0',
    });
    expect(getPreheatBars(hass, BASE_CONFIG)).toBeNull();
  });

  it('returns null when either entity is missing', () => {
    const hass = makeHass({});
    expect(getPreheatBars(hass, BASE_CONFIG)).toBeNull();
  });

  it('returns 3 when actual is ~30% of setpoint', () => {
    // 51 / 170 = 0.3 → round(3.0) = 3
    const hass = makeHass({
      'sensor.oven_currentcavitytemperature': '51',
      'sensor.oven_setpointtemperature': '170',
    });
    expect(getPreheatBars(hass, BASE_CONFIG)).toBe(3);
  });

  it('returns 10 when actual equals setpoint', () => {
    const hass = makeHass({
      'sensor.oven_currentcavitytemperature': '170',
      'sensor.oven_setpointtemperature': '170',
    });
    expect(getPreheatBars(hass, BASE_CONFIG)).toBe(10);
  });

  it('returns 10 when actual exceeds setpoint', () => {
    const hass = makeHass({
      'sensor.oven_currentcavitytemperature': '175',
      'sensor.oven_setpointtemperature': '170',
    });
    expect(getPreheatBars(hass, BASE_CONFIG)).toBe(10);
  });

  it('returns 1 when actual is very low relative to setpoint', () => {
    // 20 / 170 = 0.118 → round(1.18) = 1
    const hass = makeHass({
      'sensor.oven_currentcavitytemperature': '20',
      'sensor.oven_setpointtemperature': '170',
    });
    expect(getPreheatBars(hass, BASE_CONFIG)).toBe(1);
  });

  it('returns 0 when actual is 0', () => {
    const hass = makeHass({
      'sensor.oven_currentcavitytemperature': '0',
      'sensor.oven_setpointtemperature': '170',
    });
    expect(getPreheatBars(hass, BASE_CONFIG)).toBe(0);
  });
});

describe('getCavityTemp', () => {
  const cavity = (state: string) => getCavityTemp(makeHass({ 'sensor.oven_currentcavitytemperature': state }), BASE_CONFIG);

  it.each([['142.0', 142], ['142', 142], ['98.6', 99], ['0', 0]])('shows %s as a whole number', (state, expected) => {
    expect(cavity(state)).toBe(expected);
  });

  it.each(['unavailable', 'unknown', ''])('is null for "%s"', (state) => {
    expect(cavity(state)).toBeNull();
  });

  it('is null when the entity is missing', () => {
    expect(getCavityTemp(makeHass({}), BASE_CONFIG)).toBeNull();
  });
});

// Values from the cleaning run of 2026-12-27
describe('self-cleaning', () => {
  const LOCAL = 'cooking_oven_program_cleaning_pyrolysis';
  const CLOUD = 'Cooking.Oven.Program.Cleaning.Pyrolysis';
  const config = { ...BASE_CONFIG, cleaning_level_entity: 'select.oven_pyrolysis_level' };

  it.each([LOCAL, CLOUD])('recognises %s while running, paused or finished', (program) => {
    const hass = makeHass({ 'sensor.oven_active_program': program });
    expect(isSelfCleaning(hass, BASE_CONFIG, 'run')).toBe(true);
    expect(isSelfCleaning(hass, BASE_CONFIG, 'pause')).toBe(true);
    expect(isSelfCleaning(hass, BASE_CONFIG, 'finished')).toBe(true);
  });

  it.each(['inactive', 'ready', 'offline'] as const)('is false in state %s', (opState) => {
    expect(isSelfCleaning(makeHass({ 'sensor.oven_active_program': LOCAL }), BASE_CONFIG, opState)).toBe(false);
  });

  it('is false for a heating program or no program', () => {
    const heating = makeHass({ 'sensor.oven_active_program': 'cooking_oven_program_heatingmode_hotair' });
    expect(isSelfCleaning(heating, BASE_CONFIG, 'run')).toBe(false);
    expect(isSelfCleaning(makeHass({}), BASE_CONFIG, 'run')).toBe(false);
  });

  it.each([
    ['level03', 'Self-cleaning level 3'],
    ['level01', 'Self-cleaning level 1'],
    ['Cooking.Oven.EnumType.PyrolysisLevel.Level03', 'Self-cleaning level 3'],
    ['unknown', 'Self-cleaning'],
    ['unavailable', 'Self-cleaning'],
  ])('labels level %s as %s', (level, label) => {
    expect(getSelfCleaningLabel(makeHass({ 'select.oven_pyrolysis_level': level }), config)).toBe(label);
  });

  it('leaves the level out when it is not configured or missing', () => {
    expect(getSelfCleaningLabel(makeHass({}), BASE_CONFIG)).toBe('Self-cleaning');
    expect(getSelfCleaningLabel(makeHass({}), config)).toBe('Self-cleaning');
  });

  it.each([
    ['0.0', 0],
    ['41.0', 41],
    ['41', 41],
    ['100.0', 100],
    ['120', 100],
    ['unknown', 0],
    ['unavailable', 0],
  ])('fills the progress line for %s to %d%%', (state, percent) => {
    expect(getSelfCleaningProgress(makeHass({ 'sensor.oven_programprogress': state }), BASE_CONFIG)).toBe(percent);
  });
});

describe('isDoorLocked', () => {
  const config = { ...BASE_CONFIG, door_state_entity: 'sensor.oven_door_state' };

  it.each([
    ['locked', true],
    ['BSH.Common.EnumType.DoorState.Locked', true],
    ['closed', false],
    ['open', false],
    ['unavailable', false],
    ['unknown', false],
  ])('%s → %s', (state, locked) => {
    expect(isDoorLocked(makeHass({ 'sensor.oven_door_state': state }), config)).toBe(locked);
  });

  it('is false when not configured or missing', () => {
    expect(isDoorLocked(makeHass({ 'sensor.oven_door_state': 'locked' }), BASE_CONFIG)).toBe(false);
    expect(isDoorLocked(makeHass({}), config)).toBe(false);
  });
});

// Measured from photos of the oven's red bar while it cooled down, 2026-12-27
describe('getResidualHeat', () => {
  const heat = (temp: string, opState: Parameters<typeof getResidualHeat>[2] = 'inactive') =>
    getResidualHeat(makeHass({ 'sensor.oven_currentcavitytemperature': temp }), BASE_CONFIG, opState);

  it.each([
    ['475.0', 100],
    ['346.0', 100],
    ['233.0', 74],
    ['151.0', 39],
  ])('at %s °C matches the oven: %d%%', (temp, percent) => {
    expect(Math.abs(heat(temp)! - percent)).toBeLessThan(1);
  });

  it.each(['60.0', '60', '17.0', 'unknown', 'unavailable'])('shows nothing at %s', (temp) => {
    expect(heat(temp)).toBeNull();
  });

  it('shows once a program has finished, and when the oven is off', () => {
    expect(heat('200', 'finished')).not.toBeNull();
    expect(heat('200', 'inactive')).not.toBeNull();
  });

  it.each(['run', 'pause', 'ready', 'offline'] as const)('shows nothing in state %s', (opState) => {
    expect(heat('200', opState)).toBeNull();
  });
});
