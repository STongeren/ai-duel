# Learning path

Eleven short steps, from "what is a SIEM" to recording your own match. Each step: the idea, a picture to hold it by,
where to see it in this project, and one small question. Answers are folded away: try first.

---

## 1. The SIEM is the night guard's camera wall

Every system writes a diary (logs). A SIEM collects all diaries in one place and has rules that shout when a line
looks wrong. Wazuh is the SIEM here. The guard does not watch every camera; the rules point at one.

**See it:** play a match, look at the alerts table in the middle; open a row to see the raw log line and fields.

**Question:** where does an alert come from: a person, a rule, or the attacker?

<details><summary>Answer</summary>A rule. A rule read a log line and decided it matched what it was written for.</details>

---

## 2. Rule ID and level

Each Wazuh rule has a number (its ID) and a level from 0 to 15: how loud it is. Level 3 is a whisper ("someone
logged in"), level 12 is a siren. Rules with IDs from 100000 are written by the SOC itself (`local_rules.xml`).

**See it:** the coloured number in each alert row is the level, the number after it is the rule ID.

**Question:** rule 5715 "sshd: authentication success" is level 3. Why can a level-3 alert still be the most
important one of the night?

<details><summary>Answer</summary>Because the context makes it loud: the right password, from the wrong place, at the wrong time. In the web shop match, the 5715 for 'deploy' from a hosting address is the attacker logging in.</details>

---

## 3. Read the raw line, not the title

The title is the rule's opinion. The raw log line (`full_log`) and its fields are the evidence. Like a referee
watching the replay instead of trusting the crowd.

**See it:** click any alert row: the raw line, then the fields that matter.

**Question:** two alerts in the web shop match have the same rule (5715). Which field tells them apart?

<details><summary>Answer</summary>The source address (data.srcip): 198.51.100.23 is outside, 10.20.1.40 is the company's own backup server.</details>

---

## 4. True positive, false positive

A smoke alarm that goes off for a fire: true positive. One that goes off for toast: false positive. The alarm worked
both times; only one needed the fire brigade.

**See it:** the copilot's proposal to disable "backup" in the web shop match.

**Question:** what is the cost of approving a false positive?

<details><summary>Answer</summary>You break something that worked (tonight's backup), and you spend time and trust on nothing. The debrief calls it "actions that hurt the business".</details>

---

## 5. Blast radius

A doctor removes the splinter, not the hand. Response actions have a size: one account, one host, one address, or
the whole company. Pick the smallest one that stops the threat.

**See it:** "Reset all passwords", "Shut down the domain controller" and "Shut down all servers" in the matches.

**Question:** why is shutting down every server worse than it sounds, even during a real attack?

<details><summary>Answer</summary>It stops the business (the attacker's goal), and it wipes the evidence that only lives in memory.</details>

---

## 6. Right action, wrong machine

An address is a seat number, not a name: DHCP hands the same IP to a different PC next week. A lookup table that is
a week old can point the right action at an innocent machine. Every Windows event carries the name of the machine
that wrote it, in `win.system.computer`. That field cannot be stale.

**See it:** the animal hospital night: the copilot wants to isolate REC-05 for a beacon from 10.30.1.22. After your
call, the deciding field lights up.

**Question:** you isolate the wrong PC. Name the two costs.

<details><summary>Answer</summary>An innocent machine goes offline (the day reception cannot work), and the infected one keeps talking to the attacker while you think the problem is solved.</details>

---

## 7. MITRE ATT&CK: a shared dictionary of attacker moves

T1190 means "exploit a public-facing application" for every SOC in the world. The numbers let a red team, a blue team
and a report talk about the same step.

**See it:** the red chips like T1558.003 in watch mode and the debrief.

**Question:** in the accountants match, which step left no log anywhere, and why?

<details><summary>Answer</summary>T1110.002, cracking the ticket offline. It happens on the attacker's own machine. That is why the ticket request (T1558.003) is the moment to act.</details>

---

## 8. The rules of the game, in code

`src/engine.ts` is small and pure: no screen, just data in and a result out. Read `windowFor` and `outcome`, then
`test/matches.test.ts`, which plays whole matches without a browser.

**Question:** what happens to your time per decision after you let two threats through?

<details><summary>Answer</summary>Each later window is multiplied by 0.75 twice: about 56% of the original, never under 8 seconds.</details>

---

## 9. The copilot is a prompt plus a parser

`lab/blue-agent/agent.py`: `SYSTEM` tells the model what it is and what JSON to answer with. `parse()` does not trust
the answer: it strips the model's thinking, takes the first JSON object, and turns anything unexpected into "none".
The human gate lives in `decide()`: nothing happens without `y`. And the model reads attacker-controlled text (URLs
and user agents end up in the alerts), so even an approved isolation only works on the lab containers in
`LAB_TARGETS`.

**Question:** the model answers `{"action": "format_disk"}`. What does the agent do?

<details><summary>Answer</summary>Nothing: `parse()` only accepts actions from the ACTIONS list, so it becomes "none" and no proposal is shown.</details>

---

## 10. Run the lab

Follow `lab/README.md`. Start small: the shop and Wazuh first, open the shop in your browser, and find your own
visit in the Wazuh dashboard before you add NullHawk.

**Question:** which file tells Wazuh to read the shop's logs?

<details><summary>Answer</summary>`lab/wazuh/ossec-localfile.xml`, pasted into the manager's config.</details>

---

## 11. Make a match

Copy `src/matches/zuiderhaven.json`, change it, run `npm test`. The tests tell you exactly what is wrong (evidence
that arrives after a proposal, windows that overlap, a missing final stand). Or record one with `lab/recorder`.

**Question:** why must every proposal's evidence arrive before the proposal itself?

<details><summary>Answer</summary>The copilot can only base a proposal on alerts it has already seen. Evidence from the future would make the match impossible to play fairly.</details>
