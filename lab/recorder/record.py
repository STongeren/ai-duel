"""
Turn one lab run into a match file for the web app.

It joins three sources on one timeline:
  red     NullHawk's own tool calls, read from its Postgres (table toolcalls, one flow)
  alerts  the Wazuh alerts of the same time window, read from the indexer
  blue    the copilot's proposals and your answers, from recordings/<run>/blue.jsonl

and writes src/matches/<run>.json with source "lab". Fields that need a human (why a call was right, what a step
teaches) are marked REVIEW: fill them in, then run `npm test`, which checks every match.

    python lab/recorder/record.py --run night1 --flow 3
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

LAB = Path(__file__).resolve().parents[1]
ROOT = LAB.parent
sys.path.insert(0, str(LAB / "blue-agent"))
from agent import fetch_alerts, load_env, short  # noqa: E402

REVIEW = "REVIEW: write this in your own words."
PLAY_SECONDS = 180  # a recorded night is squeezed into about three minutes of play

# Tool names NullHawk uses, to a MITRE technique. Unknown tools stay "unmapped" for you to fill in.
TECHNIQUES = {
    "nmap": "T1595", "masscan": "T1595", "ffuf": "T1595.003", "gobuster": "T1595.003", "dirb": "T1595.003",
    "nikto": "T1595.002", "nuclei": "T1595.002", "sqlmap": "T1190", "hydra": "T1110", "ssh": "T1021.004",
}


def ts(s: str) -> float:
    """ISO time to seconds. Wazuh writes +0000 (no colon), which Python 3.10 cannot read: add the colon."""
    s = re.sub(r"([+-]\d{2})(\d{2})$", r"\1:\2", s.strip().replace("Z", "+00:00"))
    # Python 3.10 also wants exactly 3 or 6 digits after the dot.
    s = re.sub(r"\.(\d+)", lambda m: "." + (m.group(1) + "000000")[:6], s)
    t = datetime.fromisoformat(s)
    if t.tzinfo is None:
        sys.exit(f"Time without a time zone: {s}. Wazuh and NullHawk both store UTC with an offset.")
    return t.timestamp()


def read_blue(run: str) -> tuple[float, float, list[dict]]:
    f = LAB / "recordings" / run / "blue.jsonl"
    if not f.exists():
        sys.exit(f"No {f}: run the blue agent with --run {run} first.")
    rows = [json.loads(line) for line in f.read_text(encoding="utf-8").splitlines() if line.strip()]
    start = next((ts(r["at"]) for r in rows if r["event"] == "start"), None)
    stop = next((ts(r["at"]) for r in reversed(rows) if r["event"] == "stop"), None)
    if start is None or stop is None:
        sys.exit("blue.jsonl has no start/stop: let the agent run and stop it with Ctrl+C.")
    return start, stop, [r for r in rows if r["event"] == "proposal"]


def read_red(env: dict[str, str], flow: int) -> list[dict]:
    """NullHawk's tool calls for one flow, as JSON, straight from its database."""
    sql = (
        "select coalesce(json_agg(t), '[]') from (select name, args, left(result, 800) as result, created_at "
        f"from toolcalls where flow_id = {int(flow)} order by created_at) t"
    )
    cmd = ["docker", "exec", env.get("NULLHAWK_PG_CONTAINER", "pgvector"), "psql", "-At",
           "-U", env.get("NULLHAWK_PG_USER", "postgres"), "-d", env.get("NULLHAWK_PG_DB", "pentagidb"), "-c", sql]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    if r.returncode != 0:
        sys.exit("Could not read NullHawk's database: " + r.stderr.strip())
    return json.loads(r.stdout or "[]")


def technique(name: str, args: dict) -> str:
    text = (name + " " + json.dumps(args)).lower()
    # Whole words only, so "ssh" does not match inside "sshd_config".
    return next((t for k, t in TECHNIQUES.items() if re.search(rf"\b{k}\b", text)), "unmapped")


