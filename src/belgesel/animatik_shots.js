// 04 animatic (kaba animatik): blocking-level scenes for judging meaning and rhythm before any polish. Flat muted
// fills, one accent (the rock's light), no paper grain, no texture. Continuity across shots and cuts is declarative:
// every segment carries `clock` = scene seconds at its own start, so scene time S = clock + t and one body motion /
// one world state runs on across hard cuts (cut on action). Scene times in props are scene seconds; the animatic
// generator (videolar/04-sisyphus-9-to-5/_onizleme/animatik/kur.py) fills them from build/<id>/timeline.json.
//   anSlate  {lines}                         title card between animatic moments
//   anPush   {clock, view, morph, floorAt,   one push that runs from the hill into the office (view: hands | wide |
//             restAt}                        track | feet | desk | deskClose; restAt = scene s he sits down)
//   anLoop   {clock, keys, zooms, ...}       the day as a strip of rooms the figure runs through, lap after lap
//   anPath   {clock, stopAt, lookAt, open}   the road of "later" signs; he stops, looks up, the 4:3 frame opens
import { clamp, ease, lerp, seg, TAU } from '../lib/util.js';
import { H, PM, W } from './look.js';
import { poseOf, rockPath, worker } from './sisyphus_shots.js';

const ACC = PM.accent;
const F = (w, s) => `${w} ${s}px Inter`;
const K = {
  ink: '#1c1d23', night: '#2a2d3b', hill: '#4b4553', hillFar: '#6b6474', dirt: '#3b3541', stone: '#77727c',
  wall: '#d8d2c6', wallDark: '#bdb6a8', floor: '#a9a294', seam: '#8f887b', desk: '#6f675e', deskDark: '#554e46',
  frame: '#f1ede5', line: '#6e675d', sign: '#e9e5dc', signInk: '#24252b', leaf: '#262a22',
};
const rgb3 = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const rgba = (hex, a) => `rgba(${rgb3(hex).join(',')},${clamp(a)})`;
const mix = (a, b, u) => `rgb(${rgb3(a).map((v, i) => Math.round(lerp(v, rgb3(b)[i], clamp(u)))).join(',')})`;
const hash = (n) => {
  let x = Math.imul(n | 0, 0x9e3779b1) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b) >>> 0;
  return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
};

/** World -> screen: (cx, cy) world point at the frame centre, zoom z. */
function view(ctx, cx, cy, z, draw) {
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(z, z);
  ctx.translate(-cx, -cy);
  draw();
  ctx.restore();
}
/** Parallax layer f (0 = fixed to the frame, 1 = subject plane). */
const far = (ctx, c, f, draw) => view(ctx, c.x * f, c.y * f, 1 + (c.z - 1) * f, draw);

function tag(ctx) {
  ctx.save();
  ctx.font = F(600, 17);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(20,20,24,0.45)';
  ctx.fillRect(28, 24, 228, 32);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText('ANİMATİK · kaba çizim', 40, 31);
  ctx.restore();
}

/** Rock with the accent rim on its lit (upper right) side. */
function rock(ctx, x, y, r, rot, glow = 1) {
  ctx.save();
  rockPath(ctx, x, y, r, rot, 0.8);
  ctx.fillStyle = K.stone;
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = 'rgba(20,16,30,0.28)';
  ctx.beginPath();
  ctx.arc(x - r * 0.45, y + r * 0.45, r * 1.05, 0, TAU);
  ctx.fill();
  ctx.restore();
  if (glow > 0) {
    const g = ctx.createLinearGradient(x + r * 0.7, y - r * 0.7, x - r * 0.1, y + r * 0.1);
    g.addColorStop(0, rgba(ACC, glow));
    g.addColorStop(1, rgba(ACC, 0));
    ctx.strokeStyle = g;
    ctx.lineWidth = r * 0.09;
    rockPath(ctx, x, y, r, rot, 0.8);
    ctx.stroke();
  }
}

