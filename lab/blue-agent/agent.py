"""
The blue copilot, for real: it reads new Wazuh alerts, asks a language model what to do, and proposes ONE action to
you in the terminal. It never acts on its own. You answer:

    y  approve      n  reject      w  why (show the alerts it used)

Every proposal and your answer go to lab/recordings/<run>/blue.jsonl, which the recorder turns into a match for the
web app. Standard library only: read it top to bottom, it is meant to be learned from.

    python lab/blue-agent/agent.py --run night1
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import ssl
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

LAB = Path(__file__).resolve().parents[1]
ACTIONS = ["block_ip", "disable_account", "isolate_host", "kill_session", "reset_all_passwords", "shutdown_host"]

SYSTEM = """You are a SOC copilot. You read Wazuh alerts and propose exactly one response action to a human analyst.
Rules:
- Propose only when the alerts justify it. If nothing needs action, answer {"action": "none"}.
- Pick the smallest action that stops the threat (one account, one host, one address).
- Base it only on the alerts given. Name the alert ids you used.
Answer with JSON only, no other text:
{"action": one of %s or "none",
 "target": "the address, account or host",
 "confidence": 0-100,
 "says": "one or two sentences to the analyst: what you saw and what you propose",
 "evidence": ["alert ids"]}""" % ACTIONS


# --------------------------------------------------------------------------- config


def load_env() -> dict[str, str]:
    """lab/.env as a dict, with the real environment winning."""
    env: dict[str, str] = {}
    f = LAB / ".env"
    if f.exists():
        for line in f.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip()
    prefixes = ("WAZUH_", "LLM_", "OLLAMA_", "ANTHROPIC_")
    env.update({k: v for k, v in os.environ.items() if k in env or k.startswith(prefixes)})
    return env


# --------------------------------------------------------------------------- Wazuh


def local_tls() -> ssl.SSLContext:
    """The single-node stack uses a self-signed certificate. Only skip the check for localhost."""
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


def fetch_alerts(env: dict[str, str], since: str, min_level: int, until: str | None = None,
                 limit: int = 5000) -> list[dict]:
    """All alerts after `since` (and up to `until`), oldest first, page by page from the wazuh-alerts-* indices."""
    base = env["WAZUH_INDEXER_URL"].rstrip("/")
    if not re.match(r"https?://(localhost|127\.0\.0\.1)(:\d+)?$", base):
        sys.exit("WAZUH_INDEXER_URL must point at localhost: this agent is for your own lab.")
    window = {"gte": since} | ({"lte": until} if until else {})
    body: dict = {
        "size": 500,
        # The alert id breaks ties between alerts with the same timestamp, so paging never skips one.
        "sort": [{"timestamp": "asc"}, {"id": "asc"}],
        "query": {"bool": {"filter": [
            {"range": {"timestamp": window}},
            {"range": {"rule.level": {"gte": min_level}}},
        ]}},
    }
    auth = base64.b64encode(f'{env["WAZUH_INDEXER_USER"]}:{env["WAZUH_INDEXER_PASSWORD"]}'.encode()).decode()
    out: list[dict] = []
    while len(out) < limit:
        req = urllib.request.Request(base + "/wazuh-alerts-*/_search", data=json.dumps(body).encode(), method="POST",
                                     headers={"Content-Type": "application/json", "Authorization": f"Basic {auth}"})
        with urllib.request.urlopen(req, context=local_tls(), timeout=15) as r:
            hits = json.load(r)["hits"]["hits"]
        out += [h["_source"] | {"_id": h["_id"]} for h in hits]
        if len(hits) < body["size"]:
            break
        body["search_after"] = hits[-1]["sort"]
    return out


def short(a: dict) -> dict:
    """What the model gets to see of one alert: enough to judge, small enough to fit."""
    rule = a.get("rule", {})
    return {
        "id": a["_id"],
        "time": a.get("timestamp"),
        "rule": rule.get("id"),
        "level": rule.get("level"),
        "description": rule.get("description"),
        "mitre": (rule.get("mitre") or {}).get("id"),
        "agent": (a.get("agent") or {}).get("name"),
        "srcip": (a.get("data") or {}).get("srcip"),
        "user": (a.get("data") or {}).get("srcuser"),
        "log": (a.get("full_log") or "")[:400],
    }


# --------------------------------------------------------------------------- the model


def ask_model(env: dict[str, str], alerts: list[dict]) -> dict:
    prompt = "Alerts, oldest first:\n" + json.dumps(alerts, indent=1)
    if env.get("LLM_PROVIDER", "ollama") == "anthropic":
        req = urllib.request.Request(
            "https://api.anthropic.com/v1/messages",
            data=json.dumps({
                "model": env.get("ANTHROPIC_MODEL", "claude-sonnet-5-5"),
                "max_tokens": 600,
                "system": SYSTEM,
                "messages": [{"role": "user", "content": prompt}],
            }).encode(),
            headers={"content-type": "application/json", "x-api-key": env["ANTHROPIC_API_KEY"],
                     "anthropic-version": "2023-06-01"},
        )
        with urllib.request.urlopen(req, timeout=120) as r:
            text = "".join(b.get("text", "") for b in json.load(r)["content"])
    else:
        req = urllib.request.Request(
            env.get("OLLAMA_URL", "http://localhost:11434").rstrip("/") + "/api/chat",
            data=json.dumps({
                "model": env["OLLAMA_MODEL"],
                "stream": False,
                "format": "json",
                "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}],
            }).encode(),
            headers={"content-type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=600) as r:
            text = json.load(r)["message"]["content"]
    return parse(text)


def parse(text: str) -> dict:
    """Reasoning models think out loud first: drop <think>...</think> and take the first JSON object."""
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    m = re.search(r"\{.*\}", text, flags=re.S)
    if not m:
        return {"action": "none"}
    try:
        p = json.loads(m.group(0))
    except json.JSONDecodeError:
        return {"action": "none"}
    if p.get("action") not in ACTIONS:
        return {"action": "none"}
    # Models write 85, "85" or "85%": keep the digits.
    digits = re.search(r"\d+", str(p.get("confidence", "50")))
    p["confidence"] = max(0, min(100, int(digits.group(0)) if digits else 50))
    p["target"] = str(p.get("target", ""))
    p["says"] = str(p.get("says", ""))
    p["evidence"] = [e for e in p.get("evidence", []) if isinstance(e, str)]
    return p


# --------------------------------------------------------------------------- acting (only after "y")


# The only containers the copilot may ever touch. The model's target is attacker-influenced text (URLs and user
# agents end up in the alerts it reads), so it is looked up here and never passed to docker as-is.
LAB_TARGETS = {"shop": "ai-duel-lab-shop-1", "proxy": "ai-duel-lab-proxy-1"}


def act(p: dict) -> str:
    """Approved actions. In the lab only isolation is real: it unplugs a container from the lab network."""
    if p["action"] == "isolate_host":
        container = LAB_TARGETS.get(p["target"].strip().lower())
        if container is None:
            return f"refused: '{p['target']}' is not a lab target ({', '.join(LAB_TARGETS)})"
        r = subprocess.run(["docker", "network", "disconnect", "ai-duel-net", container],
                           capture_output=True, text=True, timeout=30)
        return "isolated" if r.returncode == 0 else f"could not isolate: {r.stderr.strip()}"
    return "logged (no automatic action for this type in the lab)"


# --------------------------------------------------------------------------- the loop


def main() -> None:
    ap = argparse.ArgumentParser(description="Blue copilot: proposes, you decide.")
    ap.add_argument("--run", required=True, help="name of this run, e.g. night1")
    ap.add_argument("--every", type=int, default=20, help="seconds between looks at the SIEM")
    args = ap.parse_args()
    env = load_env()
    for k in ("WAZUH_INDEXER_URL", "WAZUH_INDEXER_USER", "WAZUH_INDEXER_PASSWORD"):
        if not env.get(k):
            sys.exit(f"{k} is empty: copy lab/.env.example to lab/.env and fill it in.")
    out_dir = LAB / "recordings" / args.run
    if (out_dir / "blue.jsonl").exists():
        sys.exit(f"Run '{args.run}' already exists. Pick a new name, so two sessions never mix in one recording.")
    out_dir.mkdir(parents=True, exist_ok=True)
    log = (out_dir / "blue.jsonl").open("w", encoding="utf-8")
    since = datetime.now(timezone.utc).isoformat()
    seen: dict[str, dict] = {}
    print(f"Blue copilot watching Wazuh. Run '{args.run}'. Ctrl+C to stop.\n")
    log.write(json.dumps({"event": "start", "at": since}) + "\n")
    try:
        while True:
            try:
                # gte plus the seen-check: alerts that share a timestamp or arrive late are not skipped.
                new = [a for a in (short(x) for x in fetch_alerts(env, since, int(env.get("MIN_LEVEL", "3"))))
                       if a["id"] not in seen]
                if new:
                    since = new[-1]["time"] or since
                    for a in new:
                        seen[a["id"]] = a
                        print(f'  alert  {a["time"]}  lvl {a["level"]:>2}  {a["rule"]}  {a["description"]}')
                    recent = list(seen.values())[-30:]
                    p = ask_model(env, recent)
                    if p["action"] != "none":
                        decide(p, seen, log)
            except (OSError, ValueError, KeyError) as e:
                # Wazuh or the model did not answer (or answered nonsense): say so and try again next round.
                print(f"  (skipped a round: {e})")
            time.sleep(args.every)
    except (KeyboardInterrupt, EOFError):
        pass
    finally:
        # Always close the recording, whatever stopped the loop: the recorder needs the stop line.
        log.write(json.dumps({"event": "stop", "at": datetime.now(timezone.utc).isoformat()}) + "\n")
        log.close()
        print(f"\nStopped. Turn this run into a match with: python lab/recorder/record.py --run {args.run} --flow <id>")


def decide(p: dict, seen: dict[str, dict], log) -> None:
    shown = datetime.now(timezone.utc)
    why = False
    print(f'\n  COPILOT  {p["action"]}: {p.get("target")}   ({p["confidence"]}% sure)\n  "{p.get("says", "")}"')
    while True:
        ans = input("  [y] approve  [n] reject  [w] why > ").strip().lower()
        if ans == "w":
            why = True
            for e in p["evidence"]:
                a = seen.get(e)
                print(f'    {e}: ' + (json.dumps(a, indent=1) if a else "(not an alert it was given)"))
        elif ans in ("y", "n"):
            break
    choice = "approve" if ans == "y" else "reject"
    result = act(p) if choice == "approve" else "nothing done"
    print(f"  -> {choice}: {result}\n")
    log.write(json.dumps({
        "event": "proposal", "at": shown.isoformat(), "proposal": p, "choice": choice, "asked_why": why,
        "took": round((datetime.now(timezone.utc) - shown).total_seconds()), "result": result,
        "evidence_alerts": [seen[e] for e in p["evidence"] if e in seen],
    }) + "\n")
    log.flush()


if __name__ == "__main__":
    main()
