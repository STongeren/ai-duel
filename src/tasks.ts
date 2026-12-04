import { el } from './dom';
import { sfx } from './sfx';

/*
 * The task list on the left: numbered rows, one open at a time, a progress bar on top. Most of it stays folded, so
 * the next thing to do is on screen without scrolling.
 */
export interface Task {
  title: string;
  body: Node[];
}
export interface Tasks {
  node: HTMLElement;
  open(i: number | null): void;
  done(i: number): void;
  isDone(i: number): boolean;
}

export function taskList(o: { kicker: string; title: string; sub: string; tasks: Task[]; done: number[] }): Tasks {
  const finished = new Set(o.done);
  const bar = el('div', { class: 'seg', 'aria-hidden': 'true' }, o.tasks.map(() => el('i')));
  const count = el('span', { class: 'count' });
  let current: number | null = null;
  const rows = o.tasks.map((t, i) => {
    const head = el('button', { class: 'task-head', type: 'button', 'aria-expanded': 'false' }, [
      el('span', { class: 'task-num' }),
      el('span', { class: 'task-title' }, [t.title]),
      el('span', { class: 'task-state' }),
    ]);
    const body = el('div', { class: 'task-body' }, t.body);
    head.onclick = () => open(current === i ? null : i);
    return { box: el('div', { class: 'task' }, [el('h2', { class: 'task-h' }, [head]), body]), head, body };
  });
  const firstOpen = (): number => o.tasks.findIndex((_, k) => !finished.has(k));
  const paint = (): void => {
    rows.forEach((r, i) => {
      const isDone = finished.has(i);
      const isOpen = current === i;
      const next = !isDone && !isOpen && i === firstOpen();
      r.box.className = `task${isDone ? ' done' : ''}${isOpen ? ' open' : ''}${next ? ' up-next' : ''}`;
      r.head.setAttribute('aria-expanded', String(isOpen));
      r.body.hidden = !isOpen;
      r.head.querySelector('.task-num')!.textContent = isDone ? '\u2713' : String(i + 1);
      const st = r.head.querySelector('.task-state')!;
      st.textContent = isDone ? 'Done' : isOpen ? 'In progress' : next ? 'Up next' : '';
      bar.children[i]!.className = isDone ? 'done' : isOpen ? 'cur' : '';
    });
    count.textContent = `${finished.size}/${rows.length}`;
  };
  function open(i: number | null): void {
    current = i;
    paint();
  }
  current = Math.max(0, firstOpen());
  paint();
  const node = el('div', { class: 'tasks' }, [
    el('header', { class: 'tasks-head' }, [
      el('div', { class: 'kicker' }, [o.kicker]),
      el('h1', { class: 'tasks-title' }, [o.title]),
      el('p', { class: 'muted tasks-sub' }, [o.sub]),
      el('div', { class: 'progress' }, [bar, count]),
    ]),
    ...rows.map((r) => r.box),
  ]);
  return {
    node,
    open,
    done(i) {
      if (finished.has(i)) return;
      finished.add(i);
      paint();
      const num = rows[i]!.head.querySelector<HTMLElement>('.task-num')!;
      num.classList.remove('pop');
      void num.offsetWidth;
      num.classList.add('pop');
      sfx.stepDone();
    },
    isDone: (i) => finished.has(i),
  };
}