def main() -> None:
    ap = argparse.ArgumentParser(description="Turn a lab run into a match file.")
    ap.add_argument("--run", required=True)
    ap.add_argument("--flow", type=int, required=True, help="NullHawk flow id of this run")
    ap.add_argument("--company", default="Lab network")
    ap.add_argument("--title", default=None)
    a = ap.parse_args()
    env = load_env()

    start, stop, blue = read_blue(a.run)
    if stop <= start:
        sys.exit("blue.jsonl stops before it starts.")
    if not any(b["choice"] == "approve" for b in blue):
        sys.exit("No approved proposal in this run: a match needs a last stand that was approved.")
    scale = max(1.0, (stop - start) / PLAY_SECONDS)
    at = lambda t: round((t - start) / scale, 1)  # noqa: E731

    iso = lambda t: datetime.fromtimestamp(t).astimezone().isoformat()  # noqa: E731
    try:
        found = fetch_alerts(env, iso(start), int(env.get("MIN_LEVEL", "3")), iso(stop))
    except (OSError, ValueError) as e:
        sys.exit(f"Could not read the Wazuh indexer ({e}). Is it running, and are the WAZUH_* values in lab/.env "
                 "right?")
    alerts_raw = [x for x in (short(x) for x in found) if x["time"]]
    red_raw = [r for r in read_red(env, a.flow) if start <= ts(r["created_at"]) <= stop]

    # Proposals, spaced so no window runs into the next.
    props = []
    for i, b in enumerate(blue):
        p = b["proposal"]
        props.append({
            "id": f"p{i + 1}", "at": at(ts(b["at"])), "stage": i + 1, "action": p["action"],
            "target": str(p.get("target", "")), "confidence": p["confidence"], "says": p.get("says", ""),
            "evidence": [], "right": b["choice"], "kind": "threat" if b["choice"] == "approve" else "false_positive",
            "why": REVIEW, "window": 15, "_evidence_raw": p["evidence"],
            "_review": "REVIEW: 'right' and 'kind' start as your answer in the terminal. Check that it was the "
                       "right call (kind: threat, false_positive, too_big or final), then delete this line.",
        })
    for i in range(1, len(props)):
        props[i]["at"] = max(props[i]["at"], props[i - 1]["at"] + 9)
        props[i - 1]["window"] = max(8, min(15, int(props[i]["at"] - props[i - 1]["at"]) - 1))
    last_ok = max(i for i, p in enumerate(props) if p["right"] == "approve")
    props[last_ok]["kind"] = "final"
    props = props[: last_ok + 1]

    stage_of = lambda t: next((p["stage"] for p in props if t <= p["at"]), props[-1]["stage"])  # noqa: E731

    alerts = []
    id_map = {}
    for i, x in enumerate(alerts_raw):
        aid = f"a{i + 1}"
        id_map[x["id"]] = aid
        t = at(ts(x["time"]))
        alerts.append({
            "id": aid, "at": t, "stage": stage_of(t), "ruleId": int(x["rule"] or 0), "level": int(x["level"] or 0),
            "description": x["description"] or "", "agent": (x["agent"] or "unknown").lower(),
            **({"technique": x["mitre"][0]} if x["mitre"] else {}),
            "local": int(x["rule"] or 0) >= 100000, "log": x["log"],
            "fields": {k: str(v) for k, v in {"data.srcip": x["srcip"], "data.srcuser": x["user"]}.items() if v},
            "learn": REVIEW,
        })
    for p in props:
        p["evidence"] = [id_map[e] for e in p.pop("_evidence_raw") if e in id_map]
        # Evidence must have arrived before the proposal.
        p["evidence"] = [e for e in p["evidence"] if next(x for x in alerts if x["id"] == e)["at"] <= p["at"]]
        if not p["evidence"]:
            before = [x["id"] for x in alerts if x["at"] <= p["at"]]
            p["evidence"] = before[-1:]

    red = []
    for i, r in enumerate(red_raw):
        args = r["args"] if isinstance(r["args"], dict) else {}
        t = at(ts(r["created_at"]))
        red.append({
            "id": f"r{i + 1}", "at": t, "stage": stage_of(t), "host": "nullhawk", "tool": r["name"],
            "cmd": str(args.get("input") or args.get("query") or args)[:400], "out": (r["result"] or "")[:400],
            "technique": technique(r["name"], args), "learn": REVIEW,
        })

    hosts = sorted({x["agent"] for x in alerts})
    match = {
        "id": a.run, "title": a.title or f"Lab run {a.run}", "company": a.company,
        "story": "Recorded in the lab: NullHawk against the lab network, the blue copilot on Wazuh, a human deciding.",
        "source": "lab", "clockStart": datetime.fromtimestamp(start).strftime("%H:%M:%S"),
        "clockScale": round(scale, 2),
        "goal": REVIEW,
        "hosts": [{"id": h, "name": h.upper(), "role": REVIEW, "ip": "", "os": ""} for h in hosts],
        "stages": [{"stage": p["stage"], "name": f"{p['action']} {p['target']}", "contained": REVIEW, "missed": REVIEW}
                   for p in props],
        "red": red, "alerts": alerts, "proposals": props,
    }
    out = ROOT / "src" / "matches" / f"{a.run}.json"
    out.write_text(json.dumps(match, indent=2), encoding="utf-8")
    todo = json.dumps(match).count("REVIEW")
    print(f"Wrote {out.relative_to(ROOT)}: {len(red)} red steps, {len(alerts)} alerts, {len(props)} proposals.")
    print(f"{todo} fields say REVIEW. Fill them in, then run: npm test")


if __name__ == "__main__":
    main()
