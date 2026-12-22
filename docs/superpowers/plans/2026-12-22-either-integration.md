# Work with either integration on its own: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The oven card works fully with either Home Connect Direct (local) or `home_connect_alt` (cloud) alone, with
no clock state of its own.

**Architecture:** A pure function in `src/timer.ts` turns the current HA states and "now" into what the time slot
shows. The card element only renders its result. State and program lookups in `src/state.ts` accept both formats.

**Tech Stack:** TypeScript, Lit 3, Rollup, Vitest (node environment, so tests cover pure functions, not rendering).

**Spec:** `docs/superpowers/specs/2026-12-22-either-integration-design.md`. Test values come from
`docs/data/2026-12-20-oven-test-log.txt` (log line times are local, `lu`/`lc` are UTC).

## Global Constraints

- Work on branch `either-integration`. Don't push or merge to `main` before Task 6 passes: HACS installs from `main`.
- Read the source from the values, never from entity IDs. Never assume both integrations exist.
- Keep the `*_entity` config keys; `elapsed_time_entity` stays optional.
- Times show only in `run` and `pause`. Leftover limit 90 s; end-of-timer grace 10 s.
- Words shown: `paused` (amber), `finished` (white), `offline` (dim).
- Version `0.2.0`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. An empty or non-numeric time state: ignored, never read as 0 (Task 2).
2. A number without a unit, such as `9.6`: ignored, never parsed as a date, which JavaScript would do (Task 2).
3. The browser's clock a few seconds behind HA: the time doesn't go backwards from the reported value (Task 2).
4. A time that rounds up to exactly one hour: `01:00` in hour format, never `60:00` (Task 2).
5. A program the card doesn't know, such as a favourite's own name: no icon and no error (Task 1).

---

### Task 1: Operation state and program lookup in both formats

**Files:** Modify `src/types.ts`, `src/const.ts`, `src/state.ts`; test `test/state.test.ts`

**Interfaces — produces:**
- `OperationState` gains `'offline'`.
- `getOperationState(hass, config): OperationState` (same signature)
- `isPanelActive(opState: OperationState): boolean`, false for `inactive` and `offline`, true otherwise
- `getProgramIconPath(programState: string, resourcesPath: string): string | null` (same signature)
- `getProgramLabel(programState: string): string`, `''` when unknown

- [ ] **Step 1:** Run `npm ci`, then `npm test`. Expected: all existing tests pass.
- [ ] **Step 2: Write failing tests** (existing `makeHass` and `BASE_CONFIG`; `P` is any resources path)

```ts
// getOperationState: replaces 'returns inactive when entity is missing'
it.each(['run', 'pause', 'finished', 'inactive'])('accepts local state %s', s =>
  expect(getOperationState(makeHass({ 'sensor.oven_operationstate': s }), BASE_CONFIG)).toBe(s));
it.each(['unavailable', 'unknown', ''])('treats "%s" as offline', s =>
  expect(getOperationState(makeHass({ 'sensor.oven_operationstate': s }), BASE_CONFIG)).toBe('offline'));
it('treats a missing entity as offline', () =>
  expect(getOperationState(makeHass({}), BASE_CONFIG)).toBe('offline'));

it('panel is inactive only when off or offline', () => {
  expect(isPanelActive('inactive')).toBe(false);
  expect(isPanelActive('offline')).toBe(false);
  expect(isPanelActive('run')).toBe(true);
  expect(isPanelActive('finished')).toBe(true);
});

it('finds the same icon and label for both formats', () => {
  for (const p of ['Cooking.Oven.Program.HeatingMode.GrillLargeArea', 'cooking_oven_program_heatingmode_grilllargearea']) {
    expect(getProgramIconPath(p, P)).toBe(`${P}/images/grill-large.svg`);
    expect(getProgramLabel(p)).toBe('Grill, large area');
  }
});
it('has no icon or label for a program it does not know', () => {
  expect(getProgramIconPath('Sunday roast', P)).toBeNull();
  expect(getProgramLabel('Sunday roast')).toBe('');
});

// already expected to pass: pins the local formats
it('reads local decimals and a number setpoint', () => {
  const hass = makeHass({ 'sensor.oven_programprogress': '40.0',
    'sensor.oven_currentcavitytemperature': '90.0', 'number.oven_setpoint': '180' });
  expect(getProgressPercent(hass, BASE_CONFIG)).toBe(40);
  expect(getPreheatBars(hass, { ...BASE_CONFIG, setpoint_temp_entity: 'number.oven_setpoint' })).toBe(5);
});
```

