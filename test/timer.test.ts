import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  formatTime,
  isHourFormat,
  getRemainingSeconds,
  parseElapsedToSeconds,
  getSecondsSince,
  getTimerInfo,
} from '../src/timer';
import type { HassEntity, SiemensOvenCardConfig, TimeSlot } from '../src/types';

describe('formatTime', () => {
  it('formats zero seconds as 00:00', () => {
    expect(formatTime(0)).toBe('00:00');
  });

  it('formats 90 seconds as 01:30', () => {
    expect(formatTime(90)).toBe('01:30');
  });

  it('pads single-digit minutes with leading zero', () => {
    expect(formatTime(65)).toBe('01:05');
  });

  it('formats 3599 seconds (59:59) still as mm:ss', () => {
    expect(formatTime(3599)).toBe('59:59');
  });

  it('formats 3600 seconds (1h) as hh:mm', () => {
    expect(formatTime(3600)).toBe('01:00');
  });

  it('formats 5400 seconds (1h30m) as hh:mm', () => {
    expect(formatTime(5400)).toBe('01:30');
  });

  it('formats 7384 seconds (2h03m) as hh:mm', () => {
    expect(formatTime(7384)).toBe('02:03');
  });
});

describe('isHourFormat', () => {
  it('returns false for 3599 seconds', () => {
    expect(isHourFormat(3599)).toBe(false);
  });

  it('returns true for 3600 seconds', () => {
    expect(isHourFormat(3600)).toBe(true);
  });

  it('returns true for values over one hour', () => {
    expect(isHourFormat(7200)).toBe(true);
  });
});

describe('getRemainingSeconds', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-11T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns seconds until a future timestamp', () => {
    const future = '2026-04-11T12:45:00Z';
    expect(getRemainingSeconds(future)).toBe(45 * 60);
  });

  it('returns null for a past timestamp', () => {
    const past = '2026-04-11T11:00:00Z';
    expect(getRemainingSeconds(past)).toBeNull();
  });

  it('returns null for unavailable', () => {
    expect(getRemainingSeconds('unavailable')).toBeNull();
  });

  it('returns null for unknown', () => {
    expect(getRemainingSeconds('unknown')).toBeNull();
  });
});

describe('parseElapsedToSeconds', () => {
  it('converts 0:03 to 180 seconds', () => {
    expect(parseElapsedToSeconds('0:03')).toBe(180);
  });

  it('converts 1:45 to 6300 seconds', () => {
    expect(parseElapsedToSeconds('1:45')).toBe(6300);
  });

  it('returns null for unavailable', () => {
    expect(parseElapsedToSeconds('unavailable')).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(parseElapsedToSeconds('')).toBeNull();
  });
});

describe('getSecondsSince', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-11T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns seconds since a past timestamp', () => {
    expect(getSecondsSince('2026-04-11T11:15:00Z')).toBe(45 * 60);
  });

  it('returns 0 for a future timestamp', () => {
    expect(getSecondsSince('2026-04-11T12:30:00Z')).toBe(0);
  });

  it('returns null for invalid timestamp', () => {
    expect(getSecondsSince('unavailable')).toBeNull();
  });
});

// Values and times are from the oven test of 2026-12-20 (UTC), see docs/data/.
const at = (time: string): number => Date.parse(`2026-12-20T${time}Z`);
const iso = (ms: number): string => new Date(ms).toISOString();

type OpState = [state: string, lastChanged: string];
type TimeState = [state: string, lastUpdated: string | number, unit?: string];

const RUN: OpState = ['run', '10:25:23'];
const PAUSED: OpState = ['pause', '10:30:14'];

