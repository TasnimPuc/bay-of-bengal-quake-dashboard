"""Catalogue updater + optional Telegram alert.

  python -m src.main update [--full] [--no-alert]   download USGS events for the region -> docs/data/history.json
  python -m src.main stats                          print a short summary (b-value, largest events)

USGS FDSN event web service (public domain, no key): https://earthquake.usgs.gov/fdsnws/event/1/
"""
from __future__ import annotations

import argparse
import json
import math
import os
import time
import tomllib
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
FDSN = "https://earthquake.usgs.gov/fdsnws/event/1/query"
FIELDS = ["t", "lat", "lon", "depth", "mag", "place", "id", "magType"]


def load_cfg(path=ROOT / "config.toml") -> dict:
    return tomllib.loads(Path(path).read_text(encoding="utf-8"))


def haversine_km(a_lat, a_lon, b_lat, b_lon) -> float:
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dp, dl = p2 - p1, math.radians(b_lon - a_lon)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(h))


def _get(params, get=None, tries=4):
    get = get or requests.get
    for i in range(tries):
        try:
            r = get(FDSN, params=params, timeout=120)
            if getattr(r, "status_code", 200) == 204:          # no events
                return {"features": []}
            r.raise_for_status()
            return r.json()
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(3 * 2 ** i)


def fetch(cfg, start: datetime, end: datetime, get=None) -> list:
    """Events in the region between start and end, one request per year (USGS limit: 20,000 per request)."""
    r, c = cfg["region"], cfg["catalog"]
    out, s = [], start
    while s < end:
        e = min(end, datetime(s.year + 1, 1, 1, tzinfo=timezone.utc))
        js = _get({"format": "geojson", "starttime": s.strftime("%Y-%m-%dT%H:%M:%S"),
                   "endtime": e.strftime("%Y-%m-%dT%H:%M:%S"), "minlatitude": r["min_lat"], "maxlatitude": r["max_lat"],
                   "minlongitude": r["min_lon"], "maxlongitude": r["max_lon"], "minmagnitude": c["min_magnitude"],
                   "orderby": "time-asc", "limit": 20000, "eventtype": "earthquake"}, get)
        for f in js.get("features", []):
            p, g = f["properties"], f["geometry"]["coordinates"]
            if p.get("mag") is None:
                continue
            out.append([int(p["time"]), round(g[1], 4), round(g[0], 4), round(g[2] or 0, 1), round(p["mag"], 1),
                        p.get("place") or "", f["id"], p.get("magType") or ""])
        s = e
    return out


def update(cfg, full=False, get=None, data_path=None, now=None) -> tuple[list, list]:
    """Merge new/revised events into history.json. Returns (all rows, rows that are new)."""
    path = Path(data_path or ROOT / "docs" / "data" / "history.json")
    now = now or datetime.now(timezone.utc)
    old = json.loads(path.read_text()) if path.exists() and not full else {"rows": []}
    rows = {r[6]: r for r in old.get("rows", [])}
    if rows and not full:
        start = now - timedelta(days=cfg["catalog"]["refresh_days"])
    else:
        start = datetime(cfg["catalog"]["start_year"], 1, 1, tzinfo=timezone.utc)
    fresh = fetch(cfg, start, now, get)
    new = [r for r in fresh if r[6] not in rows]
    for r in fresh:
        rows[r[6]] = r                                         # revised magnitudes / locations replace old ones
    allrows = sorted(rows.values(), key=lambda r: r[0])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"fields": FIELDS, "updated": now.isoformat(timespec="minutes"), "region": cfg["region"],
                                "min_magnitude": cfg["catalog"]["min_magnitude"], "rows": allrows},
                               ensure_ascii=False, separators=(",", ":")))
    (path.parent / "config.json").write_text(json.dumps({"region": cfg["region"], "cities": cfg["cities"],
                                                         "alert": cfg.get("alert", {})}, ensure_ascii=False, indent=1))
    return allrows, new


def nearest_bd_city(cfg, lat, lon):
    best = min(((haversine_km(lat, lon, c["lat"], c["lon"]), c) for c in cfg["cities"] if c.get("bd")), key=lambda x: x[0])
    return best[1], best[0]


