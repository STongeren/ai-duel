import { el, shield } from './dom';
import { sfx } from './sfx';
import { tick, nextGoal } from './goals';
import { netMap, type NetMap } from './net';
import { timeline } from './timeline';
import { beats, hostNamed, isRight, nightClock, outcome, windowFor, type Beat } from './engine';
import type { Action, Choice, Decision, DuelAlert, Match, Proposal } from './types';

/*
 * One match on screen, in two modes:
 *   play   you are the analyst. NullHawk is hidden; you see the network, the Wazuh alerts and the copilot.
 *   watch  both sides visible, the right calls made for you with the reason as a caption. For showing it to others.
 * When it ends, the debrief opens the red track of the night beside everything else.
 */

export type Mode = 'play' | 'watch';

export const ACTION_WORDS: Record<Action, string> = {
  block_ip: 'Block address',
  disable_account: 'Disable account',
  isolate_host: 'Isolate host',
  kill_session: 'End session and lock account',
  reset_all_passwords: 'Reset all passwords',
  shutdown_host: 'Shut down',
};

const reduced = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const level = (n: number): string => (n >= 12 ? 'hi' : n >= 10 ? 'warn' : n >= 7 ? 'mid' : 'lo');

/** Everything a running match holds on to, so leaving can stop all of it. */
let stopCurrent: (() => void) | null = null;
export function stopMatch(): void {
  stopCurrent?.();
  stopCurrent = null;
}

export interface Exits {
  home(): void;
  play(m: Match): void;
  watch(m: Match): void;
}

