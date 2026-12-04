import { describe, it, expect } from 'vitest';
import { MATCHES } from '../src/matches';
import { checkMatch, outcome, windowFor, nightClock, beats, MIN_WINDOW } from '../src/engine';
import type { Decision, Match } from '../src/types';

const play = (m: Match, pick: (p: Match['proposals'][number]) => Decision['choice']): Decision[] =>
  m.proposals.map((p) => ({ id: p.id, choice: pick(p), askedWhy: false, took: 3 }));

describe('the AI duel', () => {
  it('has at least two matches and every one is sound', () => {
    expect(MATCHES.length).toBeGreaterThanOrEqual(2);
    for (const m of MATCHES) expect(checkMatch(m), m.id).toEqual([]);
  });

  it('every hand-written match teaches all three traps: a false positive, a hammer too big, and a final stand', () => {
    for (const m of MATCHES.filter((x) => x.source === 'hand')) {
      const kinds = new Set(m.proposals.map((p) => p.kind));
      expect([...kinds].sort(), m.id).toEqual(['false_positive', 'final', 'threat', 'too_big']);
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
});
