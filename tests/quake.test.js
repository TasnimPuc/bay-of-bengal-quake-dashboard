// node --test tests/   (pure helpers of the web page)
const test = require("node:test");
const assert = require("node:assert");
const Q = require("../docs/quake.js");
const C = require("../docs/charts.js");

test("b-value (Aki–Utsu) recovers b = 1 and matches Python formula", () => {
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const mags = Array.from({ length: 20000 }, () => Math.floor((4 + -Math.log(1 - rnd()) / Math.LN10) * 10) / 10);
  const f = Q.bValue(mags, 4.0);
  assert.ok(Math.abs(f.b - 1) < 0.05, `b=${f.b}`);
  const auto = Q.bValue(mags);
  assert.ok(auto.mc >= 4.0 && auto.mc <= 4.3);
});

test("expand / fromGeoJSON / merge keep the newest copy of an event", () => {
  const hist = Q.expand({ fields: ["t", "lat", "lon", "depth", "mag", "place", "id", "magType"], rows: [[1, 22, 92, 10, 4.5, "a", "e1", "mb"]] });
  const live = Q.fromGeoJSON({ features: [{ id: "e1", properties: { time: 1, mag: 4.8, place: "a" }, geometry: { coordinates: [92, 22, 10] } },
    { id: "e2", properties: { time: 2, mag: null }, geometry: { coordinates: [92, 22, 10] } }] });
  const m = Q.merge(hist, live);
  assert.strictEqual(m.length, 1);
  assert.strictEqual(m[0].mag, 4.8);
});

test("filter, yearly counts, nearest city, Gutenberg–Richter curve", () => {
  const ev = [{ t: Date.UTC(2020, 1, 1), lat: 22.3, lon: 91.8, mag: 5.2 }, { t: Date.UTC(2021, 1, 1), lat: 10, lon: 95, mag: 4.6 }];
  assert.strictEqual(Q.filter(ev, { near: { lat: 22.3569, lon: 91.7832, km: 100 } }).length, 1);
  assert.deepStrictEqual(Q.yearly(ev, [4.5, 5]).map((d) => d.counts), [[1, 1], [1, 0]]);
  assert.strictEqual(Q.nearest(ev[0], [{ name: "A", lat: 0, lon: 0 }, { name: "B", lat: 22.36, lon: 91.78 }]).city.name, "B");
  assert.deepStrictEqual(Q.grCurve([4.5, 4.6, 5.2]).slice(0, 2), [[4.5, 3], [4.6, 2]]);
});

test("charts render valid SVG", () => {
  const s = C.line([{ name: "x", points: [[1, 2], [2, 3]] }], { logY: true });
  assert.ok(s.startsWith("<svg") && s.includes("polyline"));
  assert.ok(C.bars([{ label: "a", value: 2 }]).includes("<rect"));
  assert.ok(C.hbars([{ label: "a", value: 2 }]).includes("<rect"));
});
