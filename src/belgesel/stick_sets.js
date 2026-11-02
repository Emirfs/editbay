// Episode-09 sets and items for the "stick" shot type (stick.js dispatches here; same world as stick.js: 1920 x 1080
// at zoom 1, feet baseline y = 905, rooms: wall meets floor at y = 720). Self-contained on purpose (no import from
// stick.js, so no module cycle). Every key time is scene time S; `[[S, v]...]` tracks ease smoothly, a bare number holds.
//
// Sets (shot field `set`):
//   sea      water with slow animated waves, horizon y 430.
//            tone   'dusk' (default) | 'night' (stars, moon) | 'dawn'
//            view   'far' (default: small island silhouette with low sanatorium buildings on the horizon at islandX)
//                   | 'pier' (wooden admission pier: deck top y 880 from x 700 to the right edge, water to the left,
//                   island hillside behind; actors stand on the deck with y: 880)
//                   | 'strait' (narrow strait: mainland left up to x ≈ 640, island right from x ≈ 1280, shore/road
//                   level y ≈ 540; a `bridge` item at x 960, y 540 spans it)
//            islandX  view 'far': island centre x (default 1250)
//            fx.fog   true | {amount: 0..1.5} | keys [[S, v]...]: drifting fog bands over the water (and the actors)
//   train    interior of a 1950s Japanese train car. Facing bench seats: seat surface y 760, centred at x 620 (faces
//            right, backrest on its left) and x 1300 (faces left, backrest on its right); sit with
//            {sit: 1, seat: 760, feet: [x ± 90, 905]}. Window band y 260..560 (x 150..1770 in four panes) with the
//            landscape scrolling past right -> left. speed: 1 (0 = standing in a station). Ceiling lamps sway.
//   ward     plain sanatorium room: plaster wall, wooden floor from y 720, shoji window x 1150..1650 (y 190..610)
//            with soft daylight spilling on the floor. night: true -> dark blue paper + a warm paper floor lamp at
//            x 380. table: true -> a low table at x 960 (top y 800, x 780..1140) drawn in front of the actors
//            (sit behind it on the floor: {sit: 1, seat: 880, feet: [x, 905]}).
//   campus   1938 Harvard: dim brick facade with tall windows (a few lit), dusk sky, autumn tree at x 1560 with a
//            few leaves falling, a pale path from the doorway (x 900) down toward the camera; ground y 720..
//
// Items (`items[]`, item-local after stick.js translates to (x, y) and scales by s):
//   boat     small wooden boat bobbing on the water; keys: [[S, {x}]...] move it (x overrides item x). Deck (where
//            passengers stand) = item y − 30 (at s 1): give passengers the same x keys and y: item y − 30.
//            e.g. {kind:'boat', x: 400, y: 910} on the 'pier' view, passengers y 880.
//   bridge   road bridge across the strait, centred on (x, y) = road deck top, spans x − 700 .. x + 700 (at s 1);
//            build: [[S, v]...] | v (0..1, default 1) draws it left to right with a scaffold at the leading edge.
import { createCanvas } from '@napi-rs/canvas';
import { clamp, ease, lerp, rng, TAU } from '../lib/util.js';

const FLOOR = 905, HORIZON = 430, WALL = 720;
const LX = -640, LY = -360, LW = 3200, LH = 1800;
const YEL = '#f5c84b';

const smooth = (t) => ease.smooth(clamp(t));
function keyVal(K, t) {
  if (!Array.isArray(K)) return K;
  if (t <= K[0][0]) return K[0][1];
  for (let i = 1; i < K.length; i++) {
    if (t <= K[i][0]) {
      const [t0, a] = K[i - 1], [t1, b] = K[i];
      return lerp(a, b, smooth((t - t0) / Math.max(1e-6, t1 - t0)));
    }
  }
  return K[K.length - 1][1];
}
const fieldKey = (K, f) => K?.filter((k) => k[1]?.[f] != null).map(([t, v]) => [t, v[f]]);

