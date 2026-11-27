/* Pure earthquake helpers for the dashboard and the Node tests (no DOM). */
(function (root) {
  "use strict";
  const R = 6371;

  function haversineKm(aLat, aLon, bLat, bLon) {
    const r = Math.PI / 180, dp = (bLat - aLat) * r, dl = (bLon - aLon) * r;
    const h = Math.sin(dp / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dl / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  /** {fields, rows} (history.json) -> [{t, lat, lon, depth, mag, place, id}] */
  function expand(h) {
    const f = h.fields;
    return h.rows.map((r) => Object.fromEntries(f.map((k, i) => [k, r[i]])));
  }

  /** USGS GeoJSON -> same objects */
  function fromGeoJSON(js) {
    return (js.features || []).filter((f) => f.properties.mag != null).map((f) => ({
      t: f.properties.time, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0],
      depth: f.geometry.coordinates[2] || 0, mag: Math.round(f.properties.mag * 10) / 10,
      place: f.properties.place || "", id: f.id, magType: f.properties.magType || "" }));
  }

  /** merge by id, later lists win (live data replaces the stored copy) */
  function merge(...lists) {
    const m = new Map();
    for (const l of lists) for (const e of l) m.set(e.id, e);
    return [...m.values()].sort((a, b) => a.t - b.t);
  }

  function nearest(e, cities) {
    let best = null;
    for (const c of cities) {
      const d = haversineKm(e.lat, e.lon, c.lat, c.lon);
      if (!best || d < best.km) best = { city: c, km: d };
    }
    return best;
  }

  function filter(events, o) {
    return events.filter((e) => e.t >= (o.from ?? -Infinity) && e.t <= (o.to ?? Infinity) && e.mag >= (o.minMag ?? -9) &&
      (!o.near || haversineKm(e.lat, e.lon, o.near.lat, o.near.lon) <= o.near.km));
  }

  /** counts per calendar year for each magnitude threshold */
  function yearly(events, thresholds) {
    const out = {};
    for (const e of events) {
      const y = new Date(e.t).getUTCFullYear();
      out[y] = out[y] || thresholds.map(() => 0);
      thresholds.forEach((m, i) => { if (e.mag >= m) out[y][i]++; });
    }
    return Object.entries(out).map(([y, c]) => ({ year: +y, counts: c })).sort((a, b) => a.year - b.year);
  }

  /** Gutenberg–Richter: cumulative N(M >= m) on a 0.1 grid */
  function grCurve(mags) {
    const r = mags.map((m) => Math.round(m * 10) / 10);
    const lo = Math.min(...r), hi = Math.max(...r), out = [];
    for (let m = lo; m <= hi + 1e-9; m = Math.round((m + 0.1) * 10) / 10) out.push([m, r.filter((x) => x >= m - 1e-9).length]);
    return out;
  }

  /** Aki–Utsu maximum-likelihood b-value; Mc = maximum curvature + 0.2; Shi & Bolt (1982) uncertainty */
  function bValue(mags, mc, bin) {
    bin = bin || 0.1;
    const r = mags.map((m) => Math.round(m * 10) / 10);
    if (r.length < 50) return null;
    if (mc === undefined || mc === null) {
      const c = new Map();
      for (const m of r) c.set(m, (c.get(m) || 0) + 1);
      let best = null;
      for (const [m, n] of c) if (!best || n > best[1] || (n === best[1] && m < best[0])) best = [m, n];
      mc = Math.round((best[0] + 0.2) * 10) / 10;
    }
    const m = r.filter((x) => x >= mc - 1e-9), n = m.length;
    if (n < 30) return null;
    const mean = m.reduce((a, b) => a + b, 0) / n;
    const b = Math.LOG10E / (mean - (mc - bin / 2));
    const sb = 2.3 * b * b * Math.sqrt(m.reduce((a, x) => a + (x - mean) ** 2, 0) / (n * (n - 1)));
    return { b, bErr: sb, mc, n, a: Math.log10(n) + b * mc };
  }

  /** expected yearly number of events >= M from the G-R fit over a catalogue spanning `years` */
  function yearlyRate(fit, M, years) {
    return fit ? Math.pow(10, fit.a - fit.b * M) / years : null;
  }

  const api = { haversineKm, expand, fromGeoJSON, merge, nearest, filter, yearly, grCurve, bValue, yearlyRate };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Quake = api;
})(typeof self !== "undefined" ? self : this);