function lightPool(ctx, x, y, r, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(ACC, a));
  g.addColorStop(1, rgba(ACC, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
}

// =============================================================================================================
// anSlate
// =============================================================================================================

function anSlate(ctx, t, d, p) {
  const [a = '', b = ''] = p.lines ?? [];
  ctx.fillStyle = '#101115';
  ctx.fillRect(0, 0, W, H);
  const u = ease.out(seg(t, 0, 0.5)), x = 300 - 24 * (1 - u) + 6 * t;
  ctx.globalAlpha = u * (1 - seg(t, d - 0.25, d));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = ACC;
  ctx.font = F(800, 120);
  ctx.fillText(a, x, 560);
  ctx.fillStyle = '#e9e6df';
  ctx.font = F(600, 46);
  ctx.fillText(b, x, 640);
  ctx.globalAlpha = 1;
  tag(ctx);
}

// =============================================================================================================
// anPush: one continuous push. The body (pose phase, lean, speed) runs on scene time across every cut; the world
// under it turns from hill to office (morph [S0, S1]), the floor turns to tiles from the planted foot (floorAt).
// =============================================================================================================

const PU = { s: 1.4, R: 118, off: 232, speed: 70, rate: 3.2 };

function pushState(S, p) {
  const [m0, m1] = p.morph ?? [4, 9];
  const m = ease.smooth(seg(S, m0, m1));
  return { m, X: PU.speed * S, k: 0.3 * (1 - m) };
}

function pushCam(view_, X, t) {
  const v = {
    hands: { x: X + 150, y: -170, z: 3.0 },
    wide: { x: X + 200, y: -250, z: 0.9 },
    track: { x: X + 110, y: -190, z: 1.45 },
    feet: { x: X + 20, y: -50, z: 2.5 },
  }[view_];
  if (!v) throw new Error(`anPush: view must be hands | wide | track | feet | desk (got ${JSON.stringify(view_)})`);
  return { ...v, z: v.z * (1 + 0.012 * t) };
}

function pushWorld(ctx, S, t, p) {
  const { m, X, k } = pushState(S, p);
  const c = pushCam(p.view, X, t);
  const gy = (x) => -k * (x - X);
  // sky (dawn) -> office wall
  const sg = ctx.createLinearGradient(0, 0, 0, H);
  sg.addColorStop(0, '#2f2e40');
  sg.addColorStop(0.75, '#b98f84');
  sg.addColorStop(1, '#d9b08f');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = rgba(K.wall, m);
  ctx.fillRect(0, 0, W, H);
  // far: mountains fade, office windows (with the same dawn outside) come in
  far(ctx, c, 0.25, () => {
    const x0 = c.x * 0.25 - 4000, x1 = c.x * 0.25 + 4000;
    ctx.fillStyle = rgba(K.hillFar, 1 - m);
    ctx.beginPath();
    ctx.moveTo(x0, 600);
    for (let x = x0; x <= x1; x += 40) ctx.lineTo(x, -330 - 90 * (Math.sin(x * 0.004) + 0.5 * Math.sin(x * 0.011 + 1)));
    ctx.lineTo(x1, 600);
    ctx.fill();
  });
  far(ctx, c, 0.5, () => {
    if (m <= 0) return;
    const base = Math.floor((c.x * 0.5 - 3000) / 460) * 460;
    for (let x = base; x < c.x * 0.5 + 3000; x += 460) {
      ctx.fillStyle = rgba('#c99a86', m);
      ctx.fillRect(x, -700, 320, 380);
      ctx.fillStyle = rgba('#6d6577', m);
      for (let b = 0; b < 5; b++) ctx.fillRect(x + b * 64, -320 - 60 - hash(x + b) * 160, 56, 60 + hash(x + b) * 160);
      ctx.strokeStyle = rgba(K.frame, m);
      ctx.lineWidth = 14;
      ctx.strokeRect(x, -700, 320, 380);
    }
  });
  // mid: boulders on the hill -> desks in the office
  far(ctx, c, 0.8, () => {
    const cx = c.x * 0.8;
    for (let i = Math.floor((cx - 3000) / 380); i < (cx + 3000) / 380; i++) {
      const x = i * 380 + hash(i) * 120;
      if (m < 1) {
        ctx.fillStyle = rgba(K.hill, 1 - m);
        ctx.beginPath();
        ctx.ellipse(x, -k * (x - X * 0.8) - 20, 40 + hash(i + 2) * 50, 26 + hash(i + 3) * 30, 0, 0, TAU);
        ctx.fill();
      }
      if (m > 0 && i % 2 === 0) {
        ctx.fillStyle = rgba(K.wallDark, m);
        ctx.fillRect(x - 110, -150, 240, 14);
        ctx.fillRect(x - 100, -136, 10, 136);
        ctx.fillRect(x + 110, -136, 10, 136);
        ctx.fillRect(x - 10, -260, 120, 80);
        ctx.fillRect(x + 40, -180, 12, 30);
      }
    }
  });
  view(ctx, c.x, c.y, c.z, () => {
    // ground: dirt hill, then tiles spreading from the planted front foot
    const x0 = c.x - 4000, x1 = c.x + 4000;
    ctx.fillStyle = K.dirt;
    ctx.beginPath();
    ctx.moveTo(x0, gy(x0));
    ctx.lineTo(x1, gy(x1));
    ctx.lineTo(x1, 3000);
    ctx.lineTo(x0, 3000);
    ctx.fill();
    ctx.strokeStyle = rgba('#c9917a', 0.7 * (1 - m));
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x0, gy(x0));
    ctx.lineTo(x1, gy(x1));
    ctx.stroke();
    for (let i = Math.floor(x0 / 70); i < x1 / 70; i++) {
      const x = i * 70 + hash(i + 11) * 40;
      ctx.fillStyle = 'rgba(15,12,20,0.35)';
      ctx.beginPath();
      ctx.ellipse(x, gy(x) + 14 + hash(i + 5) * 60, 5 + hash(i) * 7, 3 + hash(i) * 3, 0, 0, TAU);
      ctx.fill();
    }
    if (p.floorAt !== undefined && S > p.floorAt) {
      const r = 3200 * ease.out(seg(S, p.floorAt, p.floorAt + 0.9));
      ctx.save();
      ctx.beginPath();
      ctx.arc(X + 25, 0, r, 0, TAU);
      ctx.clip();
      ctx.fillStyle = K.floor;
      ctx.beginPath();
      ctx.moveTo(x0, gy(x0));
      ctx.lineTo(x1, gy(x1));
      ctx.lineTo(x1, 3000);
      ctx.lineTo(x0, 3000);
      ctx.fill();
      ctx.strokeStyle = K.seam;
      ctx.lineWidth = 3;
      for (let x = Math.floor(x0 / 90) * 90; x < x1; x += 90) {
        ctx.beginPath();
        ctx.moveTo(x, gy(x));
        ctx.lineTo(x - 40, 400);
        ctx.stroke();
      }
      ctx.restore();
    }
    const rx = X + PU.off, ry = gy(rx) - PU.R * Math.hypot(1, k);
    ctx.fillStyle = 'rgba(10,8,16,0.3)';
    ctx.beginPath();
    ctx.ellipse(X + 120, gy(X + 120) + 4, 230, 12, Math.atan(-k), 0, TAU);
    ctx.fill();
    rock(ctx, rx, ry, PU.R, X / PU.R);
    worker(ctx, X, 0, PU.s, poseOf('push', S * PU.rate), { slope: k });
  });
}