const layers = new Map();
function layer(key, fn) {
  let c = layers.get(key);
  if (!c) {
    c = createCanvas(LW, LH);
    const g = c.getContext('2d');
    g.translate(-LX, -LY);
    fn(g);
    layers.set(key, c);
  }
  return c;
}
const drawLayer = (ctx, c) => ctx.drawImage(c, LX, LY, LW, LH);
const fillWorld = (ctx, color, y0 = -3000, y1 = 4000) => { ctx.fillStyle = color; ctx.fillRect(-4000, y0, 12000, y1 - y0); };
const glow = (g, x, y, r, rgb, a) => {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
};
function poly(g, pts, fill) {
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) g.lineTo(x, y);
  if (fill) { g.closePath(); g.fillStyle = fill; g.fill(); } else g.stroke();
}
function falloff(ctx, x, y, r0, r1, dark) {
  const g = ctx.createRadialGradient(x, y, r0, x, y, r1);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${dark})`);
  ctx.fillStyle = g; ctx.fillRect(-4000, -3000, 12000, 8000);
}
const dim = (ctx, on) => { if (on < 1) { ctx.fillStyle = `rgba(0,0,0,${(1 - on) * 0.5})`; ctx.fillRect(-4000, -3000, 12000, 8000); } };

// ---------------------------------------------------------------------------------------------- sea
const SEA_TONE = {
  dusk: { sky: ['#0d1024', '#2a2340', '#6a4450'], sun: '255,170,110', water: ['#1b1a2c', '#0b0c16'], hill: '#0a0b13', wave: '200,170,170', lit: '255,200,120' },
  night: { sky: ['#03050b', '#0a1020', '#151d33'], sun: '170,190,230', water: ['#0e1424', '#06080f'], hill: '#05070c', wave: '150,170,210', lit: '255,205,130' },
  dawn: { sky: ['#1c2638', '#5a6478', '#c49a82'], sun: '255,210,160', water: ['#3a4152', '#151a25'], hill: '#1a1e29', wave: '235,215,200', lit: '255,215,150' },
};
const toneOf = (p) => SEA_TONE[p.tone ?? 'dusk'] ?? SEA_TONE.dusk;

function seaSky(g, T, tone) {
  const sky = g.createLinearGradient(0, LY, 0, HORIZON);
  sky.addColorStop(0, T.sky[0]); sky.addColorStop(0.6, T.sky[1]); sky.addColorStop(1, T.sky[2]);
  g.fillStyle = sky; g.fillRect(LX, LY, LW, HORIZON - LY);
  const r = rng(41);
  if (tone === 'night') {
    for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(230,235,255,${0.25 + 0.6 * r()})`; g.fillRect(LX + r() * LW, LY + r() * (HORIZON - LY - 60), 2, 2); }
    glow(g, 520, 150, 160, '210,220,255', 0.18);
    g.fillStyle = '#e9ecf2'; g.beginPath(); g.arc(520, 150, 30, 0, TAU); g.fill();
  } else {
    glow(g, 400, HORIZON, 700, T.sun, 0.35);
    g.fillStyle = `rgba(${T.sun},0.85)`; g.beginPath(); g.arc(400, HORIZON + 6, 34, Math.PI, TAU); g.fill();
  }
  const w = g.createLinearGradient(0, HORIZON, 0, LY + LH);
  w.addColorStop(0, T.water[0]); w.addColorStop(1, T.water[1]);
  g.fillStyle = w; g.fillRect(LX, HORIZON, LW, LY + LH - HORIZON);
  if (tone !== 'night') { // sun glitter on the water: short horizontal glints, widening and fading toward the camera
    const gr = rng(77);
    for (let i = 0; i < 140; i++) {
      const u = gr(), y = HORIZON + 4 + u * u * 520, spread = 20 + u * 260, x = 400 + (gr() - 0.5) * 2 * spread;
      g.fillStyle = `rgba(${T.sun},${0.35 * (1 - u) + 0.05})`; g.fillRect(x, y, 6 + u * 40, 1.5 + u * 2);
    }
  }
}
/** Island: hill silhouette + low sanatorium blocks with a few warm windows, base on the horizon. */
function island(g, cx, base, sc, T) {
  poly(g, [[cx - 330 * sc, base], [cx - 220 * sc, base - 40 * sc], [cx - 90 * sc, base - 78 * sc], [cx + 40 * sc, base - 92 * sc],
    [cx + 170 * sc, base - 60 * sc], [cx + 300 * sc, base - 26 * sc], [cx + 380 * sc, base]], T.hill);
  const r = rng(Math.round(cx));
  for (const [dx, w, h] of [[-200, 70, 16], [-120, 90, 20], [-20, 60, 18], [50, 110, 22], [170, 70, 14]]) {
    const x = cx + dx * sc, y = base - (dx < 0 ? 40 + dx * -0.1 : 70 - dx * 0.25) * sc;
    g.fillStyle = T.hill; g.fillRect(x, y - h * sc, w * sc, h * sc + 30 * sc);
    for (let k = 0; k < w / 16; k++) if (r() < 0.45) { g.fillStyle = `rgba(${T.lit},0.8)`; g.fillRect(x + (6 + k * 16) * sc, y - h * sc * 0.6, 4 * sc, 4 * sc); }
  }
}
function seaFarLayer(p) {
  const T = toneOf(p);
  return (g) => { seaSky(g, T, p.tone ?? 'dusk'); island(g, p.islandX ?? 1250, HORIZON + 2, 0.55, T); };
}
function seaPierLayer(p) {
  const T = toneOf(p);
  return (g) => {
    seaSky(g, T, p.tone ?? 'dusk');
    // island hillside behind the pier, filling the right side
    poly(g, [[900, HORIZON + 4], [1150, 300], [1500, 220], [1900, 180], [LX + LW, 170], [LX + LW, 520], [900, 520]], T.hill);
    const r = rng(9);
    for (const [x, y, w, h] of [[1260, 300, 140, 36], [1460, 255, 180, 44], [1700, 228, 120, 40], [1900, 210, 220, 50]]) {
      g.fillStyle = '#05060a'; g.fillRect(x, y - h, w, h); poly(g, [[x - 10, y - h], [x + w / 2, y - h - 18], [x + w + 10, y - h]], '#05060a');
      for (let k = 0; k < w / 22; k++) if (r() < 0.55) { g.fillStyle = `rgba(${T.lit},0.75)`; g.fillRect(x + 8 + k * 22, y - h * 0.6, 7, 9); }
    }
    // shore line where the hill meets the water
    g.fillStyle = shadeRgb(T.hill, 1.6); g.fillRect(900, 516, LX + LW - 900, 4);
  };
}
function shadeRgb(hex, k) {
  const n = parseInt(hex.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => clamp(Math.round(v * k), 0, 255));
  return `rgb(${c.join(',')})`;
}
function pierDeck(g) { // drawn behind the actors, after the waves: posts into the water, planks, front edge
  g.fillStyle = '#1a130e';
  for (let x = 740; x < LX + LW; x += 170) g.fillRect(x, 905, 22, 300);
  g.fillStyle = '#3a2c20'; g.fillRect(700, 862, LX + LW - 700, 20); // far edge strip of the deck surface
  g.fillStyle = '#4a3828'; g.fillRect(700, 880, LX + LW - 700, 6); // deck top line (feet)
  g.fillStyle = '#2a1f16'; g.fillRect(700, 886, LX + LW - 700, 30); // front beam
  g.strokeStyle = '#1b140e'; g.lineWidth = 3;
  for (let x = 760; x < LX + LW; x += 64) { g.beginPath(); g.moveTo(x, 862); g.lineTo(x - 4, 882); g.stroke(); }
  g.fillStyle = 'rgba(255,220,170,0.18)'; g.fillRect(700, 880, LX + LW - 700, 2);
  // mooring posts on the near edge
  for (const x of [760, 1500]) { g.fillStyle = '#2e2218'; g.fillRect(x - 12, 800, 24, 90); g.fillStyle = '#4a3828'; g.fillRect(x - 14, 796, 28, 8); }
}
function seaStraitLayer(p) {
  const T = toneOf(p);
  return (g) => {
    seaSky(g, T, p.tone ?? 'dusk');
    island(g, 1500, HORIZON + 2, 0.32, T); // more of the island far behind
    // mainland left: hill and shore at road level 540
    poly(g, [[LX, 330], [100, 300], [380, 380], [560, 470], [640, 540], [660, 552], [LX, 552]], shadeRgb(T.hill, 1.25));
    // island right
    poly(g, [[1280, 540], [1330, 450], [1480, 380], [1700, 330], [LX + LW, 310], [LX + LW, 552], [1270, 552]], shadeRgb(T.hill, 1.1));
    const r = rng(17);
    for (let i = 0; i < 7; i++) { const x = 1420 + i * 90 + r() * 30, y = 420 - i * 12; g.fillStyle = '#05060a'; g.fillRect(x, y - 24, 60, 24); if (r() < 0.6) { g.fillStyle = `rgba(${T.lit},0.7)`; g.fillRect(x + 10, y - 15, 6, 6); } }
    g.fillStyle = shadeRgb(T.hill, 1.8); g.fillRect(LX, 536, 660 - LX, 5); g.fillRect(1280, 536, LX + LW - 1280, 5);
  };
}
function seaWaves(ctx, S, T, x0 = -1200, x1 = 3200) {
  ctx.save(); ctx.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const u = i / 45, y = HORIZON + 6 + (u * u) * 900, a = 0.05 + 0.13 * u, amp = 1 + 7 * u, len = 26 + 140 * u;
    ctx.strokeStyle = `rgba(${T.wave},${a})`; ctx.lineWidth = 1 + 2.5 * u;
    const drift = S * (8 + 30 * u) * (i % 2 ? 1 : -1);
    for (let x = x0 + ((drift + i * 97) % (len * 3)); x < x1; x += len * 3) {
      const yy = y + Math.sin(S * 0.9 + x * 0.004 + i) * amp;
      ctx.beginPath(); ctx.moveTo(x, yy); ctx.quadraticCurveTo(x + len / 2, yy - amp * 0.7, x + len, yy); ctx.stroke();
    }
  }
  ctx.restore();
}
function seaFog(ctx, p, S) {
  const f = p.fx?.fog;
  if (!f) return;
  const amt = f === true ? 1 : typeof f === 'object' && !Array.isArray(f) ? (f.amount ?? 1) : keyVal(f, S);
  if (amt <= 0) return;
  const T = toneOf(p), rgb = p.tone === 'night' ? '120,130,155' : p.tone === 'dawn' ? '215,210,205' : '150,135,150';
  const g = ctx.createLinearGradient(0, 200, 0, 1000);
  g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(0.35, `rgba(${rgb},${0.28 * amt})`); g.addColorStop(1, `rgba(${rgb},${0.08 * amt})`);
  ctx.fillStyle = g; ctx.fillRect(-4000, 200, 12000, 800);
  for (let i = 0; i < 7; i++) { // drifting banks
    const x = ((i * 520 + S * (18 + i * 4)) % 3600) - 900, y = 380 + (i % 3) * 140 + Math.sin(S * 0.3 + i) * 10;
    ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.22);
    glow(ctx, 0, 0, 520, rgb, 0.22 * amt); ctx.restore();
  }
  void T;
}
const sea = {
  bg: '#141626',
  back(ctx, p, S) {
    const T = toneOf(p), view = p.view ?? 'far';
    fillWorld(ctx, T.sky[0]); fillWorld(ctx, T.water[1], LY + LH);
    const make = view === 'pier' ? seaPierLayer : view === 'strait' ? seaStraitLayer : seaFarLayer;
    drawLayer(ctx, layer(`sea-${view}-${p.tone ?? 'dusk'}-${p.islandX ?? 1250}`, make(p)));
    seaWaves(ctx, S, T, -1200, view === 'pier' ? 700 + 200 : 3200);
    if (view === 'pier') { ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0)'; pierDeck(ctx); ctx.restore(); }
  },
  light(ctx, p, S, on) {
    seaFog(ctx, p, S);
    if (p.tone === 'night') falloff(ctx, 960, 620, 300, 1300, 0.35);
    dim(ctx, on);
  },
};

