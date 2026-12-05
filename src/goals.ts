/*
 * Eight things to learn, each ticked by something you do in a match, never by reading. Kept in localStorage; a
 * private window simply forgets.
 */

export interface Goal {
  id: string;
  title: string;
  /** One line: why it matters. */
  why: string;
}

export const GOALS: Goal[] = [
  { id: 'started', title: 'Take a night shift', why: 'You see only what Wazuh sees; NullHawk stays hidden' },
  { id: 'why', title: 'Ask the copilot why', why: 'Its confidence is a feeling, its evidence is the alerts' },
  { id: 'fp', title: 'Reject a false positive', why: 'A real alarm about a harmless thing, like the nightly backup' },
  { id: 'big', title: 'Reject a hammer too big', why: 'Stopping the company is not stopping the attack' },
  { id: 'wrong', title: 'Catch the wrong host', why: 'Addresses move; the computer field in the event does not' },
  { id: 'won', title: 'Stop NullHawk', why: 'Every threat you miss takes a quarter off your later decisions' },
  { id: 'debrief', title: 'Read the debrief', why: 'Some attacker steps leave no log at all' },
  { id: 'watched', title: 'Watch a duel', why: 'Both sides at once, with the reasoning spelled out' },
];

const KEY = 'duel.goals.v2';

export function doneGoals(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/** Tick a goal; true when it was new. */
export function tick(id: string): boolean {
  const s = doneGoals();
  if (s.has(id) || !GOALS.some((g) => g.id === id)) return false;
  s.add(id);
  try {
    localStorage.setItem(KEY, JSON.stringify([...s]));
  } catch {
    // Private window: the goal counts for this visit only.
  }
  return true;
}

export const nextGoal = (): Goal | undefined => {
  const s = doneGoals();
  return GOALS.find((g) => !s.has(g.id));
};
