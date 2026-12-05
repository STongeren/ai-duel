# Design: red AI vs blue AI, analyst in the loop

Form: **Copilot**. The player supervises a blue AI while a red AI attacks.

## The idea in one line

NullHawk (red AI) attacks a small company network. A blue AI agent watches the SIEM and proposes
actions. **The player is the SOC analyst who approves or rejects each proposal** while the attack keeps
moving. Your calls decide who wins.

## Why Copilot (and not watch-only)

- Two AIs fighting is a film. The player needs a job.
- It is where SOC work is going: a human supervising an AI triage agent, not replacing it.
- The blue AI is wrong on purpose in three ways: a false positive (a harmless scheduled job that looks bad), a
  response too big for the threat (reset every password, shut down every server), and the right action on the
  wrong machine (an IP looked up in a stale asset list). Spotting that is the skill.

## Screen

```
+--------------+-------------------------------+---------------+
| Network map  | Wazuh alerts (table, raw log, | Copilot desk  |
| (hosts light | fields, what it means)        | Approve  Y    |
|  up, isolate |                               | Reject   N    |
|  cuts link)  |                               | Why      W    |
|              |                               | Your calls    |
+--------------+-------------------------------+---------------+
| The night: NullHawk / Wazuh / your calls on one timeline     |
+--------------------------------------------------------------+
```

- During play the red side is hidden: you only see what a SOC sees. The debrief reveals NullHawk's track above
  your alerts and calls (the reveal is the reward), and marks the attacker steps that left no log at all.
- Every proposal has a window. No answer counts as a reject. Each threat you let through shortens every later
  window by a quarter, so mistakes compound the way alert fatigue does.
- Watch mode plays the right calls with the reasoning as captions, for demos.

## Where the content comes from

The shipped nights are written by hand from real attack chains, with stock Wazuh rule IDs where the stock
ruleset covers the step and custom `local_rules` (1005xx) where it does not. The test suite validates every
night: evidence must exist before a proposal uses it, windows may not overlap, the final call comes last.

The `lab/` folder is the pipeline for recorded nights: NullHawk attacks OWASP Juice Shop behind nginx, Wazuh reads
the logs, the blue agent proposes in a terminal, and the recorder joins the three into a night file. Recording a
full run is the next milestone; no recorded night is published yet.

The website never calls a model. Every night is a file, so every visitor gets the same, reviewable content.

## Scoring

- Won: final proposal approved, and at most one threat let through before it.
- Grade S to D from right calls, threats missed and business harm from approving the wrong actions.
- Debrief: the whole night as a timeline with the red track, four numbers, and every stage side by side.

## Not built yet

- Recorded nights from the lab (see above).
- Branches: re-running a recorded night from a snapshot to show what really happens when a call goes the other way.

## What is built

| Part | Where |
|---|---|
| Rules, grading, match validation | `src/engine.ts`, `test/matches.test.ts` |
| Four hand-written nights (web shop, Active Directory, hospital, AWS) | `src/matches/` |
| Play, watch and debrief modes | `src/match.ts`, `src/home.ts`, `src/net.ts`, `src/timeline.ts` |
| Target network, blue copilot, recorder | `lab/` |