// ---------------------------------------------------------------------------------------------- train
const TR = { wall: '#2a2b24', wallDark: '#1d1e19', wood: '#3b2a1d', woodDark: '#24190f', seat: '#3d4a3c', seatDark: '#283126', floor: '#1b1a17' };
const PANES = [[150, 520], [560, 930], [990, 1360], [1400, 1770]];
function trainLayer(g) {
  g.fillStyle = TR.wall; g.fillRect(LX, LY, LW, WALL - LY);
  g.fillStyle = TR.wallDark; g.fillRect(LX, LY, LW, 120 - LY); // ceiling
  g.fillStyle = '#34352d'; g.fillRect(LX, 112, LW, 10);
  g.fillStyle = TR.wood; g.fillRect(LX, 580, LW, 140); // wainscot
  g.fillStyle = TR.woodDark; g.fillRect(LX, 576, LW, 8);
  // luggage racks
  g.strokeStyle = '#4a4b42'; g.lineWidth = 4;
  for (const y of [180, 196]) { g.beginPath(); g.moveTo(LX, y); g.lineTo(LX + LW, y); g.stroke(); }
  for (let x = 120; x < 1900; x += 60) { g.lineWidth = 2; g.beginPath(); g.moveTo(x, 180); g.lineTo(x, 214); g.stroke(); }
  // window frames (holes are cut in the layer so the scrolling landscape shows through)
  g.fillStyle = TR.woodDark;
  for (const [a, b] of PANES) { g.fillRect(a - 16, 244, b - a + 32, 332); }
  g.globalCompositeOperation = 'destination-out';
  for (const [a, b] of PANES) g.fillRect(a, 260, b - a, 300);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = TR.wood; for (const [a, b] of PANES) g.fillRect(a - 18, 556, b - a + 36, 16); // sills
  g.fillStyle = TR.woodDark; for (const [a, b] of PANES) g.fillRect(a, 395, b - a, 6); // sash bar
  // floor
  const fl = g.createLinearGradient(0, WALL, 0, LY + LH);
  fl.addColorStop(0, '#151411'); fl.addColorStop(1, '#22201b');
  g.fillStyle = fl; g.fillRect(LX, WALL, LW, LY + LH - WALL);
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
  for (let y = WALL + 26; y < LY + LH; y += 26 + (y - WALL) * 0.12) { g.beginPath(); g.moveTo(LX, y); g.lineTo(LX + LW, y); g.stroke(); }
  // benches: seat x ± 160, cushion top 760, backrest on the outer side
  for (const [cx, side] of [[620, -1], [1300, 1]]) {
    const bx = cx + side * 175;
    g.fillStyle = TR.seatDark; g.fillRect(bx - 22, 470, 44, 330); // backrest
    g.fillStyle = TR.seat; rr(g, bx - 18, 474, 36, 300, 10); g.fill();
    g.fillStyle = TR.woodDark; g.fillRect(bx - 26, 462, 52, 14);
    g.fillStyle = TR.seatDark; g.fillRect(cx - 160, 760, 320, 50);
    g.fillStyle = TR.seat; rr(g, cx - 164, 750, 328, 30, 10); g.fill();
    g.fillStyle = 'rgba(255,230,180,0.12)'; g.fillRect(cx - 156, 752, 312, 3);
    g.fillStyle = TR.woodDark; g.fillRect(cx - 150, 806, 300, 99);
    g.fillStyle = '#0f0e0c'; g.fillRect(cx - 130, 820, 260, 85);
  }
}
function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function trainView(ctx, S, speed) {
  ctx.save();
  ctx.beginPath(); for (const [a, b] of PANES) ctx.rect(a, 260, b - a, 300); ctx.clip();
  const sky = ctx.createLinearGradient(0, 260, 0, 560);
  sky.addColorStop(0, '#6f7f8c'); sky.addColorStop(1, '#b9b39b');
  ctx.fillStyle = sky; ctx.fillRect(100, 250, 1720, 320);
  const L = (k) => S * speed * k;
  // far mountains (slow)
  ctx.fillStyle = '#5d6a6c';
  ctx.beginPath(); ctx.moveTo(0, 560);
  for (let x = 0; x <= 1920; x += 20) { const w = x + L(30); ctx.lineTo(x, 420 - 50 * Math.sin(w * 0.004) - 25 * Math.sin(w * 0.011 + 1)); }
  ctx.lineTo(1920, 560); ctx.fill();
  // rice fields
  ctx.fillStyle = '#6c7552'; ctx.fillRect(100, 470, 1720, 100);
  ctx.strokeStyle = 'rgba(40,45,30,0.4)'; ctx.lineWidth = 2;
  for (let i = 0; i < 18; i++) { const x = ((i * 140 - L(160)) % 2520 + 2520) % 2520 - 300; ctx.beginPath(); ctx.moveTo(x, 470); ctx.lineTo(x - 120, 560); ctx.stroke(); }
  // near poles + trees (fast)
  for (let i = 0; i < 6; i++) {
    const x = ((i * 420 - L(900)) % 2520 + 2520) % 2520 - 300;
    ctx.fillStyle = '#2b2a24'; ctx.fillRect(x, 270, 10, 300);
    ctx.fillRect(x - 30, 290, 70, 6);
  }
  ctx.strokeStyle = 'rgba(30,30,25,0.6)'; ctx.lineWidth = 1.5;
  for (const y of [300, 312]) { ctx.beginPath(); ctx.moveTo(100, y); ctx.lineTo(1820, y + 8); ctx.stroke(); }
  for (let i = 0; i < 9; i++) {
    const x = ((i * 300 + 150 - L(620)) % 2700 + 2700) % 2700 - 400;
    ctx.fillStyle = '#3c4a34'; ctx.beginPath(); ctx.ellipse(x, 500, 70, 60, 0, 0, TAU); ctx.fill();
  }
  // glass sheen
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (const [a] of PANES) poly(ctx, [[a + 40, 260], [a + 120, 260], [a + 20, 560], [a - 60, 560]], 'rgba(255,255,255,0.05)');
  ctx.restore();
}
const LAMPS = [480, 960, 1440];
const lampSway = (S, i) => Math.sin(S * 1.4 + i * 0.7) * 0.07 + Math.sin(S * 3.1 + i) * 0.015;
const train = {
  bg: TR.wall,
  back(ctx, p, S) {
    fillWorld(ctx, TR.wallDark); fillWorld(ctx, '#22201b', LY + LH);
    trainView(ctx, S, p.speed ?? 1);
    drawLayer(ctx, layer('train', trainLayer));
    for (let i = 0; i < LAMPS.length; i++) {
      const a = lampSway(S, i), px = LAMPS[i], py = 122, len = 70, lx = px + Math.sin(a) * len, ly = py + Math.cos(a) * len;
      ctx.strokeStyle = '#151510'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(lx, ly); ctx.stroke();
      ctx.save(); ctx.translate(lx, ly); ctx.rotate(-a);
      glow(ctx, 0, 6, 70, '255,225,170', 0.35);
      poly(ctx, [[-44, 2], [44, 2], [24, -20], [-24, -20]], '#6a604c');
      ctx.fillStyle = '#fff1cf'; ctx.beginPath(); ctx.arc(0, 8, 14, 0, TAU); ctx.fill();
      ctx.restore();
    }
  },
  light(ctx, p, S, on) {
    for (let i = 0; i < LAMPS.length; i++) {
      const a = lampSway(S, i), lx = LAMPS[i] + Math.sin(a) * 70 + Math.sin(a) * 300;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.translate(lx, 520); ctx.scale(1, 1.5); glow(ctx, 0, 0, 420, '255,215,150', 0.06 * on); ctx.restore();
    }
    falloff(ctx, 960, 560, 380, 1400, 0.45);
    dim(ctx, on);
  },
};