/**
 * Seated at the desk with the same rock (same size) on it, hands still on it in the push rhythm (same phase as on the
 * hill). The wide desk view opens on a match cut: the rock sits exactly where it was in the last `feet` frame, then the
 * camera pulls back to show where he is.
 */
function pushDesk(ctx, S, t, close, restAt) {
  const s = PU.s, R = PU.R, deskTop = -115, rx = 189, ry = deskTop - R;
  const ph = S * PU.rate;
  let c;
  if (close) c = { x: 128, y: -150, z: 4.2 * (1 + 0.012 * t) }; // his hands on the stone
  else {
    const zf = 2.5 * 1.026; // feet view zoom at its end (pushCam creep over ~2 s)
    const from = { x: rx - (PU.off - 20), y: ry + 68, z: zf }; // rock on the same screen spot and size as before the cut
    const u = ease.inOut(seg(t, 0.25, 2.3));
    c = { x: lerp(from.x, 260, u), y: lerp(from.y, -260, u), z: lerp(from.z, 0.95, u) };
  }
  ctx.fillStyle = K.wall;
  ctx.fillRect(0, 0, W, H);
  view(ctx, c.x, c.y, c.z, () => {
    // window: the same dawn, now behind glass
    const wg = ctx.createLinearGradient(0, -640, 0, -300);
    wg.addColorStop(0, '#3a3850');
    wg.addColorStop(1, '#d9a98c');
    ctx.fillStyle = wg;
    ctx.fillRect(-560, -640, 420, 340);
    ctx.fillStyle = '#6d6577';
    for (let b = 0; b < 6; b++) ctx.fillRect(-560 + b * 70, -300 - 40 - hash(b + 40) * 150, 62, 40 + hash(b + 40) * 150);
    ctx.strokeStyle = K.frame;
    ctx.lineWidth = 16;
    ctx.strokeRect(-560, -640, 420, 340);
    ctx.fillStyle = K.floor;
    ctx.fillRect(-2000, 0, 4000, 1200);
    ctx.fillStyle = K.seam;
    ctx.fillRect(-2000, 0, 4000, 4);
    // the rest of the office: empty desks and screens further back
    ctx.fillStyle = K.wallDark;
    for (const dx of [640, 1060]) {
      ctx.fillRect(dx, -150, 300, 12);
      ctx.fillRect(dx + 10, -138, 10, 138);
      ctx.fillRect(dx + 270, -138, 10, 138);
      ctx.fillRect(dx + 120, -250, 130, 84);
      ctx.fillRect(dx + 180, -166, 12, 16);
    }
    // chair
    ctx.fillStyle = K.deskDark;
    ctx.fillRect(-48, -84, 96, 12);
    ctx.fillRect(-56, -230, 12, 158);
    ctx.fillRect(-6, -72, 12, 60);
    ctx.fillRect(-46, -14, 92, 8);
    // desk
    ctx.fillStyle = K.desk;
    ctx.fillRect(60, deskTop, 440, 14);
    ctx.fillRect(80, deskTop + 14, 12, -deskTop - 14);
    ctx.fillRect(468, deskTop + 14, 12, -deskTop - 14);
    // the rock where the monitor would be; its light falls on him
    const pulse = 0.85 + 0.15 * Math.sin(ph);
    lightPool(ctx, 140, -200, 300, 0.16 * pulse);
    rock(ctx, rx, ry, R, (PU.speed * restAt) / R, pulse); // stopped where the hill left it
    const lean = 0.5 + 0.03 * Math.sin(ph * 2);
    const pose = {
      lean,
      legs: [[1.45, 1.5], [1.38, 1.45]],
      arms: [[1.24 + 0.05 * Math.sin(ph), 0.52], [1.17 + 0.05 * Math.sin(ph + 1), 0.56]],
    };
    worker(ctx, 0, -76, s, pose, { hip: true });
  });
}