- [ ] **Step 3:** Run `npm test`. Expected: the new tests fail, except the last.
- [ ] **Step 4: Implement.** Keep `PROGRAM_ICON_MAP` and `PROGRAM_LABEL_MAP` as written, and look both up through a
  normalised key: lower case with every `.` and `_` removed.
- [ ] **Step 5:** Run `npm test`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat: read operation state and program from either integration`

### Task 2: Stateless time calculation

**Files:** Modify `src/timer.ts`, `src/types.ts`; test `test/timer.test.ts`

**Interfaces**
- Consumes: `getOperationState` from Task 1.
- Produces the new type `TimeSlot`. The old `TimerInfo` stays until Task 3, because the card still uses it:

```ts
export interface TimeSlot {
  text: string;                                        // '' = show nothing
  kind: 'remaining' | 'elapsed' | 'message' | 'none';
  colorClass: 'green' | 'amber' | 'dim';               // 'green' is the existing class that renders white
  hourFormat: boolean;
}
export function getTimerInfo(hass: HomeAssistant, config: SiemensOvenCardConfig, nowMs: number): TimeSlot
```

`formatTime` and `isHourFormat` stay. `getRemainingSeconds`, `parseElapsedToSeconds` and `getSecondsSince` are removed
in Task 3, once the card no longer uses them.

- [ ] **Step 1: Write failing tests.** Add a helper `info(op, { remaining, elapsed }, now)`, where `op` is
  `[state, last_changed]` and each time is `[state, last_updated, unit?]`. It builds the hass object and returns
  `getTimerInfo(...)`. Times below are UTC on 2026-12-20. "Running since 10:25:23" is the default `op`.

| Test | op | remaining | elapsed | now | Expected text, kind, colour |
|---|---|---|---|---|---|
| local remaining | run | `0.0958333333333333` h, 10:29:49 | `4.43333333333333` min, 10:29:49 | 10:29:54 | `05:40`, remaining, green |
| cloud remaining | run | `2026-12-20T10:35:35+00:00`, 10:29:50 | `0:04` | 10:29:55 | `05:40`, remaining, green |
| local paused, timer | pause 10:30:14 | `0.0891666666666667` h, 10:30:13 | – | 10:30:50 | `05:20`, remaining, amber |
| cloud paused, timer | pause 10:30:14 | `2026-12-20T10:35:34+00:00`, 10:29:55 | `0:04` | 10:30:50 | `05:20`, remaining, amber |
| cloud, duration changed while paused | pause 10:30:14 | `2026-12-20T10:40:44+00:00`, 10:30:44 | – | 10:30:50 | `10:00`, remaining, amber |
| local, no timer | run | `unavailable` | `9.6` min, 10:19:49 | 10:19:59 | `09:46`, elapsed, green |
| local paused, no timer | pause 10:30:14 | `unknown` | `4.83333333333333` min, 10:30:13 | 10:35:00 | `04:51`, elapsed, amber |
| cloud, no timer | run | `unavailable` | `0:05` | any | `''`, none |
| cloud paused, no timer | pause | `unavailable` | `0:05` | any | `paused`, message, amber |
| elapsed not configured, paused | pause | `unavailable` | entity key omitted | any | `paused`, message, amber |
| leftover remaining ignored | run | `0.333` h, 91 s before now | `0.5` min, now | – | `00:30`, elapsed, green |
| leftover elapsed ignored | run | `unavailable` | `13.78` min, 91 s before now | – | `''`, none |
| timer just ended | run | cloud timestamp 10 s before now | `10.1` min, now | – | `00:00`, remaining, green |
| timer long ended | run | cloud timestamp 11 s before now | `10.1` min, now | – | `10:06`, elapsed, green |
| finished, leftovers present | finished | `0.0008` h, now | `0.0` min, now | – | `finished`, message, green |
| offline | unavailable | – | – | – | `offline`, message, dim |
| off, leftovers present | inactive | `0.3` h, now | `13.78` min, now | – | `''`, none |
| browser clock 5 s behind | run | `unavailable` | `9.6` min, 5 s after now | – | `09:36`, elapsed, green |
| rounds up to an hour | run | `3599.6` s, now | – | – | `01:00`, remaining, `hourFormat` true |

  Two more, not in the table: `9.6` min, `576` s and `0.16` h, all updated now, each show `09:36`. A state of `''`,
  `abc`, `9.6` with no unit, or `9.6` with unit `days` shows nothing, for remaining and for elapsed.

- [ ] **Step 2:** Run `npm test`. Expected: the new tests fail because `getTimerInfo` doesn't exist.
- [ ] **Step 3: Implement** by the spec's "Time rules". The tests leave these choices open:
  - Accept a timestamp only when it matches `/^\d{4}-\d{2}-\d{2}T/`, and a number only when the unit is `s`, `min` or `h`.
  - Clamp the age of a numeric time (reference − `last_updated`) to at least 0, and ignore it above 90 s.
  - Round to whole seconds before calling `formatTime` and `isHourFormat`; show negative remaining as 0.
- [ ] **Step 4:** Run `npm test && npx tsc --noEmit`. Expected: PASS, no type errors.
- [ ] **Step 5:** Commit: `feat: work out times from HA states only`

### Task 3: Render it, and remove the old clock

**Files:** Modify `src/siemens-oven-card.ts`, `src/timer.ts`, `src/types.ts`, `test/timer.test.ts`

**Consumes:** `getTimerInfo`, `TimeSlot`, `isPanelActive`, `getProgramLabel`

- [ ] **Step 1:** Delete `_getTimerInfo` and every `_last*`, `_prev*` and `_resume*` field. Call
  `getTimerInfo(this.hass, this._config, Date.now())` in `_renderTopBar`. Keep the one-second tick.
- [ ] **Step 2:** In `_renderTopBar`, show the cooking-time icon only when `kind` is `remaining` and `colorClass` is
  `green` (as now, it is hidden while paused). Render `text` in the existing `.top-timer` span.
- [ ] **Step 3:** Use `isPanelActive` for both `bar-active` classes. Render an empty `zone-icon` for `offline`. Use
  `getProgramLabel` in place of `PROGRAM_LABEL_MAP`.
- [ ] **Step 4:** Delete `getRemainingSeconds`, `parseElapsedToSeconds` and `getSecondsSince`, with their tests, and the
  old `TimerInfo` type.
- [ ] **Step 5:** Run `npm test && npx tsc --noEmit && npm run build`. Expected: all pass with no type errors.
  `grep -nE '_resume|_last|_prev' src/*.ts` finds nothing.
- [ ] **Step 6:** Commit the source, without `dist/`: `refactor: drop the card's own clock`

### Task 4: Defaults, editor, README, version and build

**Files:** Modify `src/siemens-oven-card.ts` (`getStubConfig`), `src/editor.ts`, `src/types.ts`, `src/const.ts`,
`package.json`, `package-lock.json`, `README.md`, `dist/siemens-oven-card.js`

- [ ] **Step 1:** `getStubConfig` returns these local names:

| Key | Entity |
|---|---|
| `operation_state_entity` | `sensor.kitchen_siemens_oven_operation_state` |
| `active_program_entity` | `sensor.kitchen_siemens_oven_active_program` |
| `remaining_time_entity` | `sensor.kitchen_siemens_oven_remaining_program_time` |
| `elapsed_time_entity` | `sensor.kitchen_siemens_oven_elapsed_program_time` |
| `cavity_temp_entity` | `sensor.kitchen_siemens_oven_current_temperature` |
| `setpoint_temp_entity` | `number.kitchen_siemens_oven_setpoint_temperature` |
| `program_progress_entity` | `sensor.kitchen_siemens_oven_program_progress` |
| `door_entity` | `binary_sensor.kitchen_siemens_oven_door` |
| `connected_entity` | `binary_sensor.kitchen_siemens_oven_connection` |
| `childlock_entity` | `switch.kitchen_siemens_oven_child_lock` |

- [ ] **Step 2:** Editor label: `Elapsed Time Entity (optional, local integration only)`. Same wording in the comment in
  `types.ts`. The child lock label says `binary_sensor or switch`, the setpoint label `sensor or number`.
- [ ] **Step 3:** README: name both integrations, with links; give the local example above and the existing cloud one
  without `elapsed_time_entity`; add the spec's "What is shown" table. Replace the note about the progress bar, which
  was removed in April, with one saying progress % shows only when a timer is set.
- [ ] **Step 4:** Set `0.2.0` in `src/const.ts`, `package.json` and `package-lock.json`.
- [ ] **Step 5:** Run `npm test && npx tsc --noEmit && npm run build`. Expected: all pass, and
  `grep -c '0\.2\.0' dist/siemens-oven-card.js` prints at least 1.
- [ ] **Step 6:** Commit, including `dist/`: `feat: support either integration (0.2.0)`

### Task 5: Preview every state, then review

Nothing goes into HA before both are done.

- [ ] **Step 1:** Make a throwaway page (not committed) that loads `dist/siemens-oven-card.js` with made-up states, one
  card per row of the spec's "What is shown" table, for local and for cloud, plus offline with an `unknown` and a
  missing entity. Serve the repo locally and open it in a browser.
- [ ] **Step 2:** Check each card against the table, that offline has no blue lines, program, temperature or details,
  that paused times stand still and running ones move, and that the console has no errors.
- [ ] **Step 3:** One fresh reviewer checks the whole branch against the spec. Fix what matters, test first, and rebuild.

### Task 6: Live test (with Greg at the oven)

Claude starts the programs and switches the oven off from HA, over the local integration, and asks Greg before each
start. Greg is near the oven throughout: he makes sure it is empty, handles the door and the pause button, and compares
the display.

HA loads every resource on every dashboard, and a card name can be registered only once. The test copy therefore gets
its own name, so it can't clash with the installed 0.1.0.

- [ ] **Step 1:** Make the test copy in a scratch folder, not the repo:
  `sed -E 's/(["'"'"'`])siemens-oven-card(-editor)?\1/\1siemens-oven-card-test\2\1/g' dist/siemens-oven-card.js`.
  Expected: the output registers `siemens-oven-card-test` and `siemens-oven-card-test-editor`, and still contains
  `/hacsfiles/siemens-oven-card` (the images haven't changed).
- [ ] **Step 2:** Copy it to `/config/www/oven-test/siemens-oven-card-test.js`, add
  `/local/oven-test/siemens-oven-card-test.js?v=1` as a module resource, and create a temporary dashboard `oven-test` with
  two `custom:siemens-oven-card-test` cards named "Local" and "Cloud", each with only its own integration's entities.
  After every rebuild, raise the number after `?v=`, or the browser may keep the old copy.
- [ ] **Step 3:** With the oven off, check that both cards look the same and the browser console has no errors.
- [ ] **Step 4:** Run the oven; compare both cards with the oven's display and the spec's table:
  1. No timer: open and close the door, then pause and resume. Reload the page during the pause.
  2. 5-minute timer: pause and resume, reload the page during the pause, let it finish, then switch off.
  3. 20-minute timer, switched off after about 1 minute; then a run without a timer, started well within 90 seconds
     of switching off. The local card must not show the old remaining time.
- [ ] **Step 5:** Fix anything that fails, starting with a test in Task 2's style, and repeat that part.

### Task 7: Release (only with Greg's OK)

- [ ] **Step 1:** Merge `either-integration` into `main` and push.
- [ ] **Step 2:** Update the card in HACS and check that the console shows `v0.2.0`.
- [ ] **Step 3:** Remove the temporary dashboard, its resource and `/config/www/oven-test/`.
- [ ] **Step 4:** Ask Greg which dashboard the card goes on. Move HASS-50 to Done in Plane.