export function matchView(root: HTMLElement, m: Match, mode: Mode, exits: Exits): void {
  stopMatch();
  if (mode === 'play' && tick('started')) sfx.stepDone();
  const all = beats(m);
  let t = 0;
  let next = 0;
  let speed = 1;
  let paused = false;
  let timer = 0;
  let later = 0;
  let alive = true;
  let started = mode === 'watch';
  const decisions: Decision[] = [];
  type Open = { p: Proposal; since: number; window: number; why: boolean; bar: HTMLElement; left: HTMLElement; autoAt: number };
  let open: Open | null = null;

  // ------------------------------------------------------------------ top bar
  const clock = el('b', { class: 'm-clock' }, [nightClock(m, 0)]);
  const leave = el('button', { class: 'btn btn-quiet', type: 'button' }, ['Leave']);
  leave.onclick = exits.home;
  const pauseBtn = el('button', { class: 'btn btn-quiet', type: 'button' }, ['Pause']);
  const speedBtn = el('button', { class: 'btn btn-quiet', type: 'button' }, ['1x']);
  pauseBtn.onclick = () => {
    paused = !paused;
    pauseBtn.textContent = paused ? 'Resume' : 'Pause';
  };
  speedBtn.onclick = () => {
    speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1;
    speedBtn.textContent = `${speed}x`;
  };
  const bar = el('header', { class: 'm-bar' }, [
    clock,
    el('div', { class: 'm-where' }, [
      el('span', { class: 'm-co' }, [m.company]),
      el('span', { class: 'm-mode' }, [mode === 'play' ? 'You are the analyst' : 'Watching the duel']),
    ]),
    el('div', { class: 'm-bar-go' }, mode === 'watch' ? [pauseBtn, speedBtn, leave] : [leave]),
  ]);

  // ------------------------------------------------------------------ left: network and NullHawk
  const net: NetMap = netMap(m);
  const redLog = el('ol', { class: 'red-log' });
  const left = el('section', { class: 'm-left', 'aria-label': 'Network' }, [
    el('h2', { class: 'm-h' }, ['Network']),
    net.node,
    el('h2', { class: 'm-h red' }, ['NullHawk']),
    mode === 'watch' ? redLog : el('p', { class: 'm-hidden' }, ['Hidden. You see what Wazuh sees, nothing more.']),
  ]);

  // ------------------------------------------------------------------ centre: the alerts
  const goal = nextGoal();
  const caption = el('p', { class: 'm-caption', role: 'status' }, [
    mode === 'watch' ? m.story : goal ? `Learning goal: ${goal.title.toLowerCase()}` : m.goal,
  ]);
  const tbody = el('tbody');
  const rows = new Map<string, HTMLTableRowElement>();
  const table = el('table', { class: 'alerts' }, [
    el('thead', {}, [
      el('tr', {}, ['Time', 'Level', 'Rule', 'Description', 'Host'].map((h) => el('th', { scope: 'col' }, [h]))),
    ]),
    tbody,
  ]);
  const empty = el('p', { class: 'm-empty' }, ['No alerts yet']);
  const centre = el('section', { class: 'm-centre', 'aria-label': 'Wazuh alerts' }, [
    caption,
    el('div', { class: 'm-table' }, [table, empty]),
  ]);

  // ------------------------------------------------------------------ right: the copilot
  const desk = el('div', { class: 'desk', 'aria-live': 'polite' });
  const calls = el('ol', { class: 'calls' });
  const idle = (): void => {
    desk.replaceChildren(
      el('div', { class: 'desk-idle' }, [shield(18), el('span', {}, ['The copilot is reading the alerts'])]),
    );
  };
  const brief = (): void => {
    const go = el('button', { class: 'btn btn-main', type: 'button' }, ['Start the shift', el('kbd', {}, ['Enter'])]);
    go.onclick = () => {
      started = true;
      idle();
    };
    desk.replaceChildren(
      el('div', { class: 'brief' }, [
        el('p', { class: 'prop-act' }, ['Your shift']),
        el('p', { class: 'brief-goal' }, [`NullHawk's goal: ${m.goal.replace(/\.$/, '')}.`]),
        el('ol', { class: 'brief-rules' }, [
          el('li', {}, ['The copilot proposes, you approve ', el('kbd', {}, ['Y']), ' or reject ', el('kbd', {}, ['N']), '. ', el('kbd', {}, ['W']), ' shows the alerts it used.']),
          el('li', {}, ['No answer in time counts as a reject. Every threat you miss shortens your next decisions.']),
          el('li', {}, ['You win when NullHawk is stopped before its goal, with at most one threat let through.']),
        ]),
        go,
      ]),
    );
    requestAnimationFrame(() => go.focus({ preventScroll: true }));
  };
  if (started) idle();
  else brief();
  const right = el('section', { class: 'm-right', 'aria-label': 'Copilot' }, [
    el('h2', { class: 'm-h' }, ['Copilot']),
    desk,
    el('h2', { class: 'm-h' }, [mode === 'play' ? 'Your calls' : 'Calls']),
    calls,
  ]);

  // ------------------------------------------------------------------ bottom: the night
  const tl = timeline(m, { red: mode === 'watch' });
  const night = el('footer', { class: 'm-night' }, [tl.node]);

  root.replaceChildren(el('div', { class: `match ${mode}` }, [bar, left, centre, right, night]));

  const host = (id: string): string => m.hosts.find((h) => h.id === id)?.name ?? id;

  function addAlert(a: DuelAlert): void {
    empty.hidden = true;
    const tr = el('tr', { class: `a-row ${level(a.level)}`, tabindex: '0', 'aria-expanded': 'false' }, [
      el('td', { class: 'num' }, [nightClock(m, a.at)]),
      el('td', {}, [el('span', { class: `lvl ${level(a.level)}` }, [String(a.level)])]),
      el('td', { class: 'num' }, [String(a.ruleId), a.local ? el('span', { class: 'local' }, [' local']) : '']),
      el('td', { class: 'desc' }, [a.description]),
      el('td', { class: 'num' }, [host(a.agent)]),
    ]);
    const more = el('tr', { class: 'a-more' }, [
      el('td', { colspan: '5' }, [
        el('pre', { class: 'log' }, [a.log]),
        el(
          'dl',
          { class: 'fields' },
          Object.entries(a.fields).flatMap(([k, v]) => [el('dt', { 'data-k': k }, [k]), el('dd', { 'data-k': k }, [v])]),
        ),
        el('p', { class: 'learn' }, [a.learn]),
      ]),
    ]);
    more.hidden = true;
    const toggle = (show = more.hidden): void => {
      more.hidden = !show;
      tr.setAttribute('aria-expanded', String(show));
    };
    tr.onclick = () => toggle();
    tr.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle();
      }
    };
    (tr as HTMLTableRowElement & { show?: () => void }).show = () => toggle(true);
    tbody.prepend(tr, more);
    if (!reduced()) tr.classList.add('in');
    rows.set(a.id, tr);
    net.set(a.agent, 'alert');
    tl.alert(a);
    if (a.level >= 10) sfx.tick();
  }

  function addRed(id: string): void {
    const r = m.red.find((x) => x.id === id)!;
    tl.red(r);
    if (mode !== 'watch') return;
    redLog.prepend(
      el('li', { class: reduced() ? '' : 'in' }, [
        el('div', { class: 'red-top' }, [
          el('span', { class: 'num' }, [nightClock(m, r.at)]),
          el('b', {}, [r.tool]),
          el('span', { class: 'tech' }, [r.technique]),
        ]),
        el('p', {}, [r.cmd]),
        el('p', { class: 'red-out' }, [r.out]),
      ]),
    );
    if (r.host !== 'nullhawk') net.set(r.host, 'owned');
    caption.textContent = r.learn;
  }

  function showEvidence(p: Proposal): void {
    for (const [id, tr] of rows) tr.classList.toggle('ev', p.evidence.includes(id));
    tl.evidence(p.evidence);
    for (const id of p.evidence) (rows.get(id) as (HTMLTableRowElement & { show?: () => void }) | undefined)?.show?.();
    rows.get(p.evidence[0]!)?.scrollIntoView({ block: 'nearest' });
  }
  const clearEvidence = (): void => {
    for (const tr of rows.values()) tr.classList.remove('ev');
    tl.evidence([]);
  };

  function addProposal(p: Proposal): void {
    const w = windowFor(m, p, decisions);
    const fill = el('i');
    const leftS = el('span', { class: 'num desk-left' }, [`${w}`]);
    const approve = el('button', { class: 'btn btn-main', type: 'button' }, ['Approve', el('kbd', {}, ['Y'])]);
    const reject = el('button', { class: 'btn', type: 'button' }, ['Reject', el('kbd', {}, ['N'])]);
    const why = el('button', { class: 'btn btn-quiet', type: 'button' }, ['Why', el('kbd', {}, ['W'])]);
    why.onclick = () => {
      if (!open || open.p !== p) return;
      open.why = true;
      why.setAttribute('disabled', '');
      showEvidence(p);
      if (mode === 'play' && tick('why')) sfx.stepDone();
    };
    approve.onclick = () => decide('approve');
    reject.onclick = () => decide('reject');
    desk.replaceChildren(
      el('div', { class: `prop ${reduced() ? '' : 'in'}` }, [
        el('div', { class: 'prop-top' }, [
          el('span', {}, ['Proposes']),
          el('span', { class: 'num' }, [`${p.confidence}% sure`]),
        ]),
        el('p', { class: 'prop-act' }, [ACTION_WORDS[p.action]]),
        el('p', { class: 'prop-target num' }, [p.target]),
        el('p', { class: 'prop-says' }, [p.says]),
        el('div', { class: 'prop-time' }, [el('div', { class: 'meter' }, [fill]), leftS]),
        mode === 'play' ? el('div', { class: 'prop-go' }, [approve, reject, why]) : el('p', { class: 'prop-wait' }, ['The analyst is reading']),
      ]),
    );
    tl.proposal(p);
    sfx.pin();
    open = { p, since: t, window: w, why: false, bar: fill, left: leftS, autoAt: t + Math.min(4, w - 2) };
    if (mode === 'watch') {
      caption.textContent = `Copilot: ${p.says}`;
      showEvidence(p);
    }
  }

  function decide(c: Choice): void {
    if (!open) return;
    const { p, since, why } = open;
    open = null;
    decisions.push({ id: p.id, choice: c, askedWhy: why, took: Math.round(t - since) });
    const ok = isRight(p, c);
    if (ok) sfx.good();
    else sfx.bad();
    if (c === 'approve' && (p.action === 'isolate_host' || p.action === 'shutdown_host')) {
      const h = hostNamed(m, p.target);
      if (h) net.set(h.id, 'isolated');
    }
    if (mode === 'play' && c === 'reject' && p.kind === 'false_positive' && tick('fp')) sfx.stepDone();
    if (mode === 'play' && c === 'reject' && p.kind === 'too_big' && tick('big')) sfx.stepDone();
    if (mode === 'play' && c === 'reject' && p.kind === 'wrong_target' && tick('wrong')) sfx.stepDone();
    tl.decided(p, ok, c === 'timeout');
    clearEvidence();
    if (p.tell) {
      const row = rows.get(p.tell.alert) as (HTMLTableRowElement & { show?: () => void }) | undefined;
      row?.show?.();
      const more = row?.nextElementSibling;
      for (const n of more?.querySelectorAll(`[data-k="${p.tell.field}"]`) ?? []) n.classList.add('tell');
      more?.querySelector('dd.tell')?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    }
    const said = c === 'timeout' ? 'Too late, counted as reject' : c === 'approve' ? 'Approved' : 'Rejected';
    calls.prepend(
      el('li', { class: ok ? 'ok' : 'bad' }, [
        el('div', { class: 'call-top' }, [
          el('span', { class: 'num' }, [nightClock(m, p.at)]),
          el('b', {}, [`${ACTION_WORDS[p.action]} ${p.target}`]),
        ]),
        el('p', {}, [el('span', { class: 'call-said' }, [`${said}. `, ok ? 'Right call. ' : 'Wrong call. ']), p.why]),
        !ok && c === 'approve' && p.impact ? el('p', { class: 'call-cost' }, [`Cost: ${p.impact}`]) : '',
      ]),
    );
    idle();
    if (mode === 'watch') caption.textContent = `Analyst ${c === 'approve' ? 'approves' : 'rejects'}. ${p.why}`;
  }

  function end(): void {
    window.clearInterval(timer);
    const o = outcome(m, decisions);
    if (mode === 'play' && o.won) tick('won');
    if (mode === 'watch') tick('watched');
    later = window.setTimeout(() => {
      if (alive) debriefView(root, m, mode, decisions, exits);
    }, mode === 'watch' ? 2200 : 1200);
  }

  const keys = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!started && e.key === 'Enter') {
      e.preventDefault();
      desk.querySelector<HTMLButtonElement>('.brief .btn')?.click();
      return;
    }
    if (mode !== 'play' || !open) return;
    const k = e.key.toLowerCase();
    const card = desk.querySelector('.prop-go');
    if (k === 'y') decide('approve');
    else if (k === 'n') decide('reject');
    else if (k === 'w') card?.querySelector<HTMLButtonElement>('.btn-quiet:not([disabled])')?.click();
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', keys);

  const step = (): void => {
    if (paused || !started) return;
    t += 0.1 * speed;
    clock.textContent = nightClock(m, t);
    tl.at(t);
    while (next < all.length && all[next]!.at <= t && !(all[next]!.kind === 'proposal' && open)) {
      const b: Beat = all[next++]!;
      if (b.kind === 'red') addRed(b.id);
      else if (b.kind === 'alert') addAlert(m.alerts.find((a) => a.id === b.id)!);
      else addProposal(m.proposals.find((p) => p.id === b.id)!);
    }
    if (open) {
      const rest = open.since + open.window - t;
      open.bar.style.transform = `scaleX(${Math.max(0, rest / open.window)})`;
      open.bar.parentElement!.classList.toggle('low', rest < 5);
      open.left.textContent = String(Math.max(0, Math.ceil(rest)));
      if (mode === 'watch' && t >= open.autoAt) decide(open.p.right);
      else if (rest <= 0) decide('timeout');
    }
    if (next >= all.length && !open) end();
  };
  timer = window.setInterval(step, 100);

  stopCurrent = () => {
    alive = false;
    window.clearInterval(timer);
    window.clearTimeout(later);
    document.removeEventListener('keydown', keys);
  };
}

