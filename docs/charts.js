/* Tiny dependency-free SVG charts (returns SVG strings, so it also runs in Node tests). */
(function (root) {
  "use strict";
  const PALETTE = ["#2f6fb0", "#d1495b", "#00a07a", "#edae49", "#7b5ea7", "#5f6b7a"];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function niceTicks(lo, hi, n) {
    if (!(hi > lo)) hi = lo + 1;
    const step0 = (hi - lo) / Math.max(1, n);
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || 10 * mag;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
  }

  function frame(o) {
    return Object.assign({ width: 720, height: 300, left: 56, right: 16, top: 16, bottom: 40, xLabel: "", yLabel: "" }, o);
  }

  /** series: [{name, points: [[x, y], ...], color?, dots?}] ; options: xFormat, yFormat, yMin, logY */
  function line(series, o) {
    o = frame(o || {});
    const pts = series.flatMap((s) => s.points);
    if (!pts.length) return `<svg viewBox="0 0 ${o.width} ${o.height}"></svg>`;
    const fy = o.logY ? (v) => Math.log10(Math.max(v, 1e-9)) : (v) => v;
    let x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0]));
    let y0 = o.yMin !== undefined ? o.yMin : Math.min(0, ...pts.map((p) => fy(p[1])));
    let y1 = Math.max(...pts.map((p) => fy(p[1])));
    if (o.logY) y0 = Math.floor(Math.min(...pts.map((p) => fy(p[1]))));
    if (x1 === x0) x1 = x0 + 1;
    if (y1 === y0) y1 = y0 + 1;
    const W = o.width - o.left - o.right, H = o.height - o.top - o.bottom;
    const X = (v) => o.left + ((v - x0) / (x1 - x0)) * W, Y = (v) => o.top + H - ((fy(v) - y0) / (y1 - y0)) * H;
    const xf = o.xFormat || ((v) => v), yf = o.yFormat || ((v) => (o.logY ? Math.pow(10, v) : v));
    let s = `<svg viewBox="0 0 ${o.width} ${o.height}" role="img" font-family="system-ui,sans-serif" font-size="11">`;
    for (const t of niceTicks(y0, y1, 5)) {
      s += `<line x1="${o.left}" x2="${o.left + W}" y1="${o.top + H - ((t - y0) / (y1 - y0)) * H}" y2="${o.top + H - ((t - y0) / (y1 - y0)) * H}" stroke="#8884" />`;
      s += `<text x="${o.left - 6}" y="${o.top + H - ((t - y0) / (y1 - y0)) * H + 4}" text-anchor="end" fill="currentColor">${esc(yf(t))}</text>`;
    }
    for (const t of niceTicks(x0, x1, 8)) s += `<text x="${X(t)}" y="${o.top + H + 16}" text-anchor="middle" fill="currentColor">${esc(xf(t))}</text>`;
    series.forEach((ser, i) => {
      const c = ser.color || PALETTE[i % PALETTE.length];
      if (ser.dots) {
        for (const p of ser.points) s += `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="${p[2] || 2.5}" fill="${c}" fill-opacity=".6"><title>${esc(p[3] || "")}</title></circle>`;
      } else {
        s += `<polyline fill="none" stroke="${c}" stroke-width="2" points="${ser.points.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(" ")}"/>`;
      }
    });
    if (series.length > 1 || series[0].name) {
      series.forEach((ser, i) => {
        s += `<rect x="${o.left + 8 + i * 150}" y="${o.top}" width="10" height="10" fill="${ser.color || PALETTE[i % PALETTE.length]}"/>`;
        s += `<text x="${o.left + 22 + i * 150}" y="${o.top + 9}" fill="currentColor">${esc((ser.name || "").slice(0, 22))}</text>`;
      });
    }
    if (o.xLabel) s += `<text x="${o.left + W / 2}" y="${o.height - 4}" text-anchor="middle" fill="currentColor">${esc(o.xLabel)}</text>`;
    if (o.yLabel) s += `<text transform="rotate(-90)" x="${-(o.top + H / 2)}" y="12" text-anchor="middle" fill="currentColor">${esc(o.yLabel)}</text>`;
    return s + "</svg>";
  }

  /** bars: [{label, value, color?, title?}] vertical bars */
  function bars(items, o) {
    o = frame(o || {});
    if (!items.length) return `<svg viewBox="0 0 ${o.width} ${o.height}"></svg>`;
    const W = o.width - o.left - o.right, H = o.height - o.top - o.bottom;
    const y1 = Math.max(...items.map((d) => d.value), 1e-9);
    const bw = W / items.length;
    let s = `<svg viewBox="0 0 ${o.width} ${o.height}" role="img" font-family="system-ui,sans-serif" font-size="11">`;
    for (const t of niceTicks(0, y1, 4)) {
      const y = o.top + H - (t / y1) * H;
      s += `<line x1="${o.left}" x2="${o.left + W}" y1="${y}" y2="${y}" stroke="#8884"/><text x="${o.left - 6}" y="${y + 4}" text-anchor="end" fill="currentColor">${esc((o.yFormat || ((v) => v))(t))}</text>`;
    }
    const every = Math.ceil(items.length / (o.maxLabels || 24));
    items.forEach((d, i) => {
      const h = (d.value / y1) * H;
      s += `<rect x="${(o.left + i * bw + bw * 0.1).toFixed(1)}" y="${(o.top + H - h).toFixed(1)}" width="${(bw * 0.8).toFixed(1)}" height="${h.toFixed(1)}" fill="${d.color || PALETTE[0]}"><title>${esc(d.title || `${d.label}: ${d.value}`)}</title></rect>`;
      if (i % every === 0) s += `<text x="${(o.left + i * bw + bw / 2).toFixed(1)}" y="${o.top + H + 15}" text-anchor="middle" fill="currentColor">${esc(d.label)}</text>`;
    });
    if (o.yLabel) s += `<text transform="rotate(-90)" x="${-(o.top + H / 2)}" y="12" text-anchor="middle" fill="currentColor">${esc(o.yLabel)}</text>`;
    return s + "</svg>";
  }

  /** horizontal bars: [{label, value}] */
  function hbars(items, o) {
    o = Object.assign({ width: 720, rowH: 22, left: 220, right: 60 }, o || {});
    const H = items.length * o.rowH + 10, W = o.width - o.left - o.right;
    const mx = Math.max(...items.map((d) => d.value), 1e-9);
    let s = `<svg viewBox="0 0 ${o.width} ${H}" role="img" font-family="system-ui,sans-serif" font-size="12">`;
    items.forEach((d, i) => {
      const y = 5 + i * o.rowH, w = (d.value / mx) * W;
      s += `<text x="${o.left - 8}" y="${y + o.rowH * 0.65}" text-anchor="end" fill="currentColor">${esc(String(d.label).slice(0, 34))}</text>`;
      s += `<rect x="${o.left}" y="${y + 3}" width="${w.toFixed(1)}" height="${o.rowH - 6}" fill="${d.color || PALETTE[0]}" rx="3"><title>${esc(d.title || d.value)}</title></rect>`;
      s += `<text x="${o.left + w + 6}" y="${y + o.rowH * 0.65}" fill="currentColor">${esc((o.format || ((v) => v))(d.value))}</text>`;
    });
    return s + "</svg>";
  }

  const api = { line, bars, hbars, niceTicks, PALETTE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Charts = api;
})(typeof self !== "undefined" ? self : this);