/** Leaving out `elapsed` leaves its entity out of the config too. */
function info(op: OpState, times: { remaining?: TimeState; elapsed?: TimeState }, now: string | number): TimeSlot {
  const entity = ([state, updated, unit]: TimeState): HassEntity => {
    const time = iso(typeof updated === 'number' ? updated : at(updated));
    return { state, attributes: unit ? { unit_of_measurement: unit } : {}, last_changed: time, last_updated: time };
  };
  const states: Record<string, HassEntity> = { 'sensor.op': entity(op) };
  if (times.remaining) states['sensor.remaining'] = entity(times.remaining);
  if (times.elapsed) states['sensor.elapsed'] = entity(times.elapsed);
  const config: SiemensOvenCardConfig = {
    operation_state_entity: 'sensor.op',
    active_program_entity: 'sensor.program',
    remaining_time_entity: 'sensor.remaining',
    cavity_temp_entity: 'sensor.cavity',
    setpoint_temp_entity: 'sensor.setpoint',
    program_progress_entity: 'sensor.progress',
    door_entity: 'binary_sensor.door',
    ...(times.elapsed ? { elapsed_time_entity: 'sensor.elapsed' } : {}),
  };
  return getTimerInfo({ language: 'en', states }, config, typeof now === 'number' ? now : at(now));
}

const shows = (text: string, kind: TimeSlot['kind'], colorClass: TimeSlot['colorClass']) => ({ text, kind, colorClass });
const NOTHING = { text: '', kind: 'none' };
const NOW = at('10:30:00');
const ago = (seconds: number): number => NOW - seconds * 1000;

describe('getTimerInfo: timer set', () => {
  it('counts down from the local remaining time', () => {
    expect(info(RUN, {
      remaining: ['0.0958333333333333', '10:29:49', 'h'],
      elapsed: ['4.43333333333333', '10:29:49', 'min'],
    }, '10:29:54')).toMatchObject(shows('05:40', 'remaining', 'green'));
  });

  it('counts down to the cloud finish time', () => {
    expect(info(RUN, {
      remaining: ['2026-12-20T10:35:35+00:00', '10:29:50'],
      elapsed: ['0:04', '10:29:50'],
    }, '10:29:55')).toMatchObject(shows('05:40', 'remaining', 'green'));
  });

  it('freezes the local remaining time while paused', () => {
    expect(info(PAUSED, { remaining: ['0.0891666666666667', '10:30:13', 'h'] }, '10:30:50'))
      .toMatchObject(shows('05:20', 'remaining', 'amber'));
  });

  it('freezes the cloud remaining time while paused', () => {
    expect(info(PAUSED, {
      remaining: ['2026-12-20T10:35:34+00:00', '10:29:55'],
      elapsed: ['0:04', '10:29:55'],
    }, '10:30:50')).toMatchObject(shows('05:20', 'remaining', 'amber'));
  });

  it('picks up a duration changed during a pause', () => {
    expect(info(PAUSED, { remaining: ['2026-12-20T10:40:44+00:00', '10:30:44'] }, '10:30:50'))
      .toMatchObject(shows('10:00', 'remaining', 'amber'));
  });

  it('shows 00:00 for the first 10 s after a timer ends', () => {
    expect(info(RUN, { remaining: [iso(ago(10)), ago(60)], elapsed: ['10.1', NOW, 'min'] }, NOW))
      .toMatchObject(shows('00:00', 'remaining', 'green'));
  });

  it('goes back to the elapsed time once the timer ended longer ago', () => {
    expect(info(RUN, { remaining: [iso(ago(11)), ago(60)], elapsed: ['10.1', NOW, 'min'] }, NOW))
      .toMatchObject(shows('10:06', 'elapsed', 'green'));
  });

  it('switches to hours for a time that rounds up to one', () => {
    expect(info(RUN, { remaining: ['3599.6', NOW, 's'] }, NOW))
      .toMatchObject({ ...shows('01:00', 'remaining', 'green'), hourFormat: true });
  });
});

