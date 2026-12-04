# The lab

Records real matches: NullHawk attacks a deliberately vulnerable shop on your own machine, Wazuh watches, the blue
copilot proposes, you decide, the recorder writes a match file.

Everything here is for your own machine only. The shop listens on `127.0.0.1:8088`, and the agent refuses to talk to
a Wazuh indexer that is not on localhost. Point NullHawk only at this lab.

## What you need

- Docker Desktop, running
- Your Wazuh single-node stack (Wazuh 4.x)
- NullHawk (or upstream PentAGI) with its own compose file
- Python 3.10+
- Ollama with a model, or your own Anthropic API key

## Steps

1. **Settings.** Copy `.env.example` to `.env` and fill in the Wazuh password. `.env` is git-ignored.
2. **Target network.**
   ```bash
   docker compose -f lab/docker-compose.yml up -d
   ```
   The shop is at http://127.0.0.1:8088. Logs land in `lab/logs/nginx/`.
3. **Wazuh reads the logs.** Follow the comment in `wazuh/ossec-localfile.xml`: one volume line in the manager's
   compose file, two `<localfile>` blocks in its config, restart the manager. Open the shop once and check that a
   web alert appears in the Wazuh dashboard.
4. **Connect NullHawk to the lab network** so it can reach the proxy:
   ```bash
   docker network connect ai-duel-net <nullhawk worker container>
   ```
   Then start a flow in NullHawk with the target `http://proxy` and a scope that says: this lab only. Note the flow id.
5. **Start the copilot** in a second terminal and answer its proposals:
   ```bash
   python lab/blue-agent/agent.py --run night1
   ```
   `y` approve, `n` reject, `w` why. Stop with Ctrl+C when the flow is done.
6. **Record the match.**
   ```bash
   python lab/recorder/record.py --run night1 --flow <flow id> --company "Lab shop"
   ```
   This writes `src/matches/night1.json`. Fill in every field that says `REVIEW` (why a call was right, what a step
   teaches), then:
   ```bash
   npm test
   ```
   The match is live in the app once the tests pass.
7. **Clean up.**
   ```bash
   docker compose -f lab/docker-compose.yml down
   ```

## Notes

- Each run needs a new `--run` name; the agent refuses to mix two sessions in one recording.
- The agent always closes the recording, also when Wazuh or the model stops answering (it skips that round and
  goes on). Stop it with Ctrl+C.
- Logs read by the Wazuh manager itself show the manager as the agent. After recording, rename hosts in the
  match file (the `REVIEW` fields) so they make sense to a player.
- `right` and `kind` start as your answer in the terminal. Your answer is not automatically the right call: check
  each proposal and delete its `_review` line.
- A recorded run has only the proposals your copilot really made. If it never proposed anything too big, set one
  `kind` to `too_big` by hand only when that is true; the hand-written rule "all three traps" applies to hand-written
  matches only.
- Security: the copilot reads attacker-controlled text (URLs and user agents end up in the alerts), so its output is
  treated as untrusted. It can only propose; nothing happens without your `y`; and the one real action, isolation,
  only works on the lab containers in `LAB_TARGETS` (`shop`, `proxy`). Any other target is refused.
- If you use a reasoning model, the agent strips its thinking and keeps the JSON.
