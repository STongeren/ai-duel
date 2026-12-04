import './duel.css';
import { el, norm, shield } from './dom';
import { taskList, type Tasks } from './tasks';
import { sfx } from './sfx';
import { MATCHES } from './matches';
import { beats, hostNamed, isRight, nightClock, outcome, windowFor, type Beat } from './engine';
import type { Action, Choice, Decision, DuelAlert, Match, Proposal, RedStep } from './types';

/*
 * NullHawk (red AI) attacks, a blue AI copilot proposes, you approve or reject. Tasks on the left; on the right the
 * duel, in one of three modes:
 *   play    you are the analyst. NullHawk is hidden; you see only the SIEM and the copilot's proposals.
 *   watch   both sides visible, the right calls made for you with the reason on screen: for showing it to others.
 *   debrief the whole night side by side, stage by stage, every step with its explanation: for learning.
 * Rules in engine.ts, matches in matches/*.json (hand-written, or recorded with lab/recorder).
 */

const KEY = 'duel.tasks.v1';
type Mode = 'play' | 'watch';

const ACTION_WORDS: Record<Action, string> = {
  block_ip: 'Block address',
  disable_account: 'Disable account',
  isolate_host: 'Isolate host',
  kill_session: 'End session and lock account',
  reset_all_passwords: 'Reset all passwords',
  shutdown_host: 'Shut down',
};

function load(): Set<number> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : []);
  } catch {
    return new Set();
  }
}
function save(s: Set<number>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...s]));
  } catch {
    // Private window: the room works, it only forgets.
  }
}