function anPush(ctx, t, d, p) {
  const S = (p.clock ?? 0) + t;
  if (p.view === 'desk' || p.view === 'deskClose') pushDesk(ctx, S, t, p.view === 'deskClose', p.restAt ?? S - t);
  else pushWorld(ctx, S, t, p);
  tag(ctx);
}

// =============================================================================================================
// anLoop: Camus's day as a strip of rooms (bed, tram, desk, table, tram, desk, table), repeated lap after lap.
// keys [[S, n, linear?]]: the figure reaches station n (fractional = in the walkway) at scene time S; between keys
// he dwells, then walks (or, with linear = 1, walks the whole interval). zooms [[S, z]]; lead [[S, stations]]: the
// camera's offset ahead of him (a lag shows as the figure falling behind the frame and catching up).
// modern [S0, S1]: trams turn into trains in a sweep; stop {S, n}: the rooms ahead of n fade (open road shows);
// turn [[S, dir]]; signs [{at, text, d}] hang ahead of him at a constant distance d; tally: day boxes (part 1).
// =============================================================================================================

const SW = 560;
const KIND = ['bed', 'tram', 'desk', 'table', 'tram', 'desk', 'table'];
const SKY = ['#454a63', '#cfd8d6', '#e4e2d8', '#ede4cc', '#e9d6b4', '#e0c29a', '#b98c84'];
const DARK = [0.42, 0.05, 0, 0, 0.04, 0.1, 0.22];
const kindOf = (n) => KIND[((Math.round(n) % 7) + 7) % 7];

/** Figure station position n(S) and its dwell window. */
function figAt(keys, S) {
  if (S <= keys[0][0]) return { n: keys[0][1], moving: false, dwell: [keys[0][0] - 1, keys[0][0]] };
  for (let i = 0; i + 1 < keys.length; i++) {
    const [a, na] = keys[i], [b, nb, lin] = keys[i + 1];
    if (S >= b) continue;
    if (lin) return { n: lerp(na, nb, seg(S, a, b)), moving: nb !== na, dwell: null };
    const travel = Math.min(0.42 * Math.abs(nb - na), 0.55 * (b - a));
    const u = seg(S, b - travel, b);
    return { n: lerp(na, nb, ease.inOut(u)), moving: u > 0 && u < 1 && nb !== na, dwell: [a, b - travel] };
  }
  const last = keys[keys.length - 1];
  return { n: last[1], moving: false, dwell: [last[0], last[0] + 99] };
}
const figX = (keys, S) => figAt(keys, S).n * SW;

