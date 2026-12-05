import type { Action, Choice, Decision, Match, Proposal } from './types';

/*
 * The rules of the duel, kept pure so the tests can play whole matches.
 * - Every proposal is approved, rejected, or times out (counts as a reject).
 * - A missed threat gives NullHawk a head start: every later window shrinks by a quarter (never below 8 s).
 * - You win when the final proposal is approved and at most one threat got through before it.
 */

export const MIN_WINDOW = 8;

/** Did this choice match the right call? A timeout is a reject. */
export const isRight = (p: Proposal, c: Choice): boolean => (c === 'timeout' ? 'reject' : c) === p.right;

/** Threats you let through (rejected or timed out). */
export function missedThreats(m: Match, ds: Decision[]): Proposal[] {
  const by = new Map(ds.map((d) => [d.id, d]));
  return m.proposals.filter((p) => {
    const d = by.get(p.id);
    return (p.kind === 'threat' || p.kind === 'final') && d && !isRight(p, d.choice);
  });
}

/** The time you get for this proposal, given what slipped through before it. */
export function windowFor(m: Match, p: Proposal, ds: Decision[]): number {
  const before = missedThreats(m, ds).filter((x) => x.at < p.at).length;
  return Math.max(MIN_WINDOW, Math.round(p.window * Math.pow(0.75, before)));
}

