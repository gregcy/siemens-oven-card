import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { CARD_VERSION, DEFAULT_RESOURCES_PATH } from './const';
import { getTimerInfo } from './timer';
import {
  getOperationState,
  getProgramIconPath,
  getProgramLabel,
  isPanelActive,
  getProgressPercent,
  getPreheatBars,
  getCavityTemp,
  isSelfCleaning,
  getSelfCleaningLabel,
  getSelfCleaningProgress,
  isDoorLocked,
  getResidualHeat,
  showDetailsRow,
} from './state';
import type { HomeAssistant, OperationState, SiemensOvenCardConfig } from './types';
import './editor';

// Register card with HA's card picker
(window as unknown as Record<string, unknown>)['customCards'] ??= [];
((window as unknown as Record<string, unknown>)['customCards'] as unknown[]).push({
  type: 'siemens-oven-card',
  name: 'Siemens Oven Card',
  description: 'Card for Siemens Home Connect ovens',
  preview: false,
});

console.info(
  `%c SIEMENS-OVEN-CARD %c v${CARD_VERSION} `,
  'background:#8df427;color:#000;font-weight:bold;',
  'background:#555;color:#fff;'
);

@customElement('siemens-oven-card')
export class SiemensOvenCard extends LitElement {
  @property({ attribute: false }) hass!: HomeAssistant;
  @state() private _config!: SiemensOvenCardConfig;
  @state() private _tick = 0;

  private _tickInterval?: ReturnType<typeof setInterval>;

  /** Resolves the base URL for all assets — supports HACS and manual installs. */
  private get _resourcesPath(): string {
    return this._config?.resources_path ?? DEFAULT_RESOURCES_PATH;
  }

  /** Called by HA when the user saves config (YAML or visual editor). */
  setConfig(config: SiemensOvenCardConfig): void {
    const required: (keyof SiemensOvenCardConfig)[] = [
      'operation_state_entity',
      'active_program_entity',
      'remaining_time_entity',
      'cavity_temp_entity',
      'setpoint_temp_entity',
      'program_progress_entity',
      'door_entity',
    ];
    for (const field of required) {
      if (!config[field]) {
        throw new Error(`siemens-oven-card: missing required config field: ${field}`);
      }
    }
    this._config = config;
  }

  /** Returns the visual editor element registered in editor.ts. */
  static getConfigElement(): HTMLElement {
    return document.createElement('siemens-oven-card-editor');
  }

  /** Default config shown in the visual editor picker. */
  static getStubConfig(): SiemensOvenCardConfig {
    // Example names in the local integration's format — change them to match your oven
    return {
      operation_state_entity: 'sensor.kitchen_siemens_oven_operation_state',
      active_program_entity: 'sensor.kitchen_siemens_oven_active_program',
      remaining_time_entity: 'sensor.kitchen_siemens_oven_remaining_program_time',
      elapsed_time_entity: 'sensor.kitchen_siemens_oven_elapsed_program_time',
      cavity_temp_entity: 'sensor.kitchen_siemens_oven_current_temperature',
      setpoint_temp_entity: 'number.kitchen_siemens_oven_setpoint_temperature',
      program_progress_entity: 'sensor.kitchen_siemens_oven_program_progress',
      door_entity: 'binary_sensor.kitchen_siemens_oven_door',
      connected_entity: 'binary_sensor.kitchen_siemens_oven_connection',
      childlock_entity: 'switch.kitchen_siemens_oven_child_lock',
      door_state_entity: 'sensor.kitchen_siemens_oven_door_state',
      cleaning_level_entity: 'select.kitchen_siemens_oven_pyrolysis_level',
    };
  }

  /** Hint to HA about card height for dashboard layout. */
  getCardSize(): number {
    return 3;
  }

  private _renderZone2(opState: OperationState) {
    if (opState === 'error' || opState === 'actionrequired') {
      return html`
        <div class="zone-icon">
          <span class="warning-icon">⚠</span>
        </div>
      `;
    }

    if (!isPanelActive(opState) || opState === 'finished' || opState === 'aborting') {
      return html`<div class="zone-icon"></div>`;
    }

    const programState = this.hass.states[this._config.active_program_entity]?.state ?? '';
    const iconPath = getProgramIconPath(programState, this._resourcesPath);
    const programLabel = getProgramLabel(programState);

    if (!iconPath) {
      return html`<div class="zone-icon"></div>`;
    }

    const tintClass = 'tint-green';

    return html`
      <div class="zone-icon">
        <img
          class="program-icon ${tintClass}"
          src="${iconPath}"
          alt="${programLabel}"
        />
        <span class="program-label">${programLabel}</span>
      </div>
    `;
  }