def bn(x) -> str:
    return str(x).translate(str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯"))


def alert_message(cfg, row) -> str:
    t, lat, lon, depth, mag, place, eid, _ = row
    city, km = nearest_bd_city(cfg, lat, lon)
    when = datetime.fromtimestamp(t / 1000, tz=timezone(timedelta(hours=6)))
    return (f"🌏 <b>ভূমিকম্প: মাত্রা {bn(f'{mag:.1f}')}</b>\n"
            f"স্থান: {place}\n"
            f"{city['name']} থেকে প্রায় {bn(round(km))} কিমি দূরে · গভীরতা {bn(round(depth))} কিমি\n"
            f"সময়: {bn(when.strftime('%d/%m/%Y %H:%M'))} (বাংলাদেশ সময়)\n"
            f"<a href=\"https://earthquake.usgs.gov/earthquakes/eventpage/{eid}\">USGS বিস্তারিত</a>\n"
            f"<i>উৎস: USGS · প্রাথমিক তথ্য, পরে সংশোধন হতে পারে।</i>")


def send_alerts(cfg, new_rows, post=None, seen_path=None, now=None) -> list:
    a = cfg.get("alert", {})
    token, chats = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if not a.get("enabled") or not token or not chats:
        return []
    sp = Path(seen_path or ROOT / "state" / "seen.json")
    seen = json.loads(sp.read_text()) if sp.exists() and sp.read_text().strip() else {}
    now = now or datetime.now(timezone.utc)
    post = post or requests.post
    sent = []
    for r in new_rows:
        if r[6] in seen or r[4] < a["min_magnitude"] or (now.timestamp() * 1000 - r[0]) > 3 * 86400 * 1000:
            continue                                         # old events found in a backfill are not alerted
        if nearest_bd_city(cfg, r[1], r[2])[1] > a["radius_km"]:
            continue
        msg = alert_message(cfg, r)
        for chat in [c.strip() for c in chats.split(",") if c.strip()]:
            post(f"https://api.telegram.org/bot{token}/sendMessage", timeout=30,
                 data={"chat_id": chat, "text": msg, "parse_mode": "HTML", "disable_web_page_preview": True})
        seen[r[6]] = r[0]
        sent.append(r[6])
    cutoff = now.timestamp() * 1000 - 30 * 86400 * 1000
    seen = {k: v for k, v in seen.items() if v >= cutoff}
    sp.parent.mkdir(parents=True, exist_ok=True)
    sp.write_text(json.dumps(seen))
    return sent


def b_value(mags, mc=None, bin_w=0.1):
    """Aki–Utsu maximum likelihood b-value with Mc by maximum curvature (+0.2), Shi & Bolt uncertainty."""
    mags = [round(m, 1) for m in mags]
    if len(mags) < 50:
        return None
    if mc is None:
        counts = {}
        for m in mags:
            counts[m] = counts.get(m, 0) + 1
        mc = max(counts, key=counts.get) + 0.2
    m = [x for x in mags if x >= mc - 1e-9]
    n = len(m)
    if n < 30:
        return None
    mean = sum(m) / n
    b = math.log10(math.e) / (mean - (mc - bin_w / 2))
    sb = 2.3 * b * b * math.sqrt(sum((x - mean) ** 2 for x in m) / (n * (n - 1)))
    return {"b": b, "b_err": sb, "mc": round(mc, 1), "n": n, "a": math.log10(n) + b * mc}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["update", "stats"])
    ap.add_argument("--full", action="store_true")
    ap.add_argument("--no-alert", action="store_true")
    a = ap.parse_args(argv)
    cfg = load_cfg()
    if a.cmd == "update":
        rows, new = update(cfg, full=a.full)
        sent = [] if a.no_alert or a.full else send_alerts(cfg, new)
        print(f"{len(rows)} events in catalogue, {len(new)} new, {len(sent)} alert(s) sent")
    else:
        rows = json.loads((ROOT / "docs" / "data" / "history.json").read_text())["rows"]
        bv = b_value([r[4] for r in rows])
        print(f"{len(rows)} events; b-value: {bv}")
        for r in sorted(rows, key=lambda r: -r[4])[:10]:
            print(datetime.fromtimestamp(r[0] / 1000, tz=timezone.utc).date(), r[4], r[5])


if __name__ == "__main__":
    main()
