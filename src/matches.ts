import type { Match } from './types';

/** Every match file in ./matches, hand-written and recorded alike, earliest night first. A new JSON file is a new match. */
const files = import.meta.glob<{ default: Match }>('./matches/*.json', { eager: true });

export const MATCHES: Match[] = Object.values(files)
  .map((f) => f.default)
  .sort((a, b) => a.clockStart.localeCompare(b.clockStart) || a.id.localeCompare(b.id));
