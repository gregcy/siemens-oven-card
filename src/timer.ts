import { getOperationState, isDoorLocked } from './state';
import type { HassEntity, HomeAssistant, SiemensOvenCardConfig, TimeSlot } from './types';

const SECONDS_PER_UNIT = new Map([['s', 1], ['min', 60], ['h', 3600]]);

// The local integration refreshes its times at least once a minute while running, so a time that
// hasn't been for longer than this can't be trusted. (It clears old times when a program starts.)
const MAX_AGE_SECONDS = 90;

// How long a finished timer keeps showing 00:00 while the oven hasn't reported 'finished' yet.
const TIMER_END_GRACE_SECONDS = 10;

// How long to wait after a resume for the cloud integration to send the new finish time.
const FINISH_TIME_WAIT_SECONDS = 10;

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
 * Works out what to show where the oven's display has its time, from the current states only.
 *
 * Local integration: times are numbers with a unit, correct at the entity's last_updated.
 * Cloud integration: the remaining time is the finish time, as a timestamp. Its elapsed time is
 * "h:mm" text, which is too coarse to show, so it is ignored.
 */
export function getTimerInfo(hass: HomeAssistant, config: SiemensOvenCardConfig, nowMs: number): TimeSlot {
  const opState = getOperationState(hass, config);
  if (opState === 'finished') {
    // After self-cleaning the oven keeps its door locked at first, and shows that it is cooling down.
    return message(isDoorLocked(hass, config) ? 'cooling down' : 'finished', 'green');
  }
  if (opState === 'offline') return message('offline', 'dim');
  if (opState !== 'run' && opState !== 'pause') return NOTHING;

  const paused = opState === 'pause';
  const changedAt = Date.parse(hass.states[config.operation_state_entity].last_changed);
  // The moment a time is worked out for. In a pause it stands still, except that a time updated
  // during the pause (the duration was changed) counts from that update.
  const referenceFor = (entity: HassEntity): number =>
    paused ? Math.max(changedAt, Date.parse(entity.last_updated)) : nowMs;
  // A value sent during a pause isn't sent again on resuming if it hasn't changed, so while running,
  // a numeric time counts from the resume at the earliest. Otherwise the pause would count too.
  const countsFrom = paused ? -Infinity : changedAt;
  const time = (kind: 'remaining' | 'elapsed', seconds: number): TimeSlot => ({
    text: formatTime(seconds),
    kind,
    colorClass: paused ? 'amber' : 'green',
    hourFormat: isHourFormat(seconds),
  });

  const remainingEntity = hass.states[config.remaining_time_entity];
  if (remainingEntity) {
    const seconds = getRemaining(remainingEntity, referenceFor(remainingEntity), countsFrom);
    if (seconds !== null && seconds >= -TIMER_END_GRACE_SECONDS) return time('remaining', Math.max(0, seconds));
  }

  const elapsedEntity = config.elapsed_time_entity ? hass.states[config.elapsed_time_entity] : undefined;
  if (elapsedEntity) {
    const reported = readNumericTime(elapsedEntity, referenceFor(elapsedEntity), countsFrom);
    if (reported) return time('elapsed', Math.round(reported.seconds + reported.since));
  }

  return paused ? message('paused', 'amber') : NOTHING;
}

function message(text: string, colorClass: TimeSlot['colorClass']): TimeSlot {
  return { text, kind: 'message', colorClass, hourFormat: false };
}

/** Whole seconds left at the reference moment, negative once the timer has ended. Null if not known. */
function getRemaining(entity: HassEntity, referenceMs: number, countsFromMs: number): number | null {
  if (/^\d{4}-\d{2}-\d{2}T/.test(entity.state)) {
    // Right after a resume this is still the finish time from before the pause, which is too early.
    const isOld = Date.parse(entity.last_updated) < countsFromMs;
    if (isOld && referenceMs - countsFromMs <= FINISH_TIME_WAIT_SECONDS * 1000) return null;
    const seconds = Math.round((Date.parse(entity.state) - referenceMs) / 1000);
    return Number.isFinite(seconds) ? seconds : null;
  }
  const reported = readNumericTime(entity, referenceMs, countsFromMs);
  return reported && Math.round(reported.seconds - reported.since);
}

/**
 * Reads a number with a time unit, and the seconds since then that count: from its last update, but
 * not from before countsFromMs. Null if it isn't such a number, or is too old.
 */
function readNumericTime(
  entity: HassEntity,
  referenceMs: number,
  countsFromMs: number
): { seconds: number; since: number } | null {
  const perUnit = SECONDS_PER_UNIT.get(entity.attributes.unit_of_measurement as string);
  if (perUnit === undefined || entity.state.trim() === '') return null;
  const seconds = Number(entity.state) * perUnit;
  const since = Math.max(0, (referenceMs - Math.max(Date.parse(entity.last_updated), countsFromMs)) / 1000);
  if (!Number.isFinite(seconds) || !(since <= MAX_AGE_SECONDS)) return null;
  return { seconds, since };
}