function interp(list, S) {
  if (S <= list[0][0]) return list[0][1];
  for (let i = 0; i + 1 < list.length; i++) {
    const [a, va] = list[i], [b, vb] = list[i + 1];
    if (S < b) return lerp(va, vb, ease.inOut(seg(S, a, b)));
  }
  return list[list.length - 1][1];
}

/** Camera x: the figure averaged over +-0.3 s (no lag at a steady pace, dwell jolts smoothed) plus the lead offset. */
function loopCamX(p, S) {
  let x = 0;
  for (let k = -6; k <= 6; k++) x += figX(p.keys, S + k * 0.05);
  return x / 13 + (p.lead ? interp(p.lead, S) * SW : 0);
}

function tram(ctx, cx, modern) {
  ctx.save();
  ctx.translate(cx, 0);
  const hTop = lerp(-340, -300, modern);
  ctx.fillStyle = mix('#c2b49a', '#c9ccd1', modern);
  ctx.beginPath();
  ctx.roundRect(-250, hTop, 500, -hTop - 34, lerp(40, 16, modern));
  ctx.fill();
  ctx.fillStyle = mix('#8e7c63', ACC, modern * 0.6);
  ctx.fillRect(-250, -120, 500, lerp(18, 10, modern));
  ctx.fillStyle = rgba('#3c4150', 0.55);
  const n = modern > 0.5 ? 3 : 4, w = 440 / n;
  for (let i = 0; i < n; i++) ctx.fillRect(-220 + i * w + 6, hTop + 40, w - 12, 120);
  ctx.fillStyle = K.ink;
  for (const wx of [-160, 160]) {
    ctx.beginPath();
    ctx.arc(wx, -22, 22, 0, TAU);
    ctx.fill();
  }
  if (modern < 1) {
    ctx.strokeStyle = rgba(K.ink, 1 - modern);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, hTop);
    ctx.lineTo(-90, hTop - 150);
    ctx.stroke();
  }
  ctx.restore();
}

function room(ctx, n, S, p, a) {
  const cx = n * SW, k = kindOf(n), i = ((Math.round(n) % 7) + 7) % 7;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = k === 'tram' ? SKY[i] : K.wall;
  ctx.fillRect(cx - SW / 2, -600, SW, 600);
  if (k !== 'tram') {
    ctx.fillStyle = SKY[i];
    ctx.fillRect(cx - 120, -470, 240, 190);
    ctx.strokeStyle = K.frame;
    ctx.lineWidth = 12;
    ctx.strokeRect(cx - 120, -470, 240, 190);
  }
  ctx.fillStyle = K.floor;
  ctx.fillRect(cx - SW / 2, 0, SW, 140);
  if (k === 'bed') {
    ctx.fillStyle = '#8a8396';
    ctx.fillRect(cx - 200, -78, 330, 40);
    ctx.fillStyle = '#efe9df';
    ctx.fillRect(cx - 195, -98, 80, 22);
    ctx.fillStyle = K.deskDark;
    ctx.fillRect(cx - 200, -38, 12, 38);
    ctx.fillRect(cx + 118, -38, 12, 38);
  } else if (k === 'tram') {
    tram(ctx, cx, p.modernAt ? p.modernAt(cx) : 0);
  } else if (k === 'desk') {
    ctx.fillStyle = K.desk;
    ctx.fillRect(cx - 20, -115, 240, 12);
    ctx.fillRect(cx + 200, -103, 10, 103);
    ctx.fillStyle = '#3c4150';
    ctx.fillRect(cx + 90, -215, 110, 74);
    ctx.fillRect(cx + 140, -141, 10, 26);
    ctx.fillStyle = K.deskDark;
    ctx.fillRect(cx - 105, -84, 90, 10);
    ctx.fillRect(cx - 112, -220, 10, 146);
  } else {
    ctx.fillStyle = K.desk;
    ctx.fillRect(cx - 10, -105, 200, 12);
    ctx.fillRect(cx + 170, -93, 10, 93);
    ctx.fillStyle = '#efe9df';
    ctx.beginPath();
    ctx.ellipse(cx + 70, -112, 34, 12, 0, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = K.deskDark;
    ctx.fillRect(cx - 105, -84, 90, 10);
    ctx.fillRect(cx - 112, -220, 10, 146);
  }
  ctx.strokeStyle = K.line;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx + SW / 2, -600);
  ctx.lineTo(cx + SW / 2, 0);
  ctx.stroke();
  ctx.restore();
}

