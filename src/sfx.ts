/*
 * Short tones made with Web Audio: no files, no looping background noise. Off until the page has been clicked
 * (browsers require that), and off for good when the player turns sound off.
 */
let ctx: AudioContext | null = null;
let on = true;
try {
  on = localStorage.getItem('duel.sound') !== 'off';
} catch {
  // Storage blocked: sound stays on and the choice is not remembered.
}

export const soundOn = (): boolean => on;
export function setSound(v: boolean): void {
  on = v;
  try {
    localStorage.setItem('duel.sound', v ? 'on' : 'off');
  } catch {
    // Storage blocked: the choice lasts until the page closes.
  }
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.05, glideTo?: number): void {
  if (!on) return;
  const nav = navigator as Navigator & { userActivation?: { hasBeenActive: boolean } };
  if (nav.userActivation?.hasBeenActive === false) return;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const sfx = {
  pin: () => tone(1400, 0, 0.06, 'triangle', 0.04),
  good: () => {
    tone(660, 0, 0.18, 'sine', 0.06);
    tone(990, 0.08, 0.26, 'sine', 0.05);
  },
  bad: () => tone(220, 0, 0.22, 'triangle', 0.05, 160),
  tick: () => tone(1800 + Math.random() * 200, 0, 0.03, 'square', 0.012),
  stamp: () => {
    tone(120, 0, 0.18, 'sine', 0.12, 60);
    tone(2400, 0, 0.05, 'triangle', 0.02);
  },
  stepDone: () => {
    tone(784, 0, 0.22, 'sine', 0.055);
    tone(1175, 0.08, 0.38, 'sine', 0.05);
  },
};