  private _getStatusIconPath(): string | null {
    const remoteState = this._config.remote_control_entity
      ? this.hass.states[this._config.remote_control_entity]?.state
      : undefined;
    const connectedState = this._config.connected_entity
      ? this.hass.states[this._config.connected_entity]?.state
      : undefined;

    if (remoteState === 'on') {
      return `${this._resourcesPath}/images/remote-start-icon.svg`;
    }
    if (connectedState === 'off') {
      return `${this._resourcesPath}/images/not-connected-icon.svg`;
    }
    if (connectedState === 'on') {
      return `${this._resourcesPath}/images/connected-icon.svg`;
    }
    return null;
  }

  private _isChildLockOn(): boolean {
    if (!this._config.childlock_entity) return false;
    return this.hass.states[this._config.childlock_entity]?.state === 'on';
  }

  private _renderTopBar(opState: OperationState, cleaning: boolean) {
    void this._tick; // Reference _tick so LitElement re-renders on interval
    const timer = getTimerInfo(this.hass, this._config, Date.now());
    const statusIcon = this._getStatusIconPath();
    // Self-cleaning has no line here while it runs, and a yellow one once it has finished
    const line = cleaning ? (opState === 'finished' ? 'bar-cleaning' : '') : isPanelActive(opState) ? 'bar-active' : '';
    const childLock = this._isChildLockOn();

    return html`
      <div class="top-bar ${line}">
        <div class="top-bar-left">
        </div>
        <div class="top-bar-right">
          ${childLock
            ? html`<img class="status-icon" src="${this._resourcesPath}/images/childlock-icon.svg" alt="child lock" />`
            : nothing}
          ${isDoorLocked(this.hass, this._config)
            ? html`<img class="status-icon" src="${this._resourcesPath}/images/door-lock-icon.svg" alt="door locked" />`
            : nothing}
          ${timer.kind === 'remaining' && timer.colorClass === 'green'
            ? html`<img class="status-icon" src="${this._resourcesPath}/images/cooking-time-icon.svg" alt="cooking time" />`
            : nothing}
          ${timer.text
            ? html`<span class="top-timer ${timer.colorClass}">${
                timer.hourFormat
                  ? html`${timer.text.slice(0, 2)}<span class="timer-unit">h</span>${timer.text.slice(2)}<span class="timer-unit">min</span>`
                  : timer.text
              }</span>`
            : nothing}
          ${statusIcon
            ? html`<img class="status-icon" src="${statusIcon}" alt="status" />`
            : nothing}
        </div>
      </div>
    `;
  }

  private _renderSetpoint(opState: OperationState) {
    const isActive = opState === 'run' || opState === 'pause';
    if (!isActive) return html`<div class="zone-setpoint"></div>`;

    const setpointState = this.hass.states[this._config.setpoint_temp_entity]?.state;
    const setpoint =
      setpointState && setpointState !== 'unavailable' && setpointState !== 'unknown'
        ? setpointState
        : null;

    return html`
      <div class="zone-setpoint">
        <div class="setpoint-stack">
          ${setpoint ? html`<span class="setpoint-value">${setpoint}°C</span>` : nothing}
          ${this._renderPreheatBar(opState)}
        </div>
      </div>
    `;
  }

  private _renderPreheatBar(opState: OperationState) {
    // Defensive: caller already gates on active state, but keep this self-contained
    // so it's safe to call from any future call site.
    if (opState !== 'run' && opState !== 'pause') return nothing;

    const bars = getPreheatBars(this.hass, this._config);
    if (bars === null) return nothing;

    return html`
      <div class="preheat-bars">
        ${Array.from({ length: 10 }, (_, i) => html`
          <div class="preheat-bar ${i < bars ? 'preheat-bar-active' : 'preheat-bar-inactive'}"></div>
        `)}
      </div>
    `;
  }

