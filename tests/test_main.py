"""USGS and Telegram are mocked: no network, no secrets."""
import json
import math
import os
from datetime import datetime, timezone

import numpy as np

from src import main

CFG = main.load_cfg()
NOW = datetime(2026, 11, 27, 6, 0, tzinfo=timezone.utc)


class Resp:
    def __init__(self, js, code=200):
        self.js, self.status_code = js, code

    def json(self):
        return self.js

    def raise_for_status(self):
        pass


def feature(eid, t_ms, lat, lon, mag, depth=10.0, place="near Chattogram"):
    return {"type": "Feature", "id": eid, "properties": {"mag": mag, "place": place, "time": t_ms, "magType": "mb"},
            "geometry": {"type": "Point", "coordinates": [lon, lat, depth]}}


def fake_get(events):
    calls = []

    def get(url, params=None, timeout=None):
        calls.append(params)
        s = datetime.fromisoformat(params["starttime"]).replace(tzinfo=timezone.utc).timestamp() * 1000
        e = datetime.fromisoformat(params["endtime"]).replace(tzinfo=timezone.utc).timestamp() * 1000
        feats = [f for f in events if s <= f["properties"]["time"] < e and f["properties"]["mag"] >= params["minmagnitude"]]
        return Resp({"features": feats}) if feats else Resp(None, 204)
    get.calls = calls
    return get


def test_full_then_incremental_update_and_revision(tmp_path):
    t1 = int(datetime(1990, 5, 1, tzinfo=timezone.utc).timestamp() * 1000)
    t2 = int(datetime(2026, 11, 26, 20, 0, tzinfo=timezone.utc).timestamp() * 1000)
    ev = [feature("a", t1, 22.0, 92.0, 5.1), feature("b", t2, 22.5, 91.5, 4.6), feature("c", t2 + 1, 22.5, 91.5, 3.0)]
    get = fake_get(ev)
    rows, new = main.update(CFG, get=get, data_path=tmp_path / "h.json", now=NOW)
    assert [r[6] for r in rows] == ["a", "b"] and len(get.calls) == 2026 - 1973 + 1      # one request per year
    ev[1] = feature("b", t2, 22.5, 91.5, 4.9)                                                  # USGS revises magnitude
    ev.append(feature("d", t2 + 5000, 21.0, 92.2, 5.4))
    get2 = fake_get(ev)
    rows, new = main.update(CFG, get=get2, data_path=tmp_path / "h.json", now=NOW)
    assert [r[6] for r in new] == ["d"] and len(get2.calls) <= 2                               # only the recent window
    assert {r[6]: r[4] for r in rows}["b"] == 4.9
    assert json.loads((tmp_path / "config.json").read_text())["cities"][0]["en"] == "Dhaka"


def test_alert_only_recent_strong_and_near(tmp_path):
    t = int(NOW.timestamp() * 1000) - 3600e3
    rows = [[int(t), 22.0, 92.5, 30, 5.6, "Myanmar-Bangladesh border", "x1", "mww"],     # alert
            [int(t), 22.0, 92.5, 30, 4.6, "small", "x2", "mb"],                          # too small
            [int(t), 7.0, 94.0, 30, 6.0, "Nicobar", "x3", "mww"],                         # too far (> 600 km)
            [int(t) - 10 * 86400e3, 22.0, 92.5, 30, 6.0, "old backfill", "x4", "mww"]]   # too old
    posts = []
    os.environ.update(TELEGRAM_BOT_TOKEN="t", TELEGRAM_CHAT_ID="1")
    sent = main.send_alerts(CFG, rows, post=lambda url, timeout=None, data=None: posts.append(data),
                            seen_path=tmp_path / "seen.json", now=NOW)
    assert sent == ["x1"] and "মাত্রা ৫.৬" in posts[0]["text"] and "কক্সবাজার" in posts[0]["text"]
    again = main.send_alerts(CFG, rows, post=lambda *a, **k: posts.append(1), seen_path=tmp_path / "seen.json", now=NOW)
    assert again == []                                                                      # no duplicate


def test_b_value_recovers_known_b():
    r = np.random.default_rng(0)
    mags = 4.0 + r.exponential(1 / (1.0 * math.log(10)), 20000)                             # true b = 1.0, Mc = 4.0
    mags = np.floor(mags * 10) / 10
    bv = main.b_value(list(mags), mc=4.0)
    assert abs(bv["b"] - 1.0) < 0.05 and bv["b_err"] < 0.05


def test_haversine():
    assert abs(main.haversine_km(23.8103, 90.4125, 22.3569, 91.7832) - 213) < 8              # Dhaka–Chattogram
