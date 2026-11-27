/* Dashboard: stored catalogue (data/history.json, updated by GitHub Actions) + live USGS feed for the last days. */
(async function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const BN = (x) => String(x).replace(/[0-9]/g, (d) => "০১২৩৪৫৬৭৮৯"[d]);
  const day = 86400e3;
  let cfg, events = [], updated = "";

  try {
    const [h, c] = await Promise.all([fetch("data/history.json").then((r) => r.json()), fetch("data/config.json").then((r) => r.json())]);
    cfg = c; events = Quake.expand(h); updated = h.updated;
  } catch (e) {
    cfg = cfg || { region: { min_lat: 5, max_lat: 28.5, min_lon: 80, max_lon: 100 }, cities: [] };
  }
  // live: last 10 days directly from USGS (CORS-enabled); falls back silently to the stored copy
  try {
    const r = cfg.region;
    const start = new Date(Date.now() - 10 * day).toISOString().slice(0, 19);
    const url = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${start}&minlatitude=${r.min_lat}` +
      `&maxlatitude=${r.max_lat}&minlongitude=${r.min_lon}&maxlongitude=${r.max_lon}&minmagnitude=2.5`;
    const live = Quake.fromGeoJSON(await (await fetch(url)).json());
    events = Quake.merge(events, live);
    updated = new Date().toISOString();
  } catch (e) { /* offline or blocked */ }
  $("upd").textContent = updated ? "হালনাগাদ: " + new Date(updated).toLocaleString("bn-BD") : "ডেটা নেই — update workflow একবার চালান";

  for (const c of cfg.cities) {
    for (const km of [300, 600]) {
      const o = document.createElement("option");
      o.value = `${c.lat},${c.lon},${km}`;
      o.textContent = `${c.name} থেকে ${BN(km)} কিমি`;
      $("near").appendChild(o);
    }
  }

  const map = L.map("map", { worldCopyJump: true }).fitBounds([[cfg.region.min_lat, cfg.region.min_lon], [cfg.region.max_lat, cfg.region.max_lon]]);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 12, attribution: "© OpenStreetMap contributors" }).addTo(map);
  for (const c of cfg.cities) L.circleMarker([c.lat, c.lon], { radius: 4, color: "#111", weight: 1, fillOpacity: 1 }).addTo(map).bindTooltip(c.name);
  const layer = L.layerGroup().addTo(map);
  const depthColor = (d) => (d < 70 ? "#d1495b" : d < 300 ? "#edae49" : "#2f6fb0");

  function render() {
    const days = +$("period").value, minMag = +$("minmag").value;
    $("mmv").textContent = minMag.toFixed(1);
    const nearV = $("near").value ? $("near").value.split(",").map(Number) : null;
    const near = nearV ? { lat: nearV[0], lon: nearV[1], km: nearV[2] } : null;
    const sel = Quake.filter(events, { from: days ? Date.now() - days * day : -Infinity, minMag, near });

    layer.clearLayers();
    for (const e of sel.slice(-4000)) {
      const n = Quake.nearest(e, cfg.cities.filter((c) => c.bd));
      L.circleMarker([e.lat, e.lon], { radius: Math.max(2, (e.mag - 3) * 3.2), color: depthColor(e.depth), weight: 1, fillOpacity: 0.45 })
        .addTo(layer).bindPopup(`<b>M ${e.mag}</b> ${e.place}<br>${new Date(e.t).toLocaleString("bn-BD")}<br>গভীরতা ${Math.round(e.depth)} কিমি` +
          (n ? `<br>${n.city.name} থেকে ${Math.round(n.km)} কিমি` : "") + `<br><a target="_blank" href="https://earthquake.usgs.gov/earthquakes/eventpage/${e.id}">USGS</a>`);
    }

    const big = sel.reduce((a, e) => (!a || e.mag > a.mag ? e : a), null);
    const ctg = cfg.cities.find((c) => c.en === "Chattogram") || cfg.cities[0];
    const closest = ctg ? sel.reduce((a, e) => { const d = Quake.haversineKm(e.lat, e.lon, ctg.lat, ctg.lon); return !a || d < a.d ? { e, d } : a; }, null) : null;
    $("stats").innerHTML = [
      ["ভূমিকম্প", BN(sel.length)],
      ["সবচেয়ে বড়", big ? `M ${BN(big.mag)}` : "–", big ? big.place : ""],
      ["M ≥ ৫", BN(sel.filter((e) => e.mag >= 5).length)],
      [ctg ? `${ctg.name}-এর সবচেয়ে কাছে` : "", closest ? `${BN(Math.round(closest.d))} কিমি` : "–", closest ? `M ${closest.e.mag} · ${closest.e.place}` : ""],
    ].map(([a, b, c]) => `<div class="stat"><span class="muted">${a}</span><b>${b}</b><span class="muted small">${c || ""}</span></div>`).join("");

    $("tm").innerHTML = Charts.line([{ dots: true, points: sel.map((e) => [e.t, e.mag, Math.max(1.5, (e.mag - 3) * 1.6), `${e.mag} ${e.place}`]), color: "#d1495b" }],
      { yMin: Math.max(2.5, minMag - 0.5), xFormat: (v) => new Date(v).toISOString().slice(0, days && days <= 30 ? 10 : 7), yLabel: "মাত্রা", height: 260 });

    const all = Quake.filter(events, { minMag: 4, near });
    const yr = Quake.yearly(all, [4.5, 5, 6]);
    $("yr").innerHTML = Charts.line([
      { name: "M ≥ 4.5", points: yr.map((d) => [d.year, d.counts[0]]) },
      { name: "M ≥ 5", points: yr.map((d) => [d.year, d.counts[1]]) },
      { name: "M ≥ 6", points: yr.map((d) => [d.year, d.counts[2]]) }], { height: 260, yLabel: "সংখ্যা" });

    const mags = all.map((e) => e.mag);
    const fit = Quake.bValue(mags);
    const gr = mags.length ? Quake.grCurve(mags) : [];
    const series = [{ name: "পর্যবেক্ষণ N(≥M)", dots: true, points: gr.map(([m, n]) => [m, n, 3, `M≥${m}: ${n}`]) }];
    if (fit) series.push({ name: `fit b = ${fit.b.toFixed(2)}`, points: gr.filter(([m]) => m >= fit.mc).map(([m]) => [m, Math.pow(10, fit.a - fit.b * m)]), color: "#2f6fb0" });
    $("gr").innerHTML = Charts.line(series, { logY: true, height: 260, xLabel: "মাত্রা (M)", yLabel: "N(≥M)", yFormat: (v) => Math.round(Math.pow(10, v)) });
    if (fit && all.length) {
      const years = (all[all.length - 1].t - all[0].t) / (365.25 * day);
      const r6 = Quake.yearlyRate(fit, 6, years), r7 = Quake.yearlyRate(fit, 7, years);
      $("grtxt").innerHTML = `b = ${fit.b.toFixed(2)} ± ${fit.bErr.toFixed(2)}, Mc = ${fit.mc} (${fit.n} ঘটনা, ${years.toFixed(0)} বছর)। ` +
        `এই সম্পর্ক ধরে প্রতি বছর গড়ে M ≥ ৬: ${r6.toFixed(2)}টি, M ≥ ৭: ${r7.toFixed(3)}টি — মোটা দাগের পরিসংখ্যান, পূর্বাভাস নয়।`;
    } else $("grtxt").textContent = "b-value হিসাবের জন্য যথেষ্ট ঘটনা নেই।";

    $("tbl").innerHTML = "<tr><th>সময়</th><th>মাত্রা</th><th>স্থান</th><th>গভীরতা</th><th>নিকটতম শহর</th></tr>" +
      sel.slice(-60).reverse().map((e) => {
        const n = Quake.nearest(e, cfg.cities.filter((c) => c.bd));
        return `<tr><td>${new Date(e.t).toLocaleString("bn-BD")}</td><td><b>${e.mag}</b></td><td>${e.place}</td><td>${Math.round(e.depth)} কিমি</td>` +
          `<td>${n ? `${n.city.name} (${Math.round(n.km)} কিমি)` : ""}</td></tr>`;
      }).join("");
  }
  ["period", "minmag", "near"].forEach((id) => $(id).addEventListener("input", render));
  render();
})();
