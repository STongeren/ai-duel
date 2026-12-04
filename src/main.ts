import './style.css';
import { el } from './dom';
import { duelView } from './duel';
import { setSound, soundOn } from './sfx';

const app = document.getElementById('app')!;
const sound = el('button', { class: 'btn btn-sm', type: 'button', 'aria-pressed': String(soundOn()) }, [
  soundOn() ? 'Sound on' : 'Sound off',
]);
sound.onclick = () => {
  setSound(!soundOn());
  sound.textContent = soundOn() ? 'Sound on' : 'Sound off';
  sound.setAttribute('aria-pressed', String(soundOn()));
};
app.append(
  el('header', { class: 'top' }, [
    el('div', { class: 'brand' }, [
      el('b', {}, ['AI Duel']),
      el('span', { class: 'brand-sub' }, ['A pentest agent attacks. A SOC copilot proposes. A human decides.']),
    ]),
    el('div', { class: 'top-go' }, [sound]),
  ]),
);
const main = el('main', { class: 'page' });
app.append(main);
duelView(main);
