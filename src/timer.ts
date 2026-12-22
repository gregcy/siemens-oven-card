import { getOperationState } from './state';
import type { HassEntity, HomeAssistant, SiemensOvenCardConfig, TimeSlot } from './types';

const SECONDS_PER_UNIT = new Map([['s', 1], ['min', 60], ['h', 3600]]);

// The local integration refreshes its times at least once a minute, but keeps the last ones
// after a program ends. Anything older than this is left over from an earlier program.
const MAX_AGE_SECONDS = 90;

// How long a finished timer keeps showing 00:00 while the oven hasn't reported 'finished' yet.
const TIMER_END_GRACE_SECONDS = 10;

const NOTHING: TimeSlot = { text: '', kind: 'none', colorClass: 'dim', hourFormat: false };

/**
 * Formats a duration in total seconds as a numeric string.
 * Under one hour: "mm:ss"  e.g. formatTime(3599) → "59:59"
 * One hour or more: "hh:mm"  e.g. formatTime(5400) → "01:30"
 * The caller is responsible for rendering the styled 'h' / 'min' unit labels
 * (use isHourFormat to decide which mode applies).
 */
export function formatTime(totalSeconds: number): string {
  if (totalSeconds >= 3600) {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** Returns true when totalSeconds requires the hh:mm display mode (≥ 1 hour). */
export function isHourFormat(totalSeconds: number): boolean {
  return totalSeconds >= 3600;
}

/**
 * Returns the number of seconds until the given ISO 8601 timestamp.
 * Returns null if the timestamp is in the past, invalid, unavailable, or unknown.
 */
export function getRemainingSeconds(isoTimestamp: string): number | null {
  const finish = new Date(isoTimestamp).getTime();
  if (isNaN(finish)) return null;
  const remaining = Math.floor((finish - Date.now()) / 1000);
  return remaining > 0 ? remaining : null;
}

/**
 * Parses the elapsed time entity value (h:mm format from home-connect-hass)
 * into total seconds. Returns null for unavailable/unknown/invalid values.
 */
export function parseElapsedToSeconds(value: string): number | null {
  if (!value || value === 'unavailable' || value === 'unknown') return null;
  const parts = value.split(':');
  if (parts.length !== 2) return null;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return null;
  return h * 3600 + m * 60;
}

/**
 * Returns the number of seconds elapsed since the given ISO 8601 timestamp.
 * Returns null if the timestamp is invalid.
 */
export function getSecondsSince(isoTimestamp: string): number | null {
  const ts = new Date(isoTimestamp).getTime();
  if (isNaN(ts)) return null;
  return Math.max(0, Math.floor((Date.now() - ts) / 1000));
}

/**
 * Works out what to show where the oven's display has its time, from the current states only.
 *
 * Local integration: times are numbers with a unit, correct at the entity's last_updated.
 * Cloud integration: the remaining time is the finish time, as a timestamp. Its elapsed time is
 * "h:mm" text, which is too coarse to show, so it is ignored.
 */
export function getTimerInfo(hass: HomeAssistant, config: SiemensOvenCardConfig, nowMs: number): TimeSlot {
  const opState = getOperationState(hass, config);
  if (opState === 'finished') return message('finished', 'green');
  if (opState === 'offline') return message('offline', 'dim');
  if (opState !== 'run' && opState !== 'pause') return NOTHING;

  const paused = opState === 'pause';
  const pausedAt = Date.parse(hass.states[config.operation_state_entity].last_changed);
  // The moment a time is worked out for. In a pause it stands still, except that a time updated
  // during the pause (the duration was changed) counts from that update.
  const referenceFor = (entity: HassEntity): number =>
    paused ? Math.max(pausedAt, Date.parse(entity.last_updated)) : nowMs;
  const time = (kind: 'remaining' | 'elapsed', seconds: number): TimeSlot => ({
    text: formatTime(seconds),
    kind,
    colorClass: paused ? 'amber' : 'green',
    hourFormat: isHourFormat(seconds),
  });

  const remainingEntity = hass.states[config.remaining_time_entity];
  if (remainingEntity) {
    const seconds = getRemaining(remainingEntity, referenceFor(remainingEntity));
    if (seconds !== null && seconds >= -TIMER_END_GRACE_SECONDS) return time('remaining', Math.max(0, seconds));
  }

  const elapsedEntity = config.elapsed_time_entity ? hass.states[config.elapsed_time_entity] : undefined;
  if (elapsedEntity) {
    const reported = readNumericTime(elapsedEntity, referenceFor(elapsedEntity));
    if (reported) return time('elapsed', Math.round(reported.seconds + reported.age));
  }

  return paused ? message('paused', 'amber') : NOTHING;
}

function message(text: string, colorClass: TimeSlot['colorClass']): TimeSlot {
  return { text, kind: 'message', colorClass, hourFormat: false };
}

/** Whole seconds left at the reference moment, negative once the timer has ended. */
function getRemaining(entity: HassEntity, referenceMs: number): number | null {
  if (/^\d{4}-\d{2}-\d{2}T/.test(entity.state)) {
    const seconds = Math.round((Date.parse(entity.state) - referenceMs) / 1000);
    return Number.isFinite(seconds) ? seconds : null;
  }
  const reported = readNumericTime(entity, referenceMs);
  return reported && Math.round(reported.seconds - reported.age);
}

/** Reads a number with a time unit, and its age in seconds. Null if it isn't one, or is left over. */
function readNumericTime(entity: HassEntity, referenceMs: number): { seconds: number; age: number } | null {
  const perUnit = SECONDS_PER_UNIT.get(entity.attributes.unit_of_measurement as string);
  if (perUnit === undefined || entity.state.trim() === '') return null;
  const seconds = Number(entity.state) * perUnit;
  const age = Math.max(0, (referenceMs - Date.parse(entity.last_updated)) / 1000);
  if (!Number.isFinite(seconds) || !(age <= MAX_AGE_SECONDS)) return null;
  return { seconds, age };
}