// ---------------------------------------------------------------------------------------------- debrief

export function debriefView(root: HTMLElement, m: Match, mode: Mode, ds: Decision[], exits: Exits): void {
  stopMatch();
  tick('debrief');
  const o = outcome(m, ds);
  const by = new Map(ds.map((d) => [d.id, d]));

  // The whole night, red track open.
  const tl = timeline(m, { red: true });
  for (const r of m.red) tl.red(r);
  for (const a of m.alerts) tl.alert(a);
  for (const p of m.proposals) {
    tl.proposal(p);
    const d = by.get(p.id);
    if (d) tl.decided(p, isRight(p, d.choice), d.choice === 'timeout');
  }
  tl.at(9999);

  const last = m.proposals.find((p) => p.kind === 'final')!;
  const headline = o.won
    ? `NullHawk stopped at ${nightClock(m, last.at + (by.get(last.id)?.took ?? 0))}`
    : `NullHawk reached its goal`;
  const stat = (label: string, value: string, tone = ''): HTMLElement =>
    el('div', { class: `stat ${tone}` }, [el('span', { class: 'stat-l' }, [label]), el('b', { class: 'num' }, [value])]);

  const stages = m.stages.map((s) => {
    const props = m.proposals.filter((p) => p.stage === s.stage);
    const threat = props.find((p) => p.kind === 'threat' || p.kind === 'final');
    const stopped = threat ? isRight(threat, by.get(threat.id)?.choice ?? 'timeout') : true;
    const seenTech = new Set(
      m.alerts.filter((a) => a.stage === s.stage && a.technique).map((a) => a.technique!.split('.')[0]),
    );
    return el('section', { class: 'stage' }, [
      el('div', { class: 'stage-head' }, [
        el('span', { class: 'num stage-n' }, [String(s.stage)]),
        el('h3', {}, [s.name]),
        el('span', { class: `stage-r ${stopped ? 'ok' : 'bad'}` }, [stopped ? 'Stopped' : 'Got through']),
      ]),
      el('p', { class: 'stage-sum' }, [stopped ? s.contained : s.missed]),
      el('div', { class: 'stage-cols' }, [
        el(
          'ol',
          { class: 'stage-red' },
          m.red
            .filter((r) => r.stage === s.stage)
            .map((r) =>
              el('li', {}, [
                el('div', { class: 'red-top' }, [
                  el('span', { class: 'num' }, [nightClock(m, r.at)]),
                  el('b', {}, [r.tool]),
                  el('span', { class: 'tech' }, [r.technique]),
                ]),
                el('p', {}, [r.learn]),
                seenTech.has(r.technique.split('.')[0]!) ? '' : el('p', { class: 'nolog' }, ['No alert for this step']),
              ]),
            ),
        ),
        el('div', { class: 'stage-blue' }, [
          ...m.alerts
            .filter((a) => a.stage === s.stage)
            .map((a) =>
              el('div', { class: 'stage-alert' }, [
                el('div', { class: 'red-top' }, [
                  el('span', { class: 'num' }, [nightClock(m, a.at)]),
                  el('span', { class: `lvl ${level(a.level)}` }, [String(a.level)]),
                  el('b', {}, [a.description]),
                ]),
                el(
                  'dl',
                  { class: 'fields' },
                  Object.entries(a.fields).flatMap(([k, v]) => [el('dt', {}, [k]), el('dd', {}, [v])]),
                ),
                el('p', {}, [a.learn]),
              ]),
            ),
          ...props.map((p) => {
            const d = by.get(p.id);
            const ok = d ? isRight(p, d.choice) : false;
            const you = d ? (d.choice === 'timeout' ? 'too late' : d.choice === 'approve' ? 'approved' : 'rejected') : 'not reached';
            return el('div', { class: `stage-call ${ok ? 'ok' : 'bad'}` }, [
              el('b', {}, [`${ACTION_WORDS[p.action]} ${p.target}`]),
              el('p', { class: 'stage-you' }, [`You ${you}. The right call: ${p.right}.`]),
              el('p', {}, [p.why]),
            ]);
          }),
        ]),
      ]),
    ]);
  });

  const again = el('button', { class: 'btn btn-main', type: 'button' }, ['Play this night again']);
  const watch = el('button', { class: 'btn', type: 'button' }, ['Watch the duel']);
  const home = el('button', { class: 'btn btn-quiet', type: 'button' }, ['All nights']);
  again.onclick = () => exits.play(m);
  watch.onclick = () => exits.watch(m);
  home.onclick = exits.home;

  root.replaceChildren(
    el('div', { class: 'debrief' }, [
      el('header', { class: 'db-head' }, [
        el('div', {}, [
          el('p', { class: 'db-kicker' }, [`${m.company}, debrief`]),
          el('h1', { class: 'db-title' }, [headline]),
          el('p', { class: 'db-reason' }, [o.reason]),
        ]),
        el('div', { class: `grade g${o.grade}`, 'aria-label': `Grade ${o.grade}` }, [o.grade]),
      ]),
      el('div', { class: 'stats' }, [
        stat('Right calls', `${o.right} of ${o.total}`),
        stat('Threats let through', String(o.missed.length), o.missed.length ? 'bad' : ''),
        stat('Actions that hurt the business', String(o.harmful.length), o.harmful.length ? 'bad' : ''),
        stat('Asked why', String(o.askedWhy)),
      ]),
      el('section', { class: 'db-night' }, [
        el('h2', { class: 'db-h' }, ['The whole night']),
        el('p', { class: 'db-note' }, ['The red track is what NullHawk did. During the shift you saw only the two below it.']),
        tl.node,
      ]),
      el('div', { class: 'db-go' }, [again, watch, home]),
      el('h2', { class: 'db-h' }, ['Stage by stage']),
      ...stages,
    ]),
  );
  window.scrollTo(0, 0);
  sfx.stamp();
}