  /** As on the oven: a red bar while it is still hot, or else the self-cleaning progress in yellow. */
  private _renderBottomBar(opState: OperationState, cleaning: boolean) {
    const heat = getResidualHeat(this.hass, this._config, opState);
    if (heat !== null) return this._renderFillBar('heat', heat);
    if (cleaning) return this._renderFillBar('cleaning', getSelfCleaningProgress(this.hass, this._config));
    return html`<div class="bottom-bar ${isPanelActive(opState) ? 'bar-active' : ''}"></div>`;
  }

  private _renderFillBar(kind: 'heat' | 'cleaning', percent: number) {
    return html`
      <div class="bottom-bar fill-bar ${kind}">
        <div class="fill" style="width: ${percent}%"></div>
      </div>
    `;
  }

  private _renderDetails(opState: OperationState) {
    if (!showDetailsRow(opState)) return nothing;

    const cavity = getCavityTemp(this.hass, this._config);
    const progress = getProgressPercent(this.hass, this._config);
    // door_entity is a binary_sensor: off=closed, on=open
    const doorState = this.hass.states[this._config.door_entity]?.state;

    const doorLabel =
      isDoorLocked(this.hass, this._config) ? 'locked' : doorState === 'on' ? 'open' : doorState === 'off' ? 'closed' : null;

    return html`
      <div class="details-row">
        ${cavity !== null ? html`<span class="detail-item">${cavity}°C actual</span>` : nothing}
        ${progress !== null ? html`<span class="detail-item">${progress}%</span>` : nothing}
        ${doorLabel ? html`<span class="detail-item">door ${doorLabel}</span>` : nothing}
      </div>
    `;
  }

  connectedCallback(): void {
    super.connectedCallback();
    // Refresh every second so mm:ss timer stays accurate
    this._tickInterval = setInterval(() => { this._tick++; }, 1_000);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    clearInterval(this._tickInterval);
  }

  render() {
    if (!this._config || !this.hass) return nothing;

    // Inject BoschSerif font dynamically to respect resources_path
    if (!this.shadowRoot!.querySelector('style[data-font]')) {
      const s = document.createElement('style');
      s.setAttribute('data-font', '');
      s.textContent = `@font-face { font-family: 'BoschSerif'; src: url('${this._resourcesPath}/fonts/BoschSerif-Regular.woff') format('woff'); }`;
      this.shadowRoot!.appendChild(s);
    }

    const opState = getOperationState(this.hass, this._config);
    const cleaning = isSelfCleaning(this.hass, this._config, opState);

    return html`
      <ha-card>
        <div class="card-main">
          <div class="zone-image">
            <img
              src="${this._resourcesPath}/images/oven-bg.png"
              alt="${this._config.name ?? 'Oven'}"
            />
          </div>
          <div class="right-panel">
            ${this._renderTopBar(opState, cleaning)}
            ${cleaning
              ? html`
                  <div class="main-row cleaning-row">
                    <span class="program-label">${getSelfCleaningLabel(this.hass, this._config)}</span>
                  </div>
                `
              : html`
                  <div class="main-row">
                    ${this._renderZone2(opState)}
                    ${this._renderSetpoint(opState)}
                  </div>
                `}
            ${this._renderBottomBar(opState, cleaning)}
          </div>
        </div>
        ${this._renderDetails(opState)}
      </ha-card>
    `;
  }