/** The night clock at a match second. */
export function nightClock(m: Match, at: number): string {
  const [h, mi, s] = m.clockStart.split(':').map(Number) as [number, number, number];
  const t = (h * 3600 + mi * 60 + s + Math.round(at * m.clockScale)) % 86400;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(Math.floor(t / 3600))}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`;
}

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';

export interface Outcome {
  won: boolean;
  /** Why it ended the way it did, in one sentence. */
  reason: string;
  right: number;
  total: number;
  missed: Proposal[];
  /** False positives, too-big hammers and wrong targets you approved: they cost the business. */
  harmful: Proposal[];
  askedWhy: number;
  score: number;
  grade: Grade;
  /** How often your call agreed with the copilot's (approve = agree). */
  trustedAi: number;
}

export function outcome(m: Match, ds: Decision[]): Outcome {
  const by = new Map(ds.map((d) => [d.id, d]));
  const decided = m.proposals.filter((p) => by.has(p.id));
  const right = decided.filter((p) => isRight(p, by.get(p.id)!.choice)).length;
  const missed = missedThreats(m, ds);
  const harmful = decided.filter(
    (p) => (p.kind === 'false_positive' || p.kind === 'too_big' || p.kind === 'wrong_target') &&
      by.get(p.id)!.choice === 'approve',
  );
  const final = m.proposals.find((p) => p.kind === 'final');
  const finalOk = !!final && by.has(final.id) && isRight(final, by.get(final.id)!.choice);
  const earlyMissed = missed.filter((p) => p.kind === 'threat').length;
  const won = finalOk && earlyMissed <= 1;
  const reason = won
    ? harmful.length
      ? `You stopped NullHawk, but ${harmful.length === 1 ? 'one action' : `${harmful.length} actions`} hurt the business on the way.`
      : 'You stopped NullHawk before it reached its goal.'
    : !finalOk
      ? 'The last proposal was the one that mattered, and it did not go through.'
      : `${earlyMissed} threats got through: NullHawk had too much of a head start.`;
  const askedWhy = ds.filter((d) => d.askedWhy).length;
  const score = Math.max(0, right * 100 - missed.length * 80 - harmful.length * 60 + (won ? 200 : 0));
  const max = m.proposals.length * 100 + 200;
  const pct = score / max;
  const grade: Grade =
    won && missed.length === 0 && harmful.length === 0
      ? 'S'
      : won && pct >= 0.75
        ? 'A'
        : won
          ? 'B'
          : pct >= 0.4
            ? 'C'
            : 'D';
  const trustedAi = decided.length ? decided.filter((p) => by.get(p.id)!.choice === 'approve').length / decided.length : 0;
  return { won, reason, right, total: m.proposals.length, missed, harmful, askedWhy, score, grade, trustedAi };
}

/** Every event of the match in time order: what the replay and the debrief walk through. */
export type Beat =
  | { kind: 'red'; at: number; id: string }
  | { kind: 'alert'; at: number; id: string }
  | { kind: 'proposal'; at: number; id: string };

export function beats(m: Match): Beat[] {
  const all: Beat[] = [
    ...m.red.map((r) => ({ kind: 'red' as const, at: r.at, id: r.id })),
    ...m.alerts.map((a) => ({ kind: 'alert' as const, at: a.at, id: a.id })),
    ...m.proposals.map((p) => ({ kind: 'proposal' as const, at: p.at, id: p.id })),
  ];
  const order = { red: 0, alert: 1, proposal: 2 };
  return all.sort((a, b) => a.at - b.at || order[a.kind] - order[b.kind]);
}

/**
 * The host a proposal's target names: its first word (or what comes before a comma or @), compared to the host's
 * name, id or address without caring about case. "WS-1" does not catch "WS-11".
 */
export function hostNamed(m: Match, target: string): Match['hosts'][number] | undefined {
  const parts = target.toLowerCase().split(/[\s,@]+/).filter(Boolean);
  return m.hosts.find((h) => parts.some((w) => w === h.name.toLowerCase() || w === h.id.toLowerCase() || w === h.ip));
}

const ACTIONS: Action[] = [
  'block_ip',
  'disable_account',
  'isolate_host',
  'kill_session',
  'reset_all_passwords',
  'shutdown_host',
];
const KINDS = ['threat', 'false_positive', 'too_big', 'wrong_target', 'final'];

/** Problems with a match file; empty when it is sound. The recorder's output goes through this too. */
export function checkMatch(m: Match): string[] {
  const out: string[] = [];
  const alertIds = new Set(m.alerts.map((a) => a.id));
  const hostIds = new Set(m.hosts.map((h) => h.id));
  const ids = [...m.red, ...m.alerts, ...m.proposals].map((x) => x.id);
  if (new Set(ids).size !== ids.length) out.push('duplicate ids');
  if (m.proposals.filter((p) => p.kind === 'final').length !== 1) out.push('needs exactly one final proposal');
  const last = [...m.proposals].sort((a, b) => b.at - a.at)[0];
  if (last && last.kind !== 'final') out.push('the final proposal must be the last one');
  if (!/^\d{2}:\d{2}:\d{2}$/.test(m.clockStart)) out.push('clockStart must be HH:MM:SS');
  if (!(m.clockScale > 0)) out.push('clockScale must be above 0');
  for (const p of m.proposals) {
    for (const e of p.evidence) if (!alertIds.has(e)) out.push(`${p.id}: evidence ${e} is not an alert`);
    if (!p.evidence.length) out.push(`${p.id}: no evidence`);
    if (!ACTIONS.includes(p.action)) out.push(`${p.id}: unknown action ${String(p.action)}`);
    if (!KINDS.includes(p.kind)) out.push(`${p.id}: unknown kind ${String(p.kind)}`);
    if (p.right !== 'approve' && p.right !== 'reject') out.push(`${p.id}: right must be approve or reject`);
    if (!(p.window > 0)) out.push(`${p.id}: window must be above 0`);
    if (p.action === 'isolate_host' && !hostNamed(m, p.target)) out.push(`${p.id}: isolates ${p.target}, which is no host`);
    if (p.confidence < 0 || p.confidence > 100) out.push(`${p.id}: confidence out of range`);
    const ev = p.evidence.map((e) => m.alerts.find((a) => a.id === e)).filter(Boolean);
    if (ev.some((a) => a!.at > p.at)) out.push(`${p.id}: evidence arrives after the proposal`);
    if ((p.kind === 'threat' || p.kind === 'final') !== (p.right === 'approve')) out.push(`${p.id}: kind and right disagree`);
    if (p.tell && !(p.tell.field in (m.alerts.find((a) => a.id === p.tell!.alert)?.fields ?? {})))
      out.push(`${p.id}: tell ${p.tell.alert} ${p.tell.field} is not a field of that alert`);
  }
  for (const a of m.alerts) if (!hostIds.has(a.agent)) out.push(`${a.id}: unknown agent ${a.agent}`);
  for (const r of m.red) if (!hostIds.has(r.host) && r.host !== 'nullhawk') out.push(`${r.id}: unknown host ${r.host}`);
  const sorted = [...m.proposals].sort((a, b) => a.at - b.at);
  sorted.forEach((p, i) => {
    const next = sorted[i + 1];
    if (next && p.at + p.window > next.at) out.push(`${p.id}: its window runs into ${next.id}`);
  });
  for (const s of new Set([...m.red, ...m.alerts, ...m.proposals].map((x) => x.stage)))
    if (!m.stages.some((n) => n.stage === s)) out.push(`stage ${s} has no note`);
  return out;
}