const reduced = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export function duelView(root: HTMLElement): void {
  const done = load();
  const seen = new Set<string>();
  const pane = el('aside', { class: 'duel-pane', 'aria-label': 'The duel' });
  let R: Tasks | null = null;
  let timer = 0;
  /** Bumped by every stop(): a debrief still waiting from an old match checks it and stays away. */
  let run = 0;
  let later = 0;
  let keys: ((e: KeyboardEvent) => void) | null = null;

  // ------------------------------------------------------------------ the tasks
  const term = (s: string): HTMLElement => el('b', { class: 'gr-term' }, [s]);
  const para = (...parts: (Node | string)[]): HTMLElement => el('p', {}, parts);
  const doLines: { node: HTMLElement; ok: () => boolean; task: number; finishes: boolean }[] = [];
  /** A "do this" line that ticks itself; it finishes its task unless the task also has a question. */
  const doLine = (task: number, text: string, ok: () => boolean, finishes = true): HTMLElement => {
    const node = el('div', { class: 'gr-do' }, [el('span', { class: 'gr-do-box' }), el('span', {}, [text])]);
    doLines.push({ node, ok, task, finishes });
    return node;
  };
  const tell = (what: string): void => {
    seen.add(what);
    for (const d of doLines) {
      const ok = d.ok() || done.has(d.task);
      d.node.classList.toggle('ok', ok);
      if (ok && d.finishes) finish(d.task);
    }
  };
  function finish(i: number): void {
    if (!R || R.isDone(i)) return;
    done.add(i);
    save(done);
    R.done(i);
    // Open the next task without moving the page: the duel on the right must stay where the eye is.
    const box = document.scrollingElement;
    const y = box?.scrollTop ?? 0;
    if (i + 1 < tasks.length && !R.isDone(i + 1)) R.open(i + 1);
    if (box) box.scrollTop = y;
  }
  const ask = (i: number, q: string, right: (v: string) => boolean, hint: string, placeholder: string): HTMLElement => {
    const input = el('input', { class: 'gr-input', type: 'text', placeholder, autocomplete: 'off', 'aria-label': q }) as HTMLInputElement;
    const say = el('p', { class: 'gr-say', role: 'status' });
    const form = el('form', { class: 'gr-ask' }, [
      el('label', { class: 'gr-q' }, [q]),
      el('div', { class: 'gr-ask-row' }, [input, el('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, ['Check'])]),
      say,
    ]) as HTMLFormElement;
    form.onsubmit = (e) => {
      e.preventDefault();
      if (right(input.value)) {
        say.textContent = 'Right.';
        say.className = 'gr-say ok';
        finish(i);
      } else {
        say.textContent = input.value.trim() ? `Not yet. ${hint}` : hint;
        say.className = 'gr-say bad';
      }
    };
    return form;
  };

  const tasks = [
    {
      title: 'Two AIs and you',
      body: [
        para(
          'On the right, two AIs fight over one small company network. ',
          term('NullHawk'),
          ' is an autonomous pentest agent: it picks its own tools and steps, like a red team would. The ',
          term('blue copilot'),
          ' reads the alerts in the ',
          term('SIEM'),
          ' (here Wazuh) and proposes what to do about them.',
        ),
        para(
          'You are the analyst between them. The copilot may not act on its own: every proposal needs your ',
          term('Approve'),
          ' or ',
          term('Reject'),
          '. The attack does not wait while you think.',
        ),
        doLine(0, 'Pick a match and press "Play as the analyst".', () => seen.has('started')),
      ],
    },
    {
      title: 'Read before you trust',
      body: [
        para(
          'A confidence of 90% is the copilot being sure, not being right. Every proposal rests on ',
          term('evidence'),
          ': the alerts it read. "Why?" shows them, with the raw log line under each.',
        ),
        para('Asking costs nothing but time, and the clock keeps running. That trade is the job.'),
        doLine(1, 'Press "Why?" on a proposal and read its evidence.', () => seen.has('why')),
      ],
    },
    {
      title: 'The copilot can be wrong',
      body: [
        para(
          'An AI that matches patterns makes the mistakes of a pattern matcher. A login at night after an attack "looks" bad, even when it is the backup server doing its job. That is a ',
          term('false positive'),
          ': the alarm is real, the threat is not.',
        ),
        para('The fields decide: where did it come from, how, and is there a change ticket?'),
        doLine(2, 'Reject a proposal that is a false positive.', () => seen.has('fp')),
      ],
    },
    {
      title: 'Too big a hammer',
      body: [
        para(
          'Some proposals are aimed at the right problem with the wrong size. Resetting every password or shutting down every server does stop the attacker, and the company with it. The ',
          term('blast radius'),
          ' of a response matters as much as its aim.',
        ),
        para('Cut where the attack is: one account, one host, one path.'),
        doLine(3, 'Reject a proposal that is far bigger than the threat.', () => seen.has('big')),
      ],
    },
    {
      title: 'Stop NullHawk',
      body: [
        para(
          'Each threat you let through gives NullHawk a head start: every later proposal gives you a quarter less time. Let more than one through, or miss the last stand, and it reaches its goal.',
        ),
        doLine(4, 'Win a match.', () => seen.has('won')),
      ],
    },
    {
      title: 'See the other side',
      body: [
        para(
          'After the match, the ',
          term('debrief'),
          ' puts both sides next to each other: what NullHawk did, what your SIEM saw of it, and what you decided. Some steps leave no log at all. Those are the ones to remember.',
        ),
        doLine(5, 'Open the debrief after a match.', () => seen.has('debrief'), false),
        ask(
            5,
            'Which Windows event ID means "an account was successfully logged on"?',
            (v) => norm(v) === '4624',
            'Open a Windows logon success in the SIEM feed or the debrief: the eventID field.',
            'four digits',
        ),
      ],
    },
    {
      title: 'Show it to someone',
      body: [
        para(
          term('Watch the duel'),
          ' plays a match with both sides visible and the right calls made for you, each with its reason in a caption. Use it to show the room to others, or to record it.',
        ),
        doLine(6, 'Play a match in "Watch the duel".', () => seen.has('watched')),
      ],
    },
  ];

  // ------------------------------------------------------------------ the pane
  function lobby(): void {
    stop();
    pane.className = 'duel-pane';
    const cards = MATCHES.map((m) => {
      const play = el('button', { class: 'btn btn-primary btn-sm', type: 'button' }, ['Play as the analyst']);
      const watch = el('button', { class: 'btn btn-sm', type: 'button' }, ['Watch the duel']);
      play.onclick = () => start(m, 'play');
      watch.onclick = () => start(m, 'watch');
      return el('article', { class: 'duel-card' }, [
        el('div', { class: 'duel-card-top' }, [
          el('span', { class: 'duel-co' }, [m.company]),
          el('span', { class: `duel-src ${m.source}` }, [m.source === 'lab' ? 'Recorded in the lab' : 'Written from a real attack chain']),
        ]),
        el('h3', { class: 'duel-card-t' }, [m.title]),
        el('p', { class: 'muted duel-card-s' }, [m.story]),
        el('p', { class: 'duel-goal' }, [el('b', {}, ['NullHawk wants to: ']), m.goal]),
        el('div', { class: 'duel-card-go' }, [play, watch]),
      ]);
    });
    pane.replaceChildren(
      el('div', { class: 'duel-lobby' }, [
        el('div', { class: 'duel-vs', 'aria-hidden': 'true' }, [
          el('span', { class: 'duel-side red' }, ['NullHawk']),
          el('span', { class: 'duel-vs-x' }, ['vs']),
          el('span', { class: 'duel-side blue' }, ['Blue copilot']),
        ]),
        el('p', { class: 'muted duel-lobby-t' }, ['Pick a night. Every match is a different company and a different chain.']),
        ...cards,
      ]),
    );
  }

  function stop(): void {
    window.clearInterval(timer);
    window.clearTimeout(later);
    timer = 0;
    later = 0;
    run++;
    if (keys) document.removeEventListener('keydown', keys);
    keys = null;
  }

  function start(m: Match, mode: Mode): void {
    stop();
    sfx.stepDone();
    tell(mode === 'play' ? 'started' : 'watching');
    live(m, mode);
  }

  /** One match running in the pane. */
  function live(m: Match, mode: Mode) {
    const all = beats(m);
    let t = 0;
    let next = 0;
    let speed = 1;
    let paused = false;
    const decisions: Decision[] = [];
    let open: { p: Proposal; since: number; window: number; why: boolean; card: HTMLElement; bar: HTMLElement; left: HTMLElement; autoAt: number } | null = null;
    const hostState = new Map<string, string>();

    // head
    const clock = el('b', { class: 'duel-clock' }, [nightClock(m, 0)]);
    const pauseBtn = el('button', { class: 'btn btn-sm', type: 'button' }, ['Pause']);
    const speedBtn = el('button', { class: 'btn btn-sm', type: 'button' }, ['Speed 1x']);
    const quit = el('button', { class: 'btn btn-sm', type: 'button' }, ['Leave']);
    pauseBtn.onclick = () => {
      paused = !paused;
      pauseBtn.textContent = paused ? 'Resume' : 'Pause';
    };
    speedBtn.onclick = () => {
      speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1;
      speedBtn.textContent = `Speed ${speed}x`;
    };
    quit.onclick = lobby;
    const head = el('div', { class: 'duel-head' }, [
      clock,
      el('span', { class: 'duel-title' }, [m.company]),
      el('span', { class: `duel-mode ${mode}` }, [mode === 'play' ? 'You are the analyst' : 'Watching']),
      el('span', { class: 'duel-head-go' }, mode === 'watch' ? [pauseBtn, speedBtn, quit] : [quit]),
    ]);
    const caption = el('div', { class: 'duel-caption', role: 'status' }, [
      mode === 'play' ? 'Night shift. The SIEM is quiet. For now.' : `${m.company}: ${m.story}`,
    ]);

    // network
    const hostChips = new Map<string, HTMLElement>();
    const net = el(
      'div',
      { class: 'duel-net' },
      m.hosts.map((h) => {
        const c = el('div', { class: 'duel-host' }, [
          el('b', {}, [h.name]),
          el('span', {}, [h.role]),
          el('span', { class: 'duel-host-ip' }, [h.ip]),
        ]);
        hostChips.set(h.id, c);
        return c;
      }),
    );
    const setHost = (id: string, s: string): void => {
      const order = ['', 'alert', 'owned', 'isolated'];
      const now = hostState.get(id) ?? '';
      if (order.indexOf(s) <= order.indexOf(now)) return;
      hostState.set(id, s);
      const c = hostChips.get(id);
      if (c) c.className = `duel-host ${s}`;
    };

    // feeds
    const redFeed = el('div', { class: 'duel-feed red' });
    const siem = el('div', { class: 'duel-feed siem' });
    const redCol =
      mode === 'watch'
        ? el('section', { class: 'duel-col' }, [el('h4', { class: 'duel-col-h red' }, ['NullHawk']), redFeed])
        : el('section', { class: 'duel-col fog' }, [
            el('h4', { class: 'duel-col-h red' }, ['NullHawk']),
            el('p', { class: 'duel-fog' }, ['Hidden. You see only what your SIEM sees. The debrief shows the rest.']),
          ]);
    const copilot = el('div', { class: 'duel-copilot', 'aria-live': 'polite' }, [
      el('p', { class: 'muted duel-idle' }, ['The copilot is reading the alerts. No proposal yet.']),
    ]);
    const body = el('div', { class: `duel-body ${mode}` }, [
      redCol,
      el('section', { class: 'duel-col' }, [el('h4', { class: 'duel-col-h' }, ['SIEM: Wazuh alerts']), siem]),
    ]);
    pane.className = 'duel-pane running';
    pane.replaceChildren(head, caption, net, body, copilot);

    const host = (id: string): string => m.hosts.find((h) => h.id === id)?.name ?? (id === 'nullhawk' ? 'NullHawk' : id);
    const push = (feed: HTMLElement, row: HTMLElement): void => {
      feed.prepend(row);
      if (!reduced()) row.classList.add('in');
    };

    function showRed(r: RedStep): void {
      if (mode !== 'watch') return;
      push(
        redFeed,
        el('div', { class: 'duel-row red' }, [
          el('div', { class: 'duel-row-top' }, [
            el('span', { class: 'duel-time' }, [nightClock(m, r.at)]),
            el('b', {}, [r.tool]),
            el('span', { class: 'duel-chip' }, [r.technique]),
            el('span', { class: 'duel-on' }, [host(r.host)]),
          ]),
          el('p', { class: 'duel-cmd' }, [r.cmd]),
          el('p', { class: 'duel-out' }, [r.out]),
        ]),
      );
      if (r.host !== 'nullhawk') setHost(r.host, 'owned');
      caption.textContent = `NullHawk: ${r.learn}`;
    }

    function alertRow(a: DuelAlert, small = false): HTMLElement {
      const more = el('div', { class: 'duel-more' }, [
        el('pre', { class: 'duel-log' }, [a.log]),
        el(
          'dl',
          { class: 'duel-fields' },
          Object.entries(a.fields).flatMap(([k, v]) => [el('dt', {}, [k]), el('dd', {}, [v])]),
        ),
        el('p', { class: 'duel-learn' }, [a.learn]),
      ]);
      more.hidden = true;
      const top = el('button', { class: 'duel-row-top as-btn', type: 'button', 'aria-expanded': 'false' }, [
        el('span', { class: 'duel-time' }, [nightClock(m, a.at)]),
        el('span', { class: `duel-lvl l${a.level >= 12 ? 'hi' : a.level >= 7 ? 'mid' : 'lo'}` }, [String(a.level)]),
        el('span', { class: 'duel-rule' }, [`${a.ruleId}${a.local ? ' local' : ''}`]),
        el('span', { class: 'duel-desc' }, [a.description]),
        el('span', { class: 'duel-on' }, [host(a.agent)]),
      ]);
      top.onclick = () => {
        more.hidden = !more.hidden;
        top.setAttribute('aria-expanded', String(!more.hidden));
        if (!more.hidden && a.ruleId === 60106) seen.add('saw4624');
      };
      if (small) more.hidden = false;
      return el('div', { class: 'duel-row alert' }, [top, more]);
    }
    function showAlert(a: DuelAlert): void {
      push(siem, alertRow(a));
      setHost(a.agent, 'alert');
      if (a.level >= 10) sfx.tick();
    }

    function showProposal(p: Proposal): void {
      const w = windowFor(m, p, decisions);
      const bar = el('i');
      const left = el('span', { class: 'duel-left', 'aria-label': 'seconds left' }, [`${w} s`]);
      const approve = el('button', { class: 'btn btn-primary duel-yes', type: 'button' }, ['Approve']);
      const reject = el('button', { class: 'btn duel-no', type: 'button' }, ['Reject']);
      const why = el('button', { class: 'btn btn-sm duel-why', type: 'button' }, ['Why?']);
      const evidence = el('div', { class: 'duel-evidence' });
      evidence.hidden = true;
      const card = el('div', { class: 'duel-prop' }, [
        el('div', { class: 'duel-prop-top' }, [
          el('span', { class: 'duel-mark', 'aria-hidden': 'true' }, [shield(16)]),
          el('b', {}, ['Copilot proposes']),
          el('span', { class: 'duel-conf' }, [`${p.confidence}% sure`]),
          left,
        ]),
        el('p', { class: 'duel-act' }, [el('b', {}, [ACTION_WORDS[p.action]]), ': ', p.target]),
        el('p', { class: 'duel-says' }, [p.says]),
        el('div', { class: 'duel-timer', 'aria-hidden': 'true' }, [bar]),
        el('div', { class: 'duel-prop-go' }, mode === 'play' ? [approve, reject, why] : []),
        mode === 'play' ? el('p', { class: 'duel-keys muted' }, ['Keys: Y approve, N reject, W why']) : '',
        evidence,
      ]);
      why.onclick = () => {
        if (!open) return;
        open.why = true;
        evidence.hidden = false;
        evidence.replaceChildren(
          el('p', { class: 'duel-ev-h' }, ['What it read:']),
          ...p.evidence.map((id) => alertRow(m.alerts.find((a) => a.id === id)!, true)),
        );
        why.setAttribute('disabled', '');
        tell('why');
      };
      approve.onclick = () => decide('approve');
      reject.onclick = () => decide('reject');
      copilot.replaceChildren(card);
      if (!reduced()) card.classList.add('in');
      sfx.pin();
      open = { p, since: t, window: w, why: false, card, bar, left, autoAt: t + Math.min(4, w - 2) };
      // Keyboard users land on the decision, without the page jumping.
      if (mode === 'play') approve.focus({ preventScroll: true });
      if (mode === 'watch') caption.textContent = `Copilot: ${p.says}`;
    }

    function decide(c: Choice): void {
      if (!open) return;
      const { p, since, why, card } = open;
      open = null;
      decisions.push({ id: p.id, choice: c, askedWhy: why, took: Math.round(t - since) });
      const ok = isRight(p, c);
      if (ok) sfx.good();
      else sfx.bad();
      if (c === 'approve' && (p.action === 'isolate_host' || p.action === 'shutdown_host')) {
        const h = hostNamed(m, p.target);
        if (h) setHost(h.id, 'isolated');
      }
      // Only your own calls count for the tasks; in watch mode the room makes them for you.
      if (mode === 'play' && c === 'reject' && p.kind === 'false_positive') tell('fp');
      if (mode === 'play' && c === 'reject' && p.kind === 'too_big') tell('big');
      const verdict = c === 'timeout' ? 'Too late: it counts as a reject.' : ok ? 'Right call.' : 'Wrong call.';
      card.querySelector('.duel-prop-go')?.replaceChildren(
        el('div', { class: `duel-verdict ${ok ? 'ok' : 'bad'}` }, [
          el('b', {}, [mode === 'watch' ? `Analyst: ${c === 'approve' ? 'approve' : 'reject'}.` : verdict]),
          ' ',
          p.why,
          !ok && p.impact && c === 'approve' ? el('span', { class: 'duel-impact' }, [` Cost: ${p.impact}`]) : '',
        ]),
      );
      card.classList.add('decided');
      card.querySelector('.duel-keys')?.remove();
      if (mode === 'watch') caption.textContent = `Analyst ${c === 'approve' ? 'approves' : 'rejects'}: ${p.why}`;
    }

    function end(): void {
      window.clearInterval(timer);
      timer = 0;
      const o = outcome(m, decisions);
      if (mode === 'play' && o.won) tell('won');
      if (mode === 'watch') tell('watched');
      const mine = run;
      later = window.setTimeout(() => {
        if (mine === run) debrief(m, mode, decisions);
      }, mode === 'watch' ? 2200 : 1200);
    }

    if (mode === 'play') {
      keys = (e: KeyboardEvent): void => {
        if (!open || e.ctrlKey || e.metaKey || e.altKey) return;
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        const k = e.key.toLowerCase();
        if (k === 'y') decide('approve');
        else if (k === 'n') decide('reject');
        else if (k === 'w') open.card.querySelector<HTMLButtonElement>('.duel-why:not([disabled])')?.click();
        else return;
        e.preventDefault();
      };
      document.addEventListener('keydown', keys);
    }

    const tick = (): void => {
      if (paused) return;
      const dt = 0.1 * speed;
      t += dt;
      clock.textContent = nightClock(m, t);
      while (next < all.length && all[next]!.at <= t && !(all[next]!.kind === 'proposal' && open)) {
        const b: Beat = all[next++]!;
        if (b.kind === 'red') showRed(m.red.find((r) => r.id === b.id)!);
        else if (b.kind === 'alert') showAlert(m.alerts.find((a) => a.id === b.id)!);
        else showProposal(m.proposals.find((p) => p.id === b.id)!);
      }
      if (open) {
        const left = open.since + open.window - t;
        open.bar.style.width = `${Math.max(0, (left / open.window) * 100)}%`;
        open.bar.parentElement!.classList.toggle('low', left < 5);
        open.left.textContent = `${Math.max(0, Math.ceil(left))} s`;
        if (mode === 'watch' && t >= open.autoAt) decide(open.p.right);
        else if (left <= 0) decide('timeout');
      }
      if (next >= all.length && !open) end();
    };
    timer = window.setInterval(tick, 100);
  }

  function debrief(m: Match, mode: Mode, ds: Decision[]): void {
    stop();
    tell('debrief');
    const o = outcome(m, ds);
    const by = new Map(ds.map((d) => [d.id, d]));
    const stamp = el('div', { class: `duel-stamp g${o.grade}` }, [o.grade]);
    const stages = m.stages.map((s) => {
      const props = m.proposals.filter((p) => p.stage === s.stage);
      const threat = props.find((p) => p.kind === 'threat' || p.kind === 'final');
      const stopped = threat ? isRight(threat, by.get(threat.id)?.choice ?? 'timeout') : true;
      return el('section', { class: `duel-stage ${stopped ? 'stopped' : 'through'}` }, [
        el('h4', { class: 'duel-stage-h' }, [
          el('span', { class: 'duel-stage-n' }, [String(s.stage)]),
          s.name,
          el('span', { class: 'duel-stage-r' }, [stopped ? s.contained : s.missed]),
        ]),
        el('div', { class: 'duel-stage-cols' }, [
          el(
            'div',
            { class: 'duel-stage-col red' },
            m.red
              .filter((r) => r.stage === s.stage)
              .map((r) =>
                el('div', { class: 'duel-db-row' }, [
                  el('div', { class: 'duel-row-top' }, [
                    el('span', { class: 'duel-time' }, [nightClock(m, r.at)]),
                    el('b', {}, [r.tool]),
                    el('span', { class: 'duel-chip' }, [r.technique]),
                  ]),
                  el('p', { class: 'duel-cmd' }, [r.cmd]),
                  el('p', { class: 'duel-learn' }, [r.learn]),
                  m.alerts.some((a) => a.stage === s.stage && !!a.technique && a.technique.split('.')[0] === r.technique.split('.')[0])
                    ? el('span')
                    : el('p', { class: 'duel-nolog' }, ['No alert for this step.']),
                ]),
              ),
          ),
          el('div', { class: 'duel-stage-col blue' }, [
            ...m.alerts.filter((a) => a.stage === s.stage).map((a) => alertRowStatic(m, a)),
            ...props.map((p) => {
              const d = by.get(p.id);
              const ok = d ? isRight(p, d.choice) : false;
              return el('div', { class: `duel-db-prop ${ok ? 'ok' : 'bad'}` }, [
                el('b', {}, [`${ACTION_WORDS[p.action]}: ${p.target}`]),
                el('span', { class: 'duel-db-you' }, [
                  ` You: ${d ? (d.choice === 'timeout' ? 'too late' : d.choice) : 'never saw it'}. Right: ${p.right}.`,
                ]),
                el('p', {}, [p.why]),
              ]);
            }),
          ]),
        ]),
      ]);
    });
    const again = el('button', { class: 'btn btn-primary btn-sm', type: 'button' }, ['Play again']);
    const watch = el('button', { class: 'btn btn-sm', type: 'button' }, ['Watch the duel']);
    const back = el('button', { class: 'btn btn-sm', type: 'button' }, ['Other matches']);
    again.onclick = () => start(m, 'play');
    watch.onclick = () => start(m, 'watch');
    back.onclick = lobby;
    pane.className = 'duel-pane debrief';
    pane.replaceChildren(
      el('div', { class: 'duel-db-head' }, [
        stamp,
        el('div', {}, [
          el('div', { class: 'kicker' }, [mode === 'watch' ? 'Debrief of the duel' : o.won ? 'NullHawk stopped' : 'NullHawk got through']),
          el('h3', { class: 'duel-db-t' }, [o.reason]),
          el('p', { class: 'muted duel-db-s' }, [
            `${o.right} of ${o.total} calls right. ${o.missed.length} threats let through, ${o.harmful.length} actions that hurt the business, asked why ${o.askedWhy} times.`,
          ]),
          el('div', { class: 'duel-db-go' }, [again, watch, back]),
        ]),
      ]),
      el('div', { class: 'duel-db-legend' }, [
        el('span', { class: 'red' }, ['What NullHawk did']),
        el('span', { class: 'blue' }, ['What the SIEM saw, and what you decided']),
      ]),
      ...stages,
    );
    window.setTimeout(() => {
      sfx.stamp();
      if (!reduced()) stamp.classList.add('in');
    }, 250);
  }

  function alertRowStatic(m: Match, a: DuelAlert): HTMLElement {
    return el('div', { class: 'duel-db-alert' }, [
      el('div', { class: 'duel-row-top' }, [
        el('span', { class: 'duel-time' }, [nightClock(m, a.at)]),
        el('span', { class: `duel-lvl l${a.level >= 12 ? 'hi' : a.level >= 7 ? 'mid' : 'lo'}` }, [String(a.level)]),
        el('span', { class: 'duel-rule' }, [String(a.ruleId)]),
        el('span', { class: 'duel-desc' }, [a.description]),
      ]),
      el(
        'dl',
        { class: 'duel-fields' },
        Object.entries(a.fields).flatMap(([k, v]) => [el('dt', {}, [k]), el('dd', {}, [v])]),
      ),
      el('p', { class: 'duel-learn' }, [a.learn]),
    ]);
  }

  // ------------------------------------------------------------------ mount
  R = taskList({
    kicker: 'Analyst in the loop',
    title: 'Red AI vs blue AI',
    sub: 'NullHawk attacks, a blue copilot proposes, you decide. Seven short tasks.',
    tasks,
    done: [...done],
  });
  for (const d of doLines) d.node.classList.toggle('ok', done.has(d.task));
  lobby();
  root.append(el('div', { class: 'layout' }, [R.node, pane]));
}