// ---------------------------------------------------------------------------------------------- ward
const WARD = { wall: '#2e2a25', wallNight: '#191a1f', floor: '#3a2b1f', floorNight: '#1f1912' };
function shoji(g, night) {
  const x0 = 1150, x1 = 1650, y0 = 190, y1 = 610;
  g.fillStyle = night ? '#1f2636' : '#e9dfc6'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  if (!night) { const pg = g.createRadialGradient(1400, 400, 30, 1400, 400, 320); pg.addColorStop(0, 'rgba(255,250,235,0.9)'); pg.addColorStop(1, 'rgba(255,250,235,0)'); g.fillStyle = pg; g.fillRect(x0, y0, x1 - x0, y1 - y0); }
  else { g.fillStyle = 'rgba(160,180,220,0.12)'; g.fillRect(x0, y0, x1 - x0, y1 - y0); }
  g.strokeStyle = night ? '#0f1016' : '#5b4630'; g.lineWidth = 5;
  for (let x = x0; x <= x1; x += 62.5) { g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke(); }
  for (let y = y0; y <= y1; y += 70) { g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); }
  g.lineWidth = 14; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
  g.lineWidth = 8; g.beginPath(); g.moveTo(1400, y0); g.lineTo(1400, y1); g.stroke();
  if (!night) { // a branch shadow on the paper
    g.strokeStyle = 'rgba(90,80,60,0.25)'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(1650, 250); g.quadraticCurveTo(1500, 270, 1420, 340); g.stroke();
    g.lineWidth = 3; g.beginPath(); g.moveTo(1520, 280); g.lineTo(1480, 230); g.stroke();
  }
}
function wardLayer(night) {
  return (g) => {
    g.fillStyle = night ? WARD.wallNight : WARD.wall; g.fillRect(LX, LY, LW, WALL - LY);
    const r = rng(5);
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,240,220'},0.012)`; g.fillRect(LX + r() * LW, LY + r() * (WALL - LY), 60 + r() * 200, 30 + r() * 120); }
    g.fillStyle = night ? '#121216' : '#241e18'; g.fillRect(LX, 90, LW, 14); // picture rail
    shoji(g, night);
    g.fillStyle = night ? '#101013' : '#1e1913'; g.fillRect(LX, WALL - 26, LW, 30); // skirting
    const fl = g.createLinearGradient(0, WALL, 0, LY + LH);
    fl.addColorStop(0, night ? '#151210' : '#2c2118'); fl.addColorStop(1, night ? WARD.floorNight : WARD.floor);
    g.fillStyle = fl; g.fillRect(LX, WALL, LW, LY + LH - WALL);
    g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 2;
    for (let y = WALL + 22; y < LY + LH; y += 22 + (y - WALL) * 0.14) { g.beginPath(); g.moveTo(LX, y); g.lineTo(LX + LW, y); g.stroke(); }
    if (!night) { g.globalAlpha = 0.13; poly(g, [[1150, WALL], [1650, WALL], [1500, 1300], [700, 1300]], '#fff1d0'); g.globalAlpha = 1; }
    else { // paper floor lamp at x 380
      g.fillStyle = '#2a1c10'; g.fillRect(372, 760, 16, 145);
      g.fillStyle = '#f2d39a'; rr(g, 330, 640, 100, 130, 12); g.fill();
      g.strokeStyle = '#6b4a28'; g.lineWidth = 3; for (const y of [672, 704, 736]) { g.beginPath(); g.moveTo(330, y); g.lineTo(430, y); g.stroke(); }
    }
  };
}
function wardTable(g) {
  g.fillStyle = '#2a1d12'; g.fillRect(800, 810, 20, 95); g.fillRect(1100, 810, 20, 95);
  g.fillStyle = '#4a3422'; rr(g, 780, 796, 360, 18, 4); g.fill();
  g.fillStyle = '#5e4630'; g.fillRect(784, 796, 352, 4);
  g.fillStyle = '#20160d'; g.fillRect(790, 814, 340, 10);
}
const ward = {
  bg: WARD.wall,
  back(ctx, p) {
    const n = !!p.night;
    fillWorld(ctx, n ? WARD.wallNight : WARD.wall); fillWorld(ctx, n ? WARD.floorNight : WARD.floor, LY + LH);
    drawLayer(ctx, layer(`ward-${n}`, wardLayer(n)));
  },
  front(ctx, p) { if (p.table) wardTable(ctx); },
  light(ctx, p, S, on) {
    if (p.night) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; glow(ctx, 380, 705, 520, '255,190,110', 0.16 * on); ctx.restore();
      falloff(ctx, 520, 650, 260, 1300, 0.62);
    } else {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; glow(ctx, 1400, 420, 700, '255,240,215', 0.07 * on); ctx.restore();
      falloff(ctx, 1250, 450, 320, 1500, 0.45);
    }
    dim(ctx, on);
  },
};