/** The figure at a station or between stations; dwell = [start, end] scene seconds of his stay (for the 4 hours). */
function loopFigure(ctx, f, S, dir, standLean) {
  const x = f.n * SW, s = 1.25;
  const atStation = !f.moving && Math.abs(f.n - Math.round(f.n)) < 1e-6;
  if (f.moving || !atStation) {
    const pose = f.moving ? poseOf('walk', x / 55, { stride: 0.48 }) : poseOf('stand', S * 1.6, { lean: standLean });
    worker(ctx, x, 0, s, pose, { dir });
    return;
  }
  const k = kindOf(f.n);
  if (k === 'bed') {
    // lies down on arrival, rises in the last half second before leaving
    const [a, dep] = f.dwell ?? [S - 1, S + 1];
    const lie = Math.min(seg(S, a, a + 0.3), 1 - seg(S, dep - 0.45, dep));
    ctx.save();
    ctx.translate(lerp(x, x - 20, lie), lerp(-112, -98, lie));
    ctx.rotate((-Math.PI / 2) * lie);
    worker(ctx, 0, 0, s, poseOf('stand', 0, { lean: 0 }), { hip: true });
    ctx.restore();
  } else if (k === 'tram') {
    const sway = Math.sin(S * 5) * 0.05;
    worker(ctx, x, 0, s, poseOf('stand', S, { lean: sway, arms: [[2.9, 0.15], [0.1 - sway, 0.2]] }), { dir });
  } else if (k === 'desk') {
    const tp = Math.sin(S * 18) * 0.06;
    worker(ctx, x - 60, -84, s, poseOf('sit', 0, { lean: 0.22, arms: [[1.05 + tp, 0.9], [1.0 - tp, 0.95]] }), { hip: true });
  } else {
    const e = 0.5 + 0.5 * Math.sin(S * 6);
    worker(ctx, x - 60, -84, s, poseOf('sit', 0, { lean: 0.15, arms: [[lerp(0.9, 0.4, e), lerp(0.7, 2.4, e)], [0.8, 0.9]] }), { hip: true });
  }
}