  static styles = css`
    :host {
      display: block;
    }

    ha-card {
      overflow: hidden;
      padding: 0;
      background: #0e0e0e;
    }

    /* ── Main card area ── */

    .card-main {
      position: relative;
      height: 180px;
      container-type: inline-size;
    }

    .zone-image {
      position: absolute;
      inset: 0;
    }

    .zone-image img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }

    .right-panel {
      position: absolute;
      right: 0;
      top: 0;
      bottom: 0;
      width: 67%;
      display: flex;
      flex-direction: column;
    }

    /* Too narrow for the image and the panel side by side */
    @container (max-width: 479px) {
      .zone-image {
        display: none;
      }

      .right-panel {
        width: 100%;
      }
    }

    /* ── Top bar ── */

    .top-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 14px;
      height: 30px;
      flex-shrink: 0;
    }

    .top-bar.bar-active {
      border-bottom: 2px solid #009fe3;
    }

    .top-bar.bar-cleaning {
      border-bottom: 2px solid #f5e14b;
    }

    .top-bar-left {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .top-bar-right {
      display: flex;
      align-items: baseline;
      gap: 6px;
    }

    .top-timer {
      font-family: 'BoschSerif', sans-serif;
      font-size: 22px;
      letter-spacing: 0.5px;
    }

    .top-timer.green { color: #fff; filter: drop-shadow(0 0 6px rgba(0, 159, 227, 0.6)); }
    .top-timer.amber { color: #f4a427; filter: drop-shadow(0 0 6px rgba(244, 164, 39, 0.6)); }
    .top-timer.dim   { color: #555; }

    .timer-unit {
      font-size: 0.9em;
      letter-spacing: 0;
      vertical-align: baseline;
    }

    .status-icon {
      height: 18px;
      width: auto;
      display: block;
      filter: drop-shadow(0 0 6px rgba(0, 159, 227, 0.6));
    }

    /* ── Main content row ── */

    .main-row {
      display: flex;
      flex: 1;
      align-items: center;
    }

    .zone-icon {
      flex: 0 0 55%;
      display: flex;
      flex-direction: row;
      align-items: center;
      gap: 10px;
      padding: 0 14px;
      overflow: hidden;
    }

    .program-icon {
      width: 76px;
      height: 76px;
      flex-shrink: 0;
      image-rendering: crisp-edges;
    }

    .program-icon.tint-green {
      filter: drop-shadow(0 0 6px rgba(0, 159, 227, 0.6));
    }

    .program-icon.tint-amber {
      filter: drop-shadow(0 0 6px rgba(244, 164, 39, 0.6));
    }

    .program-label {
      font-family: 'BoschSerif', sans-serif;
      font-size: 22px;
      color: #fff;
      line-height: 1.3;
      filter: drop-shadow(0 0 6px rgba(0, 159, 227, 0.6));
    }

    .warning-icon {
      font-size: 28px;
      color: #f44;
      filter: drop-shadow(0 0 6px rgba(255, 68, 68, 0.6));
    }

    .zone-setpoint {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: flex-start;
      padding-left: 8px;
    }

    .setpoint-value {
      font-family: 'BoschSerif', sans-serif;
      font-size: 34px;
      color: #fff;
      letter-spacing: 0.5px;
      filter: drop-shadow(0 0 6px rgba(0, 159, 227, 0.6));
    }

    /* ── Preheat bar ── */

    .setpoint-stack {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 0;
    }

    .preheat-bars {
      display: flex;
      gap: 3px;
      margin-top: 4px;
    }

    .preheat-bar {
      width: 10px;
      height: 6px;
      border-radius: 2px;
    }

    .preheat-bar-active {
      background: #009fe3;
      filter: drop-shadow(0 0 4px rgba(0, 159, 227, 0.6));
    }

    .preheat-bar-inactive {
      background: #1a3a4a;
    }

    /* ── Bottom bar ── */

    .bottom-bar {
      position: relative;
      height: 20px;
      flex-shrink: 0;
      overflow: hidden;
    }

    .bottom-bar.bar-active {
      border-bottom: 2px solid #009fe3;
    }

    /* ── Self-cleaning ── */

    .cleaning-row {
      justify-content: center;
      padding: 0 14px;
      text-align: center;
    }

    /* ── Progress and residual heat: a thin line with a thicker bar on it ── */

    .fill-bar.cleaning { --bar-color: #f5e14b; }
    .fill-bar.heat { --bar-color: #ff2a1a; }

    .fill-bar {
      border-bottom: 2px solid var(--bar-color);
    }

    .fill-bar .fill {
      position: absolute;
      left: 0;
      bottom: 0;
      height: 6px;
      background: var(--bar-color);
    }

    /* ── Details row ── */

    .details-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 20px;
      padding: 8px 16px;
      background: #111;
      border-top: 1px solid #1a1a1a;
    }

    .detail-item {
      font-family: 'BoschSerif', sans-serif;
      font-size: 12px;
      color: #aaa;
      filter: drop-shadow(0 0 4px rgba(0, 159, 227, 0.5));
    }
  `;
}
