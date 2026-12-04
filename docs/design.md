# Design: red AI vs blue AI, analyst in the loop

Form: **Copilot**. The player supervises a blue AI while a red AI attacks.

## The idea in one line

NullHawk (red AI) attacks a small company network. A blue AI agent watches the SIEM and proposes
actions. **The player is the SOC analyst who approves or rejects each proposal** while the attack keeps
moving. Your calls decide who wins.

## Why Copilot (and not watch-only)

- Two AIs fighting is a film. The player needs a job.
- It is the real 2026 SOC job: a human supervising an AI triage agent. Good for school (Diamond SOC),
  KPN-CERT and recruiters.
- The blue AI is sometimes wrong on purpose (false positive, too aggressive, misses a quiet step).
  Spotting that is the skill the room teaches.

## Screen

```
+---------------------------+------------------------------------------+
| TASKS (left)              | LIVE PANE (right)                         |
| 1 Meet your copilot       |  Red timeline   |  SIEM alerts (real logs)|
| 2 First contact           |  (what NullHawk |  Blue AI proposal card: |
| 3 The quiet step          |   is doing, hid- |  "Isolate WS-04? 82%"  |
| 4 Lateral move            |   den until the  |  [Approve] [Reject]    |
| 5 Exfil race              |   debrief)       |  [Ask why]             |
| 6 Debrief: replay         |  attack clock ---------------->         |
+---------------------------+------------------------------------------+
```

- During play the red side is hidden: you only see what a SOC sees. The debrief reveals the red
  timeline next to your decisions (the reveal is the reward).
- Every proposal: approve, reject, or "ask why" (the blue AI shows the log lines it used; costs time).
- The attack clock never pauses; slow calls let NullHawk get a step further.

## Where the content comes from (real, zero cost per player)

1. Run real matches in the lab: NullHawk against a small target network, Wazuh collecting the logs,
   a blue agent reading the alerts and writing proposals with its reasoning.
2. Record each run: red steps (tool output), the Wazuh alerts, the blue proposals, timestamps.
3. At each blue proposal, also record the branch: what happened when it was carried out and when not
   (re-run from a snapshot). That gives real forks, not invented ones.
4. The room replays the recording. No live LLM calls on the website.

Several matches, so every attempt is a different company and a different chain.

## Scoring

- Won: attacker stopped before the goal (domain admin / exfil).
- Grade on: correct approvals, caught blue mistakes, business impact of wrong isolations, time.
- Debrief: side-by-side timeline, your three best and worst calls, the one log line that gave it away.

## What is built

| Part | Where |
|---|---|
| Rules, grading, match validation | `src/engine.ts`, `test/matches.test.ts` |
| Two hand-written matches | `src/matches/` |
| Play, watch and debrief modes | `src/match.ts`, `src/home.ts`, `src/net.ts`, `src/timeline.ts` |
| Target network, blue copilot, recorder | `lab/` |
