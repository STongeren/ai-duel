import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './style.css';
import { el } from './dom';
import { homeView } from './home';
import { matchView, stopMatch } from './match';
import { MATCHES } from './matches';
import { setSound, soundOn } from './sfx';

/*
 * Three places: the front page (#/), a night you play (#/play/<id>) and a night you watch (#/watch/<id>).
 * The debrief opens in place when a night ends.
 */

const app = document.getElementById('app')!;
const sound = el('button', { class: 'btn btn-quiet', type: 'button', 'aria-pressed': String(soundOn()) }, [
  soundOn() ? 'Sound on' : 'Sound off',
]);
sound.onclick = () => {
  setSound(!soundOn());
  sound.textContent = soundOn() ? 'Sound on' : 'Sound off';
  sound.setAttribute('aria-pressed', String(soundOn()));
};
const top = el('header', { class: 'top' }, [
  el('a', { class: 'brand', href: '#/' }, ['AI Duel']),
  el('nav', { class: 'top-go' }, [
    el('a', { class: 'link', href: 'https://github.com/STongeren/ai-duel' }, ['GitHub']),
    sound,
  ]),
]);
const main = el('main', { class: 'page' });
app.append(top, main);

const go = (hash: string): void => {
  if (location.hash === hash) route();
  else location.hash = hash;
};
const exits = {
  home: () => go('#/'),
  play: (m: { id: string }) => go(`#/play/${m.id}`),
  watch: (m: { id: string }) => go(`#/watch/${m.id}`),
};

function route(): void {
  stopMatch();
  const [, mode, id] = location.hash.split('/');
  const m = MATCHES.find((x) => x.id === id);
  const inMatch = (mode === 'play' || mode === 'watch') && !!m;
  document.body.classList.toggle('in-match', inMatch);
  top.hidden = inMatch;
  if (inMatch) matchView(main, m, mode, exits);
  else homeView(main);
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();
