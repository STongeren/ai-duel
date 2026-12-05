import type { Host, Match } from './types';

/*
 * The company network as a drawn map: NullHawk outside, a trunk line, and each subnet with its hosts hanging off it.
 * A host shows what the analyst knows about it: an alert came in, it was taken over (only when the red side is
 * visible), or you cut it off. Isolating literally cuts its line to the trunk.
 */

const NS = 'http://www.w3.org/2000/svg';
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
};

export type HostState = 'quiet' | 'alert' | 'owned' | 'isolated';
const ORDER: HostState[] = ['quiet', 'alert', 'owned', 'isolated'];

export interface NetMap {
  node: SVGSVGElement;
  /** Move a host forward to a state; it never goes back (an isolated host stays isolated). */
  set(id: string, s: HostState): void;
  state(id: string): HostState;
}

const subnet = (h: Host): string => h.ip.split('.').slice(0, 3).join('.') || 'lab';

export function netMap(m: Match): NetMap {
  const W = 320;
  const ROW = 52;
  const groups = new Map<string, Host[]>();
  for (const h of m.hosts) groups.set(subnet(h), [...(groups.get(subnet(h)) ?? []), h]);

  const root = svg('svg', { class: 'net', role: 'img', 'aria-label': `Network of ${m.company}` });
  const lines = svg('g', { class: 'net-lines' });
  const nodes = svg('g');
  root.append(lines, nodes);

  // NullHawk, outside the network.
  const out = svg('g', { class: 'net-attacker' });
  out.append(
    svg('rect', { x: 16, y: 8, width: 132, height: 32, rx: 8 }),
    Object.assign(svg('text', { x: 30, y: 29 }), { textContent: 'NullHawk' }),
  );
  const internet = Object.assign(svg('text', { x: 160, y: 29, class: 'net-meta' }), { textContent: 'internet' });
  nodes.append(out, internet);

  const TRUNK = 40;
  let y = 64;
  let lastCy = 64;
  const states = new Map<string, HostState>();
  const parts = new Map<string, { g: SVGGElement; link: SVGLineElement; tag: SVGTextElement }>();
  for (const [net, hosts] of groups) {
    // A subnet shows as x.y.z.0/24; anything else (a cloud region) shows as it is.
    const label = /^\d+\.\d+\.\d+$/.test(net) ? `${net}.0/24` : net;
    nodes.append(Object.assign(svg('text', { x: 64, y: y + 4, class: 'net-meta' }), { textContent: label }));
    y += 12;
    for (const h of hosts) {
      const cy = y + 22;
      lastCy = cy;
      const link = svg('line', { x1: TRUNK, y1: cy, x2: 64, y2: cy, class: 'net-link' });
      lines.append(link);
      const g = svg('g', { class: 'net-host quiet' });
      const tag = Object.assign(svg('text', { x: W - 28, y: cy - 2, class: 'net-tag', 'text-anchor': 'end' }), {
        textContent: '',
      });
      g.append(
        svg('rect', { x: 64, y: y + 2, width: W - 80, height: 40, rx: 8 }),
        Object.assign(svg('text', { x: 78, y: cy - 2, class: 'net-name' }), { textContent: h.name }),
        Object.assign(svg('text', { x: 78, y: cy + 12, class: 'net-role' }), { textContent: `${h.role}  ${h.ip}` }),
        tag,
      );
      nodes.append(g);
      states.set(h.id, 'quiet');
      parts.set(h.id, { g, link, tag });
      y += ROW;
    }
    y += 8;
  }
  lines.prepend(svg('line', { x1: TRUNK, y1: 40, x2: TRUNK, y2: lastCy, class: 'net-trunk' }));
  root.setAttribute('viewBox', `0 0 ${W} ${y}`);

  const words: Record<HostState, string> = { quiet: '', alert: 'alert', owned: 'taken over', isolated: 'isolated' };
  return {
    node: root,
    state: (id) => states.get(id) ?? 'quiet',
    set(id, s) {
      const p = parts.get(id);
      const now = states.get(id) ?? 'quiet';
      if (!p || ORDER.indexOf(s) <= ORDER.indexOf(now)) return;
      states.set(id, s);
      p.g.setAttribute('class', `net-host ${s}`);
      p.tag.textContent = words[s];
      if (s === 'isolated') p.link.setAttribute('class', 'net-link cut');
    },
  };
}
