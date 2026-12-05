import { el } from './dom';
import { GOALS, doneGoals } from './goals';
import { MATCHES } from './matches';
import { netMap } from './net';
import { timeline } from './timeline';
import { hostNamed, isRight, nightClock } from './engine';
import { ACTION_WORDS } from './match';
import type { Match } from './types';

/*
 * The front page: what this is in one line, then the product itself (a night frozen halfway, drawn with the same
 * map and timeline the match uses), the nights you can take, what you learn, and the lab behind it.
 */

const REPO = 'https://github.com/STongeren/ai-duel';

/** A night halfway: every beat up to `upTo` drawn, every call made the right way. */
function frozen(m: Match, upTo: number): HTMLElement {
  const map = netMap(m);
  const tl = timeline(m, { red: true, labels: false });
  for (const r of m.red.filter((x) => x.at <= upTo)) {
    tl.red(r);
    if (r.host !== 'nullhawk') map.set(r.host, 'owned');
  }
  for (const a of m.alerts.filter((x) => x.at <= upTo)) {
    tl.alert(a);
    map.set(a.agent, 'alert');
  }
  const decided = m.proposals.filter((p) => p.at + 6 <= upTo);
  for (const p of decided) {
    tl.proposal(p);
    tl.decided(p, isRight(p, p.right), false);
    if (p.right === 'approve' && p.action === 'isolate_host') {
      const h = hostNamed(m, p.target);
      if (h) map.set(h.id, 'isolated');
    }
  }
  tl.at(upTo);
  const nextP = m.proposals.find((p) => p.at > upTo - 6 && !decided.includes(p))!;
  return el('figure', { class: 'shot' }, [
    el('div', { class: 'shot-bar' }, [
      el('b', { class: 'm-clock' }, [nightClock(m, upTo)]),
      el('span', { class: 'm-co' }, [m.company]),
    ]),
    el('div', { class: 'shot-body' }, [
      map.node,
      el('div', { class: 'shot-prop' }, [
        el('div', { class: 'prop-top' }, [el('span', {}, ['Copilot proposes']), el('span', { class: 'num' }, [`${nextP.confidence}% sure`])]),
        el('p', { class: 'prop-act' }, [ACTION_WORDS[nextP.action]]),
        el('p', { class: 'prop-target num' }, [nextP.target]),
        el('p', { class: 'prop-says' }, [nextP.says]),
        el('div', { class: 'prop-go' }, [
          el('span', { class: 'btn btn-main', 'aria-hidden': 'true' }, ['Approve']),
          el('span', { class: 'btn', 'aria-hidden': 'true' }, ['Reject']),
        ]),
      ]),
    ]),
    tl.node,
    el('figcaption', { class: 'sr' }, [
      'A match in progress: the network map, the copilot proposing an action, and the night as a timeline with the attacker track on top.',
    ]),
  ]);
}

export function homeView(root: HTMLElement): void {
  const first = MATCHES[0]!;
  const done = doneGoals();
  const nights = MATCHES.map((m) => {
    const hours = `${m.clockStart.slice(0, 5)}`;
    return el('li', { class: 'night' }, [
      el('span', { class: 'num night-time' }, [hours]),
      el('div', { class: 'night-text' }, [
        el('h3', {}, [m.title]),
        el('p', { class: 'night-co' }, [m.company]),
        el('p', { class: 'night-goal' }, [`NullHawk's goal: ${m.goal.replace(/\.$/, '')}`]),
      ]),
      el('div', { class: 'night-go' }, [
        el('a', { class: 'btn btn-main', href: `#/play/${m.id}`, 'aria-label': `Take the shift: ${m.title}` }, ['Take the shift']),
        el('a', { class: 'btn btn-quiet', href: `#/watch/${m.id}`, 'aria-label': `Watch: ${m.title}` }, ['Watch']),
      ]),
    ]);
  });

  root.replaceChildren(
    el('div', { class: 'home' }, [
      el('section', { class: 'hero' }, [
        el('div', { class: 'hero-text' }, [
          el('h1', {}, ['An AI is breaking in. Another AI wants to stop it. You decide which of its calls to trust.']),
          el('p', { class: 'hero-sub' }, [
            'NullHawk, an autonomous pentest agent, works through a small company at night. A copilot reads the Wazuh alerts and proposes what to do. Nothing happens without your approval, and the copilot is wrong on purpose sometimes.',
          ]),
          el('div', { class: 'hero-go' }, [
            el('a', { class: 'btn btn-main btn-lg', href: `#/play/${first.id}` }, ['Take the night shift']),
            el('a', { class: 'btn btn-lg', href: `#/watch/${first.id}` }, ['Watch a duel']),
          ]),
        ]),
        el('a', { class: 'shot-link', href: `#/play/${first.id}`, 'aria-label': `Play this night: ${first.company}` }, [frozen(first, 92)]),
      ]),

      el('section', { class: 'band' }, [
        el('h2', { class: 'band-h' }, ['Nights']),
        el('ol', { class: 'nights' }, nights),
      ]),

      el('section', { class: 'band split' }, [
        el('div', {}, [
          el('h2', { class: 'band-h' }, ['What you learn']),
          el('p', { class: 'band-sub' }, [`${done.size} of ${GOALS.length} done. Each one ticks when you do it in a match.`]),
        ]),
        el(
          'ol',
          { class: 'goals' },
          GOALS.map((g) =>
            el('li', { class: done.has(g.id) ? 'done' : '' }, [
              el('span', { class: 'goal-box', 'aria-hidden': 'true' }),
              el('div', {}, [el('b', {}, [g.title]), el('p', {}, [g.why])]),
              el('span', { class: 'sr' }, [done.has(g.id) ? 'done' : 'not done']),
            ]),
          ),
        ),
      ]),

      el('section', { class: 'band split' }, [
        el('div', {}, [
          el('h2', { class: 'band-h' }, ['The lab behind it']),
          el('p', { class: 'band-sub' }, [
            'The three nights are written by hand from real attack chains. The lab is the pipeline for recording new ones from real runs.',
          ]),
          el('a', { class: 'link', href: `${REPO}/tree/main/lab` }, ['Lab on GitHub']),
        ]),
        el('ol', { class: 'flow' }, [
          ['NullHawk', 'attacks a deliberately vulnerable shop on your own machine'],
          ['Wazuh', 'reads the logs and raises alerts'],
          ['Copilot', 'a local model proposes one action, with evidence'],
          ['You', 'approve or reject in the terminal'],
          ['Recorder', 'turns the run into a night for this page'],
        ].map(([a, b]) => el('li', {}, [el('b', {}, [a!]), el('span', {}, [b!])]))),
      ]),

      el('footer', { class: 'foot' }, [
        el('span', {}, ['AI Duel. MIT licence. Companies and people in the nights are made up.']),
        el('a', { class: 'link', href: REPO }, ['Source']),
      ]),
    ]),
  );
}
