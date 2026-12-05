# AI Duel

**A pentest agent attacks. A SOC copilot proposes. A human decides.**

**[Play it in the browser](https://stongeren.github.io/ai-duel/)** · no install, about 3 minutes per night

[![build](https://github.com/STongeren/ai-duel/actions/workflows/pages.yml/badge.svg)](https://github.com/STongeren/ai-duel/actions/workflows/pages.yml)

AI Duel is a browser simulator for the job SOC analysts are moving into: supervising an AI. An autonomous red-team
agent (NullHawk) works through a small company network. A blue AI copilot reads the Wazuh alerts and proposes
responses. You approve or reject each one while the attack keeps moving, and the copilot is sometimes wrong on purpose.

![Watch mode at 2x: NullHawk phishes the night desk, the copilot proposes, the analyst rejects a false positive and a wrong-host isolation](docs/shots/watch.gif)

![Playing as the analyst: the copilot proposes, "Why" shows the alerts it used](docs/shots/play.png)

## Try it in two minutes

1. Open the [live page](https://stongeren.github.io/ai-duel/) and click **Watch a duel**. Both sides play out with the reasoning as captions.
2. Then **Take the night shift**. Press **Y** to approve, **N** to reject, **W** to ask the copilot why.
3. Read the debrief: the red track shows what NullHawk did while you could only see the alerts.

## What it shows

| | |
|---|---|
| **Analyst in the loop** | The copilot never acts alone. Every proposal needs Approve or Reject, under a timer. |
| **AI failure modes** | Each match hides a false positive (a scheduled backup that "looks" bad) and a hammer too big (reset all 140 passwords). The animal hospital night adds the right action on the wrong machine: the copilot maps an IP with a stale asset list. Trusting the AI blindly loses points. |
| **Real detection content** | Alerts use real Wazuh rule IDs and fields (31151, 31103, 5715, 5402, 4624/4625 via 60106/60204) plus custom `local_rules` for what the stock ruleset misses. The AWS night reads CloudTrail through Wazuh's AWS module (`data.aws.*` fields). Every red step is mapped to MITRE ATT&CK. |
| **Pressure with consequences** | Each threat you miss shrinks every later decision window by a quarter. |
| **Debrief** | Both sides stage by stage: what the attacker did, what the SIEM saw of it, and which steps left no log at all. |
| **Watch mode** | Plays a match with both sides visible and the reasoning as captions. Made for demos and recordings. |

![Watch mode: NullHawk's steps on the left, Wazuh alerts on the right](docs/shots/watch.png)

![The debrief: graded, stage by stage, both sides](docs/shots/debrief.png)

## The lab behind it

The shipped nights are written by hand from real attack chains, so every visitor gets the same night. The
[`lab/`](lab/) folder is the pipeline for recording new ones from real runs (the first full recorded run is the next
milestone):

```
NullHawk (autonomous pentest agent) ──attacks──> lab network (OWASP Juice Shop behind nginx)
                                                        │ logs
                                                        v
you <──proposes── blue copilot (lab/blue-agent) <──alerts── Wazuh
 │ y / n / why                                          
 └───────────────> recorder (lab/recorder) ──> src/matches/<run>.json ──> the web app
```

- **Blue copilot** ([`agent.py`](lab/blue-agent/agent.py)): polls the Wazuh indexer, asks a language model for one
  smallest-possible action with evidence, and asks the human in the terminal. Runs on a local model through Ollama by
  default, so nothing leaves the machine. Python standard library only.
- **Recorder** ([`record.py`](lab/recorder/record.py)): joins NullHawk's tool calls (from its Postgres), the Wazuh
  alerts and the human's decisions on one timeline, and writes a match file. The test suite validates every match.

NullHawk is my fork of [PentAGI](https://github.com/vxcontrol/pentagi) (MIT).

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # engine rules + every match file is checked
```

For the lab, see [`lab/README.md`](lab/README.md).

## Code map

| Path | What |
|---|---|
| `src/engine.ts` | The rules: windows, win/lose, grading, match validation. Pure, fully tested. |
| `src/types.ts` | The match format shared by the app and the recorder. |
| `src/home.ts` | Front page: the pitch, a night frozen halfway, the nights, what you learn. |
| `src/match.ts` | A night: play and watch mode, alerts table, copilot desk, debrief. |
| `src/net.ts`, `src/timeline.ts` | The network map and the night timeline, drawn as SVG and DOM. |
| `src/goals.ts` | The learning checklist, saved in the browser. |
| `src/matches/*.json` | One file per match. |
| `lab/` | Target network, blue copilot, recorder. |
| `docs/design.md` | Why it works the way it does. |
| `docs/LEARN.md` | A guided path through the project, for learning the concepts behind it. |

## License

MIT
