export interface HassEntity {
  state: string;
  attributes: Record<string, unknown>;
  last_changed: string;
  last_updated: string;
}

export interface HomeAssistant {
  states: Record<string, HassEntity>;
  language: string;
}

export interface SiemensOvenCardConfig {
  // Required entity IDs — rename prefix to match your oven's device serial
  operation_state_entity: string;
  active_program_entity: string;
  remaining_time_entity: string;
  elapsed_time_entity?: string; // optional, local integration only
  cavity_temp_entity: string;
  setpoint_temp_entity: string; // sensor or number
  program_progress_entity: string;
  door_entity: string; // binary_sensor — off=closed, on=open
  // Optional
  door_state_entity?: string;     // sensor — open/closed/locked, local integration only
  cleaning_level_entity?: string; // sensor or select — self-cleaning level, e.g. level03
  remote_control_entity?: string; // binary_sensor — on=remote start allowed
  connected_entity?: string;      // binary_sensor — on=connected
  childlock_entity?: string;      // binary_sensor or switch — on=child lock active
  name?: string;
  resources_path?: string; // default: '/hacsfiles/siemens-oven-card' — override for manual installs
}

export type OperationState =
  | 'offline' // the integration can't reach the oven
  | 'inactive'
  | 'ready'
  | 'delayedstart'
  | 'run'
  | 'pause'
  | 'finished'
  | 'error'
  | 'actionrequired'
  | 'aborting';

/** What the card shows where the oven's display has its time. */
export interface TimeSlot {
  text: string; // '' = show nothing
  kind: 'remaining' | 'elapsed' | 'message' | 'none';
  colorClass: 'green' | 'amber' | 'dim'; // 'green' renders white
  /** True when text is in hh:mm format (≥ 1 hour) — renderer adds styled 'h'/'min' units. */
  hourFormat: boolean;
}
