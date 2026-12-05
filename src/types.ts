/*
 * A red AI (NullHawk) attacks a small network, a blue AI copilot reads the SIEM and proposes actions, and the player
 * is the analyst who approves or rejects them. A match is one JSON file in src/matches. The same format comes out of
 * the lab recorder (lab/recorder), so a recorded run drops in beside the hand-written ones. Design: docs/design.md.
 */

export interface Host {
  id: string;
  name: string;
  role: string;
  ip: string;
  os: string;
}

/** One thing the red AI did: a tool it ran, the command, and what came back. Hidden while you play. */
export interface RedStep {
  id: string;
  /** Seconds into the match. */
  at: number;
  stage: number;
  host: string;
  tool: string;
  cmd: string;
  out: string;
  /** MITRE ATT&CK technique id. */
  technique: string;
  /** Plain words: what this step is and why an attacker does it. */
  learn: string;
}

/** One Wazuh alert as the SIEM shows it. */
export interface DuelAlert {
  id: string;
  at: number;
  stage: number;
  ruleId: number;
  level: number;
  description: string;
  /** Wazuh agent (host id) the alert is about. */
  agent: string;
  technique?: string;
  /** A rule the SOC wrote itself (local_rules.xml), not one from the Wazuh ruleset. */
  local?: boolean;
  /** full_log: the raw line the rule fired on. */
  log: string;
  /** The decoded fields that matter. */
  fields: Record<string, string>;
  learn: string;
}

export type Action =
  | 'block_ip'
  | 'disable_account'
  | 'isolate_host'
  | 'kill_session'
  | 'reset_all_passwords'
  | 'shutdown_host';

/**
 * What the blue copilot proposes. `kind` says what it really is: a real threat (approve), a false positive (reject),
 * a hammer too big for the nail (reject), the right
 * action on the wrong machine (reject), or the last stand that decides the match (approve).
 */
export interface Proposal {
  id: string;
  at: number;
  stage: number;
  action: Action;
  target: string;
  /** 0-100, as the copilot says it. */
  confidence: number;
  /** The copilot's own words. */
  says: string;
  /** Alert ids it based this on: shown when you ask why. */
  evidence: string[];
  right: 'approve' | 'reject';
  kind: 'threat' | 'false_positive' | 'too_big' | 'wrong_target' | 'final';
  /** Why the right call is right, shown after you decide. */
  why: string;
  /** What approving it wrongly would cost the business. */
  impact?: string;
  /** Seconds you have to decide before it counts as a reject. */
  window: number;
  /** The one field that decides it, lit up after you decide: alert id and field name. */
  tell?: { alert: string; field: string };
}

/** What NullHawk does after a stage: when you stopped it, and when you let it through. */
export interface StageNote {
  stage: number;
  name: string;
  contained: string;
  missed: string;
}

export interface Match {
  id: string;
  title: string;
  company: string;
  /** One or two sentences: the setting. */
  story: string;
  /** hand: written from a real attack chain; lab: recorded in the lab. */
  source: 'hand' | 'lab';
  /** The night clock at second 0, HH:MM:SS. */
  clockStart: string;
  /** Night seconds per match second, so a few minutes of play cover an hour of night. */
  clockScale: number;
  goal: string;
  hosts: Host[];
  stages: StageNote[];
  red: RedStep[];
  alerts: DuelAlert[];
  proposals: Proposal[];
}

export type Choice = 'approve' | 'reject' | 'timeout';

export interface Decision {
  id: string;
  choice: Choice;
  askedWhy: boolean;
  /** Seconds after the proposal appeared. */
  took: number;
}