describe('getTimerInfo: no timer', () => {
  it('counts up from the local elapsed time', () => {
    expect(info(RUN, { remaining: ['unavailable', '10:19:00'], elapsed: ['9.6', '10:19:49', 'min'] }, '10:19:59'))
      .toMatchObject(shows('09:46', 'elapsed', 'green'));
  });

  it('freezes the local elapsed time while paused, however long', () => {
    expect(info(PAUSED, {
      remaining: ['unknown', '10:25:23'],
      elapsed: ['4.83333333333333', '10:30:13', 'min'],
    }, '10:35:00')).toMatchObject(shows('04:51', 'elapsed', 'amber'));
  });

  it('never shows the cloud elapsed time', () => {
    expect(info(RUN, { remaining: ['unavailable', '10:30:00'], elapsed: ['0:05', '10:30:00'] }, '10:30:50'))
      .toMatchObject(NOTHING);
  });

  it.each<[string, TimeState | undefined]>([
    ['the elapsed time is the cloud one', ['0:05', '10:30:00']],
    ['no elapsed entity is configured', undefined],
  ])('says paused when %s', (_, elapsed) => {
    expect(info(PAUSED, { remaining: ['unavailable', '10:30:00'], elapsed }, '10:30:50'))
      .toMatchObject(shows('paused', 'message', 'amber'));
  });

  it("doesn't go below the reported time when the browser's clock is behind", () => {
    expect(info(RUN, { remaining: ['unavailable', NOW], elapsed: ['9.6', NOW + 5000, 'min'] }, NOW))
      .toMatchObject(shows('09:36', 'elapsed', 'green'));
  });
});

describe('getTimerInfo: values left over from an earlier program', () => {
  it('ignores a remaining time older than 90 s', () => {
    expect(info(RUN, { remaining: ['0.333', ago(91), 'h'], elapsed: ['0.5', NOW, 'min'] }, NOW))
      .toMatchObject(shows('00:30', 'elapsed', 'green'));
  });

  it('ignores an elapsed time older than 90 s', () => {
    expect(info(RUN, { remaining: ['unavailable', NOW], elapsed: ['13.78', ago(91), 'min'] }, NOW))
      .toMatchObject(NOTHING);
  });

  it('still uses a time that is 90 s old', () => {
    expect(info(RUN, { elapsed: ['9.6', ago(90), 'min'] }, NOW)).toMatchObject(shows('11:06', 'elapsed', 'green'));
  });

  it('shows finished, not the leftover times', () => {
    expect(info(['finished', '10:29:58'], { remaining: ['0.0008', NOW, 'h'], elapsed: ['0.0', NOW, 'min'] }, NOW))
      .toMatchObject(shows('finished', 'message', 'green'));
  });

  it('shows nothing when the oven is off', () => {
    expect(info(['inactive', '10:29:58'], { remaining: ['0.3', NOW, 'h'], elapsed: ['13.78', NOW, 'min'] }, NOW))
      .toMatchObject(NOTHING);
  });
});

describe('getTimerInfo: other values', () => {
  it('says offline when the oven cannot be reached', () => {
    expect(info(['unavailable', '10:29:58'], {}, NOW)).toMatchObject(shows('offline', 'message', 'dim'));
  });

  it.each([['9.6', 'min'], ['576', 's'], ['0.16', 'h']])('reads %s %s', (state, unit) => {
    expect(info(RUN, { remaining: [state, NOW, unit] }, NOW)).toMatchObject(shows('09:36', 'remaining', 'green'));
    expect(info(RUN, { elapsed: [state, NOW, unit] }, NOW)).toMatchObject(shows('09:36', 'elapsed', 'green'));
  });

  it.each<[string, string | undefined]>([['', 'min'], ['abc', 'min'], ['', undefined], ['abc', undefined], ['9.6', undefined], ['9.6', 'days']])(
    'ignores "%s" with unit %s',
    (state, unit) => {
      expect(info(RUN, { remaining: [state, NOW, unit] }, NOW)).toMatchObject(NOTHING);
      expect(info(RUN, { elapsed: [state, NOW, unit] }, NOW)).toMatchObject(NOTHING);
    }
  );
});