function anLoop(ctx, t, d, p) {
  const S = (p.clock ?? 0) + t;
  const f = figAt(p.keys, S);
  const fx = f.n * SW;
  const z = interp(p.zooms ?? [[0, 1.3]], S) * (1 + 0.008 * t);
  const cx = loopCamX(p, S);
  const cy = lerp(-250, -330, seg(z, 1.2, 0.5));
  const dir = p.turn ? [...p.turn].reverse().find(([a]) => S >= a)?.[1] ?? 1 : 1;
  const m = p.modern;
  const modernAt = m ? (wx) => seg(S, m[0] + seg((wx - cx) * z + W / 2, 0, W) * (m[1] - m[0]) * 0.6, m[0] + seg((wx - cx) * z + W / 2, 0, W) * (m[1] - m[0]) * 0.6 + 0.4 * (m[1] - m[0])) : null;
  // open land behind the rooms (shows where rooms fade)
  const sg = ctx.createLinearGradient(0, 0, 0, H);
  sg.addColorStop(0, '#3a3a52');
  sg.addColorStop(0.7, '#c99a86');
  sg.addColorStop(1, '#e2bb98');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, W, H);
  view(ctx, cx, cy, z, () => {
    const half = W / 2 / z + SW;
    ctx.fillStyle = K.floor;
    ctx.fillRect(cx - half, 0, half * 2, 2000);
    ctx.fillStyle = K.seam;
    ctx.fillRect(cx - half, 0, half * 2, 4);
    ctx.fillStyle = '#5c5568';
    ctx.fillRect(cx - half, -640, half * 2, 40);
    const stop = p.stop;
    for (let n = Math.floor((cx - half) / SW); n <= Math.ceil((cx + half) / SW); n++) {
      const a = stop && n > stop.n + 0.5 ? 1 - ease.smooth(seg(S, stop.S + 0.8, stop.S + 2.6)) : 1;
      if (a > 0) room(ctx, n, S, { modernAt }, a);
    }
    // the 4 hours: a patch of window light crosses the wall of the desk he sits at
    if (!f.moving && kindOf(f.n) === 'desk' && f.dwell && f.dwell[1] - f.dwell[0] > 1) {
      const u = seg(S, f.dwell[0], f.dwell[1]);
      ctx.fillStyle = 'rgba(255,236,190,0.55)';
      ctx.beginPath();
      const lx = fx - 230 + u * 420;
      ctx.moveTo(lx, -440);
      ctx.lineTo(lx + 120, -440);
      ctx.lineTo(lx + 60 + u * 80, -150);
      ctx.lineTo(lx - 40 + u * 80, -150);
      ctx.fill();
    }
    // signs of "later" hang ahead of him and keep their distance
    for (const sg2 of p.signs ?? []) {
      const a = ease.out(seg(S, sg2.at - 0.15, sg2.at + 0.35));
      if (a <= 0) continue;
      sign(ctx, fx + sg2.d, -470 - 30 * (1 - a), sg2.text, a);
    }
    // ghosts at speed
    const v = Math.abs(figX(p.keys, S) - figX(p.keys, S - 0.04)) / 0.04;
    if (v > 1600) {
      for (let g = 3; g >= 1; g--) {
        ctx.globalAlpha = 0.12 * (4 - g);
        loopFigure(ctx, figAt(p.keys, S - g * 0.035), S - g * 0.035, dir, 0.02);
      }
      ctx.globalAlpha = 1;
    }
    loopFigure(ctx, f, S, dir, p.standLean ? interp(p.standLean, S) : 0.04);
  });
  // daylight follows him: night at the bed, day at the desk
  const i = ((Math.floor(f.n) % 7) + 7) % 7, j = (i + 1) % 7;
  const dk = lerp(DARK[i], DARK[j], f.n - Math.floor(f.n));
  ctx.fillStyle = `rgba(16,18,34,${0.75 * dk})`;
  ctx.fillRect(0, 0, W, H);
  if (p.tally) {
    const days = clamp(Math.floor((f.n + 1e-3) / 7), 0, 6);
    for (let k = 0; k < 6; k++) {
      ctx.fillStyle = k < days ? ACC : 'rgba(255,255,255,0.25)';
      ctx.fillRect(W - 360 + k * 52, 40, 40, 16);
    }
  }
  tag(ctx);
}

function sign(ctx, x, y, text, a) {
  ctx.save();
  ctx.globalAlpha = a;
  ctx.font = F(800, 34);
  const w = ctx.measureText(text).width + 60;
  ctx.strokeStyle = K.line;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x - w / 2 + 20, y - 400);
  ctx.lineTo(x - w / 2 + 20, y);
  ctx.moveTo(x + w / 2 - 20, y - 400);
  ctx.lineTo(x + w / 2 - 20, y);
  ctx.stroke();
  ctx.fillStyle = K.sign;
  ctx.fillRect(x - w / 2, y, w, 64);
  ctx.strokeStyle = K.signInk;
  ctx.lineWidth = 4;
  ctx.strokeRect(x - w / 2 + 6, y + 6, w - 12, 52);
  ctx.fillStyle = K.signInk;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 33);
  ctx.restore();
}

// =============================================================================================================
// anPath: the road of "later" signs returns. He walks inside the film's 4:3 frame, stops (stopAt), looks up
// (lookAt) into light through leaves, and the frame opens to 16:9 (open [S0, S1]).
// =============================================================================================================