// ---------------------------------------------------------------------------------------------- campus
const CAMPUS_TREE = 1560;
function campusLayer(g) {
  const sky = g.createLinearGradient(0, LY, 0, 400);
  sky.addColorStop(0, '#0e1220'); sky.addColorStop(1, '#3a3346');
  g.fillStyle = sky; g.fillRect(LX, LY, LW, 760 - LY);
  // facade
  const fx0 = 180, fx1 = 1440, top = 80;
  g.fillStyle = '#3a2420'; g.fillRect(fx0, top, fx1 - fx0, WALL - top);
  g.fillStyle = '#2b1a17'; g.fillRect(fx0 - 14, top - 20, fx1 - fx0 + 28, 24); // cornice
  poly(g, [[fx0 - 14, top - 20], [(fx0 + fx1) / 2, top - 110], [fx1 + 14, top - 20]], '#2b1a17');
  const r = rng(38);
  g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1.5;
  for (let y = top + 10; y < WALL; y += 14) { g.beginPath(); g.moveTo(fx0, y); g.lineTo(fx1, y); g.stroke(); }
  for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '90,50,40' : '20,10,8'},0.25)`; g.fillRect(fx0 + r() * (fx1 - fx0), top + r() * (WALL - top), 22, 7); }
  // tall windows, a few lit
  for (const x of [260, 420, 580, 1120, 1280]) for (const [y, h] of [[140, 200], [420, 220]]) {
    const lit = r() < 0.35;
    g.fillStyle = '#1e1414'; rr(g, x - 6, y - 6, 92, h + 12, 40); g.fill();
    g.fillStyle = lit ? '#c99a52' : '#141826'; rr(g, x, y, 80, h, 36); g.fill();
    if (lit) glow(g, x + 40, y + h / 2, 160, '255,190,110', 0.12);
    g.strokeStyle = '#1e1414'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(x + 40, y + 10); g.lineTo(x + 40, y + h); g.moveTo(x, y + h * 0.55); g.lineTo(x + 80, y + h * 0.55); g.stroke();
    g.fillStyle = '#4a3029'; g.fillRect(x - 10, y + h + 6, 100, 10);
  }
  // doorway (x 900) with steps
  g.fillStyle = '#1e1414'; rr(g, 830, 380, 140, 340, 70); g.fill();
  g.fillStyle = '#5a3f22'; rr(g, 846, 396, 108, 324, 54); g.fill();
  glow(g, 900, 560, 220, '255,200,120', 0.14);
  for (const [x, w] of [[760, 280]]) { g.fillStyle = '#4a4440'; g.fillRect(x, 700, w, 20); g.fillStyle = '#3b3532'; g.fillRect(x - 30, 716, w + 60, 14); }
  for (const x of [700, 1100]) { g.fillStyle = '#4a3029'; g.fillRect(x, top, 30, WALL - top); }
  // ground: grass + the path toward the camera
  const gr = g.createLinearGradient(0, WALL, 0, LY + LH);
  gr.addColorStop(0, '#1b1e16'); gr.addColorStop(1, '#262a1d');
  g.fillStyle = gr; g.fillRect(LX, WALL, LW, LY + LH - WALL);
  poly(g, [[820, 730], [980, 730], [1400, LY + LH], [400, LY + LH]], '#5b554a');
  g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = 2;
  for (let y = 760; y < LY + LH; y += 30 + (y - 730) * 0.15) { const u = (y - 730) / (LY + LH - 730); g.beginPath(); g.moveTo(lerp(820, 400, u), y); g.lineTo(lerp(980, 1400, u), y); g.stroke(); }
  // fallen leaves on the grass
  for (let i = 0; i < 90; i++) { const x = 1200 + r() * 800, y = 740 + r() * 300; g.fillStyle = ['#a2541f', '#c07a2a', '#7a3a1a'][i % 3]; g.beginPath(); g.ellipse(x, y, 7, 3.5, r() * 3, 0, TAU); g.fill(); }
  // tree
  g.strokeStyle = '#1a120d'; g.lineCap = 'round';
  g.lineWidth = 34; poly(g, [[CAMPUS_TREE, 905], [CAMPUS_TREE - 10, 600], [CAMPUS_TREE + 20, 420]]);
  for (const [a, b, w] of [[[CAMPUS_TREE - 8, 600], [CAMPUS_TREE - 180, 380], 16], [[CAMPUS_TREE + 10, 500], [CAMPUS_TREE + 200, 330], 14], [[CAMPUS_TREE + 20, 420], [CAMPUS_TREE - 40, 200], 12]]) {
    g.lineWidth = w; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
  }
  for (let i = 0; i < 220; i++) { // crown: many small dull clumps, darker underneath
    const a = r() * TAU, d = Math.sqrt(r()), x = CAMPUS_TREE + Math.cos(a) * 280 * d, y = 320 + Math.sin(a) * 160 * d;
    const low = y > 360;
    g.fillStyle = low ? ['#5e2c16', '#6e3a1a'][i % 2] : ['#9a4e1e', '#b0702c', '#7c3a18', '#c08a3a'][i % 4];
    g.beginPath(); g.ellipse(x, y, 16 + r() * 18, 11 + r() * 12, r() * 3, 0, TAU); g.fill();
  }
}
const campus = {
  bg: '#3a2420',
  back(ctx) { fillWorld(ctx, '#0e1220'); fillWorld(ctx, '#262a1d', LY + LH); drawLayer(ctx, layer('campus', campusLayer)); },
  light(ctx, p, S, on) {
    for (let i = 0; i < 7; i++) { // a few leaves falling from the tree, looping
      const per = 6 + (i % 3) * 1.7, u = (((S + i * 2.3) % per) + per) % per / per;
      const x = CAMPUS_TREE - 220 + i * 70 + Math.sin(u * TAU * 1.5 + i) * 60 + u * 80, y = 360 + u * 560;
      ctx.save(); ctx.globalAlpha = Math.min(1, (1 - u) * 5) * 0.9; ctx.translate(x, y); ctx.rotate(Math.sin(u * TAU * 2 + i) * 1.2);
      ctx.fillStyle = ['#c0702a', '#a2541f', '#d39a3a'][i % 3]; ctx.beginPath(); ctx.ellipse(0, 0, 9, 4.5, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    falloff(ctx, 900, 600, 320, 1450, 0.5);
    dim(ctx, on);
  },
};

export const SETS_09 = { sea, train, ward, campus };
export const VIEWS_09 = { sea: ['far', 'pier', 'strait'] };

// ---------------------------------------------------------------------------------------------- items
function boat(ctx, it, S) {
  const s = it.s ?? 1, kx = fieldKey(it.keys, 'x'), x = kx?.length ? keyVal(kx, S) : (it.x ?? 960);
  ctx.translate((x - (it.x ?? 960)) / s, Math.sin(S * 1.6 + (it.x ?? 0)) * 2.5);
  ctx.rotate(Math.sin(S * 1.1) * 0.015);
  // hull (side view): gunwale = deck line at -30
  poly(ctx, [[-230, -30], [230, -30], [200, 30], [-180, 34], [-238, -6]], '#6a4c33');
  ctx.fillStyle = '#9a7650'; ctx.fillRect(-232, -32, 464, 8);
  ctx.strokeStyle = '#22180f'; ctx.lineWidth = 3;
  for (const y of [-8, 14]) { ctx.beginPath(); ctx.moveTo(-226, y); ctx.lineTo(214, y); ctx.stroke(); }
  // little cabin roof at the stern + oar
  ctx.strokeStyle = '#2a1d12'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(200, -34); ctx.lineTo(300, 60); ctx.stroke();
  // waterline: water laps over the lower hull
  ctx.fillStyle = 'rgba(20,24,40,0.6)'; ctx.fillRect(-260, 16, 520, 40);
  ctx.strokeStyle = 'rgba(210,200,200,0.25)'; ctx.lineWidth = 2;
  ctx.beginPath(); for (let k = -260; k <= 260; k += 20) ctx.lineTo(k, 14 + Math.sin(S * 3 + k * 0.05) * 2); ctx.stroke();
}
function bridgeItem(ctx, it, S) {
  const b = clamp(it.build == null ? 1 : keyVal(it.build, S)), x0 = -700, x1 = 700, edge = lerp(x0, x1, b);
  if (b <= 0) return;
  ctx.save();
  ctx.beginPath(); ctx.rect(x0 - 20, -400, edge - x0 + 20, 1000); ctx.clip();
  // piers down into the water
  for (const px of [-350, 0, 350]) { ctx.fillStyle = '#2a2a30'; ctx.fillRect(px - 16, 10, 32, 210); ctx.fillStyle = '#3a3a42'; ctx.fillRect(px - 22, 200, 44, 20); }
  // arch truss
  ctx.strokeStyle = '#8a8c94'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(-500, 0); ctx.quadraticCurveTo(0, -260, 500, 0); ctx.stroke();
  ctx.lineWidth = 3;
  for (let k = -440; k <= 440; k += 55) { const u = (k + 500) / 1000, yy = -260 * 2 * u * (1 - u) * 2 / 1; ctx.beginPath(); ctx.moveTo(k, yy * 0.5); ctx.lineTo(k, 0); ctx.stroke(); }
  // deck
  ctx.fillStyle = '#b8b6ae'; ctx.fillRect(x0, -6, x1 - x0, 8);
  ctx.fillStyle = '#4a4a52'; ctx.fillRect(x0, 2, x1 - x0, 18);
  ctx.strokeStyle = '#6a6c74'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0, -26); ctx.lineTo(x1, -26); ctx.stroke();
  for (let k = x0; k <= x1; k += 40) { ctx.beginPath(); ctx.moveTo(k, -26); ctx.lineTo(k, -6); ctx.stroke(); }
  ctx.restore();
  if (b < 1) { // scaffold + a working light at the leading edge
    ctx.strokeStyle = YEL; ctx.globalAlpha = 0.8; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(edge, -120); ctx.lineTo(edge, 20); ctx.moveTo(edge - 40, -120); ctx.lineTo(edge + 30, -120); ctx.lineTo(edge, -80); ctx.stroke();
    ctx.globalAlpha = 1; glow(ctx, edge, -100, 90, '255,210,120', 0.35);
  }
}
export const ITEMS_09 = { boat, bridge: bridgeItem };
