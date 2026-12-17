// ─────────────────────────────────────────────────────────────
//  SuitGrade — makes every suit photo look like it was shot under the same light.
//
//  For each suit (opaque pixels only) we measure:
//    • a colour cast, from the neutral parts (silver, white, arc-reactor glow)
//    • brightness: dark point, midtone and highlight (3rd / 50th / 97th percentile)
//  Then every suit is pulled toward the group's typical values:
//    • the cast is removed (white balance),
//    • brightness/contrast are remapped to the shared targets,
//  scaling R, G and B together so each suit keeps its own colours.
// ─────────────────────────────────────────────────────────────
(function () {
  const WB_STRENGTH = 0.85;     // how much of the colour cast to remove
  const TONE_STRENGTH = 0.7;    // how strongly to match brightness/contrast
  const MAX_DARKEN = 0.82;      // bright suits (silver, gold) are only toned down a little
  const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

  function stats(cv) {
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    const hist = new Uint32Array(256);
    let n = 0;
    for (let i = 0; i < d.length; i += 8) {           // every other pixel is plenty
      if (d[i + 3] < 200) continue;
      hist[Math.round(lum(d[i], d[i + 1], d[i + 2]))]++; n++;
    }
    const pct = (p) => { let acc = 0; const want = n * p; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= want) return v; } return 255; };
    const p3 = pct(0.03), p50 = pct(0.5), p60 = pct(0.6), p97 = pct(0.97);

    // Colour cast from bright, low-saturation pixels (what should be neutral grey/white).
    let sr = 0, sg = 0, sb = 0, m = 0;
    for (let i = 0; i < d.length; i += 8) {
      if (d[i + 3] < 200) continue;
      const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx < 1 || (mx - mn) / mx > 0.2 || lum(r, g, b) < p60) continue;
      sr += r; sg += g; sb += b; m++;
    }
    let gains = [1, 1, 1];
    if (m > n * 0.004) {
      const avg = (sr + sg + sb) / 3;
      gains = [avg / sr, avg / sg, avg / sb].map((k) => Math.min(1.25, Math.max(0.8, k)));
    }
    return { p3, p50, p97, gains, n };
  }

  // Piecewise-linear tone curve through (p3→t3, p50→t50, p97→t97).
  function curve(st, tg) {
    const lut = new Float32Array(256);
    for (let v = 0; v < 256; v++) {
      let out;
      if (v <= st.p3) out = v * (tg.p3 / Math.max(1, st.p3));
      else if (v <= st.p50) out = tg.p3 + (v - st.p3) * (tg.p50 - tg.p3) / Math.max(1, st.p50 - st.p3);
      else if (v <= st.p97) out = tg.p50 + (v - st.p50) * (tg.p97 - tg.p50) / Math.max(1, st.p97 - st.p50);
      else out = tg.p97 + (v - st.p97) * (255 - tg.p97) / Math.max(1, 255 - st.p97);
      lut[v] = v + (out - v) * TONE_STRENGTH;
    }
    return lut;
  }

  function apply(cv, st, tg) {
    const ctx = cv.getContext('2d'), im = ctx.getImageData(0, 0, cv.width, cv.height), d = im.data;
    const g = st.gains.map((k) => 1 + (k - 1) * WB_STRENGTH);
    const lut = curve(st, tg);
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const r = d[i] * g[0], gg = d[i + 1] * g[1], b = d[i + 2] * g[2];
      const y = lum(r, gg, b), yi = Math.min(255, Math.round(y));
      const k = y > 0.5 ? Math.min(2.2, Math.max(MAX_DARKEN, lut[yi] / y)) : 1;
      const R = Math.min(255, r*k), G = Math.min(255, gg*k), B = Math.min(255, b*k);
      d[i] = R; d[i+1] = G; d[i+2] = B;
    }
    ctx.putImageData(im, 0, 0);
  }

  window.SuitGrade = {
    // Grades the canvases in place so they share one look. Returns the stats (for debugging).
    normalizeAll(canvases) {
      const st = canvases.map(stats);
      const usable = st.filter((s) => s.n > 1000);
      if (usable.length < 2) return st;
      // Shared target: the group's typical exposure, lifted slightly so the hall reads bright and clean.
      const tg = { p3: median(usable.map((s) => s.p3)), p50: Math.round(median(usable.map((s) => s.p50)) * 1.12), p97: Math.max(215, median(usable.map((s) => s.p97))) };
      canvases.forEach((c, i) => { if (st[i].n > 1000) apply(c, st[i], tg); });
      window.__gradeInfo = { target: tg, before: st.map(({ p3, p50, p97, gains }) => ({ p3, p50, p97, gains: gains.map((x) => +x.toFixed(2)) })) };
      return st;
    },

    // Draws every suit into a W×H canvas at exactly the same height (sole line → top of head),
    // centred on its body line, with widths pulled to the group's typical width (±WIDTH_RANGE).
    fitAll(imgs, W, H) {
      const HEIGHT = 0.94 * H;        // suit height on the canvas
      const SOLE = H - 0.012 * H;     // where the feet stand
      const WIDTH_RANGE = 0;          // 0 = never stretch or squeeze a suit (keep its real proportions)

      const m = imgs.map(measure);
      const scaledW = m.map((o) => (o ? o.width * (HEIGHT / o.height) : 0)).filter(Boolean);
      const targetW = scaledW.length ? median(scaledW) : 0;

      const out = imgs.map((img, i) => {
        const c = document.createElement('canvas'); c.width = W; c.height = H;
        const ctx = c.getContext('2d'), o = m[i];
        if (!o) { // couldn't measure (e.g. empty image): fall back to contain, bottom-aligned
          const w = img.naturalWidth || W, h = img.naturalHeight || H, k = Math.min(W / w, H / h);
          ctx.drawImage(img, (W - w * k) / 2, H - h * k, w * k, h * k);
          return c;
        }
        const s = HEIGHT / o.height;
        const sx = s * Math.min(1 + WIDTH_RANGE, Math.max(1 - WIDTH_RANGE, targetW / (o.width * s)));
        ctx.imageSmoothingQuality = 'high';
        ctx.setTransform(sx, 0, 0, s, W / 2 - o.cx * sx, SOLE - o.bottom * s);
        ctx.drawImage(img, 0, 0);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        cleanEdges(c);
        return c;
      });
      window.__fitInfo = m.map((o) => o && { h: Math.round(o.height), w: Math.round(o.width), cx: Math.round(o.cx) });
      return out;
    },
  };

  // Removes the light fringe left around cut-outs by the original photo background:
  // drops semi-transparent halo pixels, shaves 2px off the outline, and refills the
  // next 2px of edge colour from the armour just inside it.
  function cleanEdges(c) {
    const W = c.width, H = c.height, ctx = c.getContext('2d');
    const im = ctx.getImageData(0, 0, W, H), d = im.data, N = W * H;
    const ring = new Uint8Array(N);                    // 0 = transparent, 255 = deep inside, 1.. = rings from the edge
    for (let i = 0; i < N; i++) ring[i] = d[i * 4 + 3] >= 170 ? 255 : 0;
    const RINGS = 5;
    for (let r = 1; r <= RINGS; r++) {
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (ring[i] !== 255) continue;
        const prev = r === 1 ? 0 : r - 1;
        if (ring[i - 1] === prev || ring[i + 1] === prev || ring[i - W] === prev || ring[i + W] === prev) ring[i] = r;
      }
    }
    for (let i = 0; i < N; i++) {
      const r = ring[i];
      if (r === 0 || r <= 2) { d[i * 4 + 3] = 0; ring[i] = 0; } else d[i * 4 + 3] = 255;   // shave 2px, solid alpha inside
    }
    // refill rings 4 then 3 from neighbours further in
    for (const r of [4, 3]) {
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x; if (ring[i] !== r) continue;
        let sr = 0, sg = 0, sb = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy * W + dx;
          if (ring[j] > r) { sr += d[j * 4]; sg += d[j * 4 + 1]; sb += d[j * 4 + 2]; n++; }
        }
        if (n) { d[i * 4] = sr / n; d[i * 4 + 1] = sg / n; d[i * 4 + 2] = sb / n; }
      }
    }
    ctx.putImageData(im, 0, 0);
  }

  // Outline of the suit in source pixels: top/bottom, body centre line, and typical
  // width across the shoulders/chest (median over that band, so a raised hand doesn't count).
  function measure(img) {
    const nw = img.naturalWidth, nh = img.naturalHeight;
    if (!nw || !nh) return null;
    const k = Math.min(1, 360 / nh), w = Math.round(nw * k), h = Math.round(nh * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x2 = c.getContext('2d'); x2.drawImage(img, 0, 0, w, h);
    const a = x2.getImageData(0, 0, w, h).data;
    const rows = [];
    for (let y = 0; y < h; y++) {
      let l = -1, r = -1, n = 0;
      for (let x = 0; x < w; x++) if (a[(y * w + x) * 4 + 3] > 128) { if (l < 0) l = x; r = x; n++; }
      rows.push(n >= 2 ? [l, r] : null);
    }
    const top = rows.findIndex(Boolean);
    let bottom = -1; for (let y = h - 1; y >= 0; y--) if (rows[y]) { bottom = y; break; }
    if (top < 0 || bottom - top < 20) return null;
    const ht = bottom - top;
    const band = (f0, f1) => rows.slice(top + Math.round(ht * f0), top + Math.round(ht * f1)).filter(Boolean);
    const mids = band(0.15, 0.95).map(([l, r]) => (l + r) / 2);
    const widths = band(0.2, 0.42).map(([l, r]) => r - l);
    if (!mids.length || !widths.length) return null;
    return { top: top / k, bottom: (bottom + 1) / k, height: (ht + 1) / k, cx: median(mids) / k, width: median(widths) / k };
  }
})();
