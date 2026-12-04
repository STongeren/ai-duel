import { el } from './dom';
import { nightClock } from './engine';
import type { DuelAlert, Match, Proposal, RedStep } from './types';

/*
 * The night as one strip: what Wazuh raised, what the copilot proposed and what you did with it, on a shared clock.
 * The red track (what NullHawk really did) stays shut while you play and opens in the debrief. This strip is the
 * picture of the whole product: the gap between the red track and the rest is what an analyst never sees.
 */

export interface Timeline {
  node: HTMLElement;
  at(t: number): void;
  alert(a: DuelAlert): void;
  red(r: RedStep): void;
  proposal(p: Proposal): void;
  decided(p: Proposal, ok: boolean, timedOut: boolean): void;
  evidence(ids: string[]): void;
}

/** How long the strip is: the last thing that happens plus its window and a breath. */
export function nightLength(m: Match): number {
  const ends = [
    ...m.red.map((r) => r.at),
    ...m.alerts.map((a) => a.at),
    ...m.proposals.map((p) => p.at + p.window),
  ];
  return Math.max(...ends) + 6;
}

export function timeline(m: Match, o: { red: boolean; labels?: boolean }): Timeline {
  const len = nightLength(m);
  const x = (t: number): string => `${Math.min(100, (t / len) * 100).toFixed(3)}%`;
  const track = (name: string, cls: string): HTMLElement => {
    const lane = el('div', { class: `tl-lane ${cls}` });
    return el('div', { class: `tl-row ${cls}` }, [el('span', { class: 'tl-name' }, [name]), lane]);
  };
  const redRow = track('NullHawk', 'red');
  const siemRow = track('Wazuh', 'siem');
  const youRow = track('Your calls', 'you');
  redRow.hidden = !o.red;
  const lane = (row: HTMLElement): HTMLElement => row.querySelector<HTMLElement>('.tl-lane')!;
  const head = el('div', { class: 'tl-head' });
  const axis = el(
    'div',
    { class: 'tl-axis' },
    [0, 0.25, 0.5, 0.75, 1].map((f) => el('span', { style: `left:${f * 100}%` }, [nightClock(m, f * len).slice(0, 5)])),
  );
  const body = el('div', { class: 'tl-body' }, [redRow, siemRow, youRow, el('div', { class: 'tl-over' }, [head])]);
  const node = el('div', { class: 'tl' }, [body, o.labels === false ? '' : axis]);
  const ticks = new Map<string, HTMLElement>();

  const mark = (row: HTMLElement, id: string, t: number, cls: string, title: string): HTMLElement => {
    const n = el('i', { class: cls, style: `left:${x(t)}`, title });
    lane(row).append(n);
    ticks.set(id, n);
    return n;
  };

  return {
    node,
    at(t) {
      head.style.left = x(t);
    },
    red(r) {
      mark(redRow, r.id, r.at, 'tl-red', `${nightClock(m, r.at)}  ${r.tool}  ${r.technique}`);
    },
    alert(a) {
      const lvl = a.level >= 12 ? 'hi' : a.level >= 7 ? 'mid' : 'lo';
      mark(siemRow, a.id, a.at, `tl-alert ${lvl}`, `${nightClock(m, a.at)}  level ${a.level}  ${a.description}`);
    },
    proposal(p) {
      mark(youRow, p.id, p.at, 'tl-call', `${nightClock(m, p.at)}  ${p.target}`);
    },
    decided(p, ok, timedOut) {
      ticks.get(p.id)?.classList.add(ok ? 'ok' : 'bad', ...(timedOut ? ['late'] : []));
    },
    evidence(ids) {
      for (const [id, n] of ticks) n.classList.toggle('ev', ids.includes(id));
    },
  };
}
