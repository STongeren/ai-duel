import { describe, it, expect } from 'vitest';
import { MATCHES } from '../src/matches';
import { checkMatch, outcome, windowFor, nightClock, beats, hostNamed, MIN_WINDOW } from '../src/engine';
import type { Decision, Match } from '../src/types';

const play = (m: Match, pick: (p: Match['proposals'][number]) => Decision['choice']): Decision[] =>
  m.proposals.map((p) => ({ id: p.id, choice: pick(p), askedWhy: false, took: 3 }));

describe('the AI duel', () => {
  it('has at least three matches and every one is sound', () => {
    expect(MATCHES.length).toBeGreaterThanOrEqual(3);
    for (const m of MATCHES) expect(checkMatch(m), m.id).toEqual([]);
  });

  it('every hand-written match teaches all three traps: a false positive, a hammer too big, and a final stand', () => {
    for (const m of MATCHES.filter((x) => x.source === 'hand')) {
      const kinds = new Set(m.proposals.map((p) => p.kind));
      for (const k of ['false_positive', 'final', 'threat', 'too_big']) expect(kinds.has(k as never), `${m.id} ${k}`).toBe(true);
    }
  });

  it('the right calls win with an S; trusting the copilot blindly loses or hurts', () => {
    for (const m of MATCHES.filter((x) => x.source === 'hand')) {
      const perfect = outcome(m, play(m, (p) => p.right));
      expect(perfect.won).toBe(true);
      expect(perfect.grade).toBe('S');
      const blind = outcome(m, play(m, () => 'approve'));
      expect(blind.harmful.length).toBeGreaterThanOrEqual(2);
      expect(blind.grade).not.toBe('S');
      const idle = outcome(m, play(m, () => 'timeout'));
      expect(idle.won).toBe(false);
    }
  });

  it('a missed threat shrinks every later window, never below the minimum', () => {
    const m = MATCHES[0]!;
    const first = m.proposals.find((p) => p.kind === 'threat')!;
    const later = m.proposals.find((p) => p.at > first.at)!;
    const missed: Decision[] = [{ id: first.id, choice: 'reject', askedWhy: false, took: 2 }];
    expect(windowFor(m, later, missed)).toBeLessThan(windowFor(m, later, []));
    expect(windowFor(m, later, missed)).toBeGreaterThanOrEqual(MIN_WINDOW);
  });

  it('keeps a night clock and a time-ordered beat list', () => {
    const m = MATCHES[0]!;
    expect(nightClock(m, 0)).toBe(m.clockStart);
    const b = beats(m);
    expect(b.every((x, i) => i === 0 || b[i - 1]!.at <= x.at)).toBe(true);
    expect(b.length).toBe(m.red.length + m.alerts.length + m.proposals.length);
  });

  it('a recorded match is only done when every REVIEW field is filled in', () => {
    for (const m of MATCHES) expect(JSON.stringify(m), m.id).not.toContain('REVIEW');
  });

  it('names no real company domain and no emoji', () => {
    for (const m of MATCHES) {
      const text = JSON.stringify(m);
      expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(text).not.toMatch(/https?:\/\//);
    }
  });

  it('finds the host a target names, exactly and in any case', () => {
    const m = MATCHES.find((x) => x.id === 'veldkamp')!;
    expect(hostNamed(m, 'FS01')?.id).toBe('fs01');
    expect(hostNamed(m, 'fs01')?.id).toBe('fs01');
    expect(hostNamed(m, 'DC01 and all servers')?.id).toBe('dc01');
    expect(hostNamed(m, '10.40.2.11')?.id).toBe('ws11');
    const twin: Match = { ...m, hosts: [{ id: 'a', name: 'WS-1', role: '', ip: '10.0.0.1', os: '' }, ...m.hosts] };
    expect(hostNamed(twin, 'WS-11')?.id).toBe('ws11');
  });

  it('a wrong-target proposal names a real host, but not the one the evidence is about', () => {
    for (const m of MATCHES) {
      for (const p of m.proposals.filter((x) => x.kind === 'wrong_target')) {
        const named = hostNamed(m, p.target);
        expect(named, p.id).toBeDefined();
        const evidenceHosts = new Set(p.evidence.map((e) => m.alerts.find((a) => a.id === e)!.agent));
        expect(evidenceHosts.has(named!.id), `${m.id} ${p.id}`).toBe(false);
        // Approving it is harm, never a win condition.
        const o = outcome(m, play(m, (x) => (x.id === p.id ? 'approve' : x.right)));
        expect(o.harmful.map((x) => x.id)).toContain(p.id);
        expect(o.grade).not.toBe('S');
      }
    }
    expect(MATCHES.some((m) => m.proposals.some((p) => p.kind === 'wrong_target'))).toBe(true);
  });

  it('catches broken match files', () => {
    const m = structuredClone(MATCHES[0]!);
    m.proposals[0]!.action = 'format_disk' as never;
    m.proposals[1]!.window = 0;
    m.clockStart = '1:52';
    const isolate = m.proposals.find((p) => p.action === 'isolate_host')!;
    isolate.target = 'NOPE-99';
    const msgs = checkMatch(m).join(' | ');
    expect(msgs).toContain('unknown action');
    expect(msgs).toContain('window must be above 0');
    expect(msgs).toContain('clockStart');
    expect(msgs).toContain('which is no host');
  });
});