function anPath(ctx, t, d, p) {
  const S = (p.clock ?? 0) + t;
  const stopAt = p.stopAt ?? 3.4, lookAt = p.lookAt ?? 4.0;
  const [o0, o1] = p.open ?? [4.0, 5.8];
  const v = 120, dec = 0.6;
  // constant walk, eased to a stop over dec seconds
  const X = S < stopAt ? v * S : v * stopAt + v * (dec / 2) * (1 - (1 - seg(S, stopAt, stopAt + dec)) ** 2);
  const moving = S < stopAt + dec * 0.8;
  const look = ease.inOut(seg(S, lookAt, lookAt + 1.0));
  const open = ease.inOut(seg(S, o0, o1));
  // first frame matches the film's last one: his head where Niko's head was and about her size (x ~ 900, y ~ 360 in
  // the 4:3 window); the camera then pulls back to show the road and the first sign ahead
  const back = ease.inOut(seg(S, 0.15, 2.4));
  const z = lerp(lerp(4.2, 1.1, back), 0.85, open) * (1 + 0.006 * t);
  const c = { x: X + lerp(lerp(22, -10, back), 560, open), y: lerp(lerp(-202, -86, back), -300, open) };
  const sg = ctx.createLinearGradient(0, 0, 0, H);
  sg.addColorStop(0, '#3a3a52');
  sg.addColorStop(0.7, '#c99a86');
  sg.addColorStop(1, '#e2bb98');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, W, H);
  const light = seg(S, stopAt + 0.2, stopAt + 1.6);
  view(ctx, c.x, c.y, z, () => {
    ctx.fillStyle = K.floor;
    ctx.fillRect(c.x - 4000, 0, 8000, 2000);
    ctx.fillStyle = K.seam;
    for (let x = Math.floor((c.x - 2000) / 90) * 90; x < c.x + 2000; x += 90) ctx.fillRect(x, 0, 3, 30);
    // the same "later" signs as in a15, still ahead at the same distances; they dim once he stops
    const fade = 1 - 0.55 * seg(S, stopAt, stopAt + 1.5);
    const signs = p.signs ?? [{ text: 'TOMORROW', d: 520 }, { text: 'LATER ON', d: 960 }, { text: 'WHEN YOU HAVE MADE YOUR WAY', d: 1560 }];
    for (const s of signs) sign(ctx, X + s.d, -470, s.text, fade);
    // light through leaves: slanted shafts onto him, dapples around his feet
    if (light > 0) {
      for (let i = 0; i < 3; i++) {
        const x0 = X - 260 + i * 150, a = light * (0.1 + 0.04 * Math.sin(S * 1.1 + i * 2));
        const g = ctx.createLinearGradient(0, -1100, 0, 0);
        g.addColorStop(0, rgba('#ffd9a0', 0));
        g.addColorStop(1, rgba('#ffd9a0', a));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x0, -1100);
        ctx.lineTo(x0 + 70, -1100);
        ctx.lineTo(x0 + 330 + i * 10, 0);
        ctx.lineTo(x0 + 230 + i * 10, 0);
        ctx.fill();
      }
      for (let i = 0; i < 22; i++) {
        const ox = X - 230 + hash(i) * 460 + Math.sin(S * 0.8 + i) * 10, oy = 6 + hash(i + 50) * 34;
        ctx.fillStyle = rgba('#ffd9a0', light * (0.3 + 0.2 * Math.sin(S * 1.7 + i * 2)));
        ctx.beginPath();
        ctx.ellipse(ox, oy, 14 + hash(i + 9) * 20, 4 + hash(i + 7) * 4, 0, 0, TAU);
        ctx.fill();
      }
    }
    const pose = moving ? poseOf('walk', X / 55, { stride: 0.42 * (S < stopAt ? 1 : 1 - seg(S, stopAt, stopAt + dec)) })
      : poseOf('stand', S * 1.4, { lean: lerp(0.03, -0.2, look), arms: [[0.06, 0.12], [-0.04, 0.16]] });
    worker(ctx, X, 0, 1.4, pose);
    if (light > 0) lightPool(ctx, X + 10, -230, 200, 0.2 * light); // the rock's light, now falling from above
  });
  // canopy: drops into view from above as the frame opens
  ctx.fillStyle = K.leaf;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (let x = 0; x <= W; x += 30) ctx.lineTo(x, -110 + open * 230 + 50 * Math.sin(x * 0.013 + 1) + 25 * Math.sin(x * 0.041) + 6 * Math.sin(S * 1.3 + x * 0.02));
  ctx.lineTo(W, 0);
  ctx.fill();
  // the film's 4:3 frame (pillarbox) opening to the full 16:9
  const bar = 240 * (1 - open);
  if (bar > 0.5) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, bar, H);
    ctx.fillRect(W - bar, 0, bar, H);
  }
  tag(ctx);
}

export const ANIMATIK_SHOT_TYPES = { anSlate, anPush, anLoop, anPath };
