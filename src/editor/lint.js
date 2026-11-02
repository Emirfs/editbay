// Edit checks of an episode: the problems the channel owner keeps seeing in a cut, found automatically and shown on the
// editor timeline (server.js calls lintEpisode after every episode / timeline / analysis change).
//   ep, tl: episode.json, timeline.json; comp: createComposition(ep, tl); analysis: build/<id>/analiz/*.json
//   (kesmeler = hard cuts inside the source files, yuzler = faces, diyalog = whisper of every show line; any may be null).
// Returns [{ id, kind, severity: 'hata' | 'uyari' | 'bilgi', t0, t1, shot, msg }] in timeline order (t in video seconds).

const SHORT_ERR = 0.5, SHORT_WARN = 0.8; // visible shot length limits (s)
const LONG_WARN = 7; // a picture held longer than this under narration drags (the channel's target is ~3-4 s)
const FAST_ZOOMS = new Set(['in', 'out', 'snap']);
const PUNCH_FRAMES_MIN = 10; // punches faster than this read as a jump
const ZOOM_WINDOW = 20, ZOOM_MAX = 5; // at most this many zoomed sub-visuals per window (s)
const FACE_MISS = 0.18; // zoom centre farther than this (frame fraction) from every face
const FACE_SCORE = 0.6;
const DLG_MATCH = 0.75, DLG_EDGE = 0.15, DLG_FAIR = 3.0, DLG_PRE_MIN = 0.2, DLG_LEAD_MIN = 0.3;
const SYNC_TOL = 0.12;
const CUE_LINE = 42;

const fmt = (x) => x.toFixed(2).replace('.', ',');

export function lintEpisode({ ep, comp, analysis }) {
  const out = [];
  const add = (kind, severity, t0, t1, shot, msg) => out.push({ id: `${kind}:${shot}:${t0.toFixed(2)}`, kind, severity, t0, t1, shot, msg });
  const cutsOf = (src) => analysis?.kesmeler?.[src]?.cuts ?? null;
  const segs = comp.segs;
  const isClip = (g) => g.p.type === 'clip';
  const rate = (g) => g.p.props.rate ?? 1;
  const srcIn = (g) => g.p.props.in ?? 0;
  const srcOut = (g) => srcIn(g) + (g.end - g.start) * rate(g);
  const zoomed = (g) => isClip(g) && (g.p.props.zoom || g.p.fx === 'punchIn' || g.p.fx === 'punchOut');
  // a stick scene (stick.js) continues only on the same set with the camera picking up where it stopped; every other
  // stick part is a new framing (each narrated shot sets its own camera, cast and set)
  const camEnd = (c) => c?.to ?? c?.from ?? { x: 960, y: 540, z: 1 };
  const stickContinues = (a, b) => (a.p.props.set ?? 'stage') === (b.p.props.set ?? 'stage') && (() => {
    const e = camEnd(a.p.props.cam), s = b.p.props.cam?.from ?? { x: 960, y: 540, z: 1 };
    return Math.abs(e.x - s.x) < 20 && Math.abs(e.y - s.y) < 20 && Math.abs((e.z ?? 1) - (s.z ?? 1)) < 0.05;
  })();

  // 1. visible shots: sub-visual boundaries + hard cuts inside the source span
  const pieces = []; // { t0, t1, g, fromSource }
  segs.forEach((g, k) => {
    const prev = segs[k - 1];
    const continues = prev && (
      (!isClip(g) && prev.p.type === g.p.type && !g.p.fx && (g.p.type !== 'stick' || stickContinues(prev, g))) // code-drawn scene continuing (welcomeWall -> welcomeWall)
      // the same footage playing on (camera restarts are the ayni-plan rule's business, not a new picture)
      || (isClip(g) && isClip(prev) && prev.p.props.src === g.p.props.src && Math.abs(srcIn(g) - srcOut(prev)) < 0.05
        && !g.p.fx));
    const inner = isClip(g) ? (cutsOf(g.p.props.src) ?? []).filter((c) => c > srcIn(g) + 1e-3 && c < srcOut(g) - 1e-3) : [];
    const marks = inner.map((c) => g.start + (c - srcIn(g)) / rate(g));
    let t = g.start;
    [...marks, g.end].forEach((m, j) => {
      if (j === 0 && continues && pieces.length) pieces[pieces.length - 1].t1 = m;
      else pieces.push({ t0: t, t1: m, g, fromSource: j > 0 || (j === 0 && marks.length > 0) });
      t = m;
    });
  });
  for (const p of pieces) {
    const len = p.t1 - p.t0;
    if (len > LONG_WARN && !p.g.s.dialogue) add('uzun-plan', 'uyari', p.t0, p.t1, p.g.s.id, `Ekran ${fmt(len)} sn değişmiyor`);
    if (len >= SHORT_WARN) continue;
    // the show's own cut while its own line plays (picture and sound are the show's edit) is not a cutting mistake
    const tm = p.g.s.dialogueTiming, dl = p.g.s.dialogue;
    const showsOwn = p.fromSource && tm && dl?.src === p.g.p.props.src && p.t0 < tm.line_end - 0.02 && p.t0 > tm.line_start;
    const why = showsOwn ? ' (dizinin kendi kurgusu, replik sürerken)' : p.fromSource ? ' (kaynak videodaki bir kesmeden geliyor)' : '';
    add('kisa-plan', showsOwn ? 'bilgi' : len < SHORT_ERR ? 'hata' : 'uyari', p.t0, p.t1, p.g.s.id, `${fmt(len)} sn'lik plan${why}`);
  }

  // 2. same footage continuing into the next sub-visual with the camera restarting
  segs.forEach((g, k) => {
    const prev = segs[k - 1];
    if (!prev || !isClip(g) || !isClip(prev) || prev.p.props.src !== g.p.props.src) return;
    const gap = srcIn(g) - srcOut(prev);
    if (gap < -0.3 || gap > 1.0) return;
    if (g.p.props.zoom || g.p.fx) {
      add('ayni-plan', 'uyari', g.start, g.end, g.s.id,
        `Aynı görüntü devam ediyor ama kamera yeniden ${g.p.fx ?? `zoom (${g.p.props.zoom})`} yapıyor: aynı plan iki kez verilmiş gibi görünür`);
    } else add('ayni-plan', 'bilgi', g.start, g.end, g.s.id, 'Önceki planın görüntüsü kesintisiz sürüyor');
  });

  // 3. zoom speed, density and aim
  for (const g of segs) {
    if (!isClip(g)) continue;
    if (FAST_ZOOMS.has(g.p.props.zoom)) add('hizli-zoom', 'uyari', g.start, g.end, g.s.id, `Hızlı zoom "${g.p.props.zoom}" (yarım saniyede bitiyor); yavaşı: push / pull`);
    if ((g.p.fx === 'punchIn' || g.p.fx === 'punchOut') && (g.p.punch?.frames ?? 6) < PUNCH_FRAMES_MIN) {
      add('hizli-zoom', 'uyari', g.start, Math.min(g.end, g.start + 0.5), g.s.id, `Punch ${g.p.punch?.frames ?? 6} karede bitiyor (çok hızlı)`);
    }
  }
  const total = comp.shots.at(-1)?.end ?? 0;
  for (let w = 0; w < total; w += ZOOM_WINDOW) {
    const n = segs.filter((g) => g.start >= w && g.start < w + ZOOM_WINDOW && zoomed(g)).length;
    if (n > ZOOM_MAX) {
      const first = segs.find((g) => g.start >= w && zoomed(g));
      add('zoom-yogun', 'uyari', w, Math.min(total, w + ZOOM_WINDOW), first.s.id, `${ZOOM_WINDOW} sn içinde ${n} zoom`);
    }
  }
  if (analysis?.yuzler) {
    for (const g of segs) {
      if (!zoomed(g)) continue;
      const faces = facesAt(analysis.yuzler[g.p.props.src], srcIn(g) + ((g.end - g.start) / 2) * rate(g), comp);
      if (!faces?.length) continue;
      const punch = g.p.fx === 'punchIn' || g.p.fx === 'punchOut';
      const cx = punch ? (g.p.punch?.x ?? 0.5) : (g.p.props.from?.x ?? 0.5);
      const cy = punch ? (g.p.punch?.y ?? 0.5) : (g.p.props.from?.y ?? 0.5);
      const near = Math.min(...faces.map((f) => Math.hypot(f.x - cx, f.y - cy)));
      if (near > FACE_MISS) add('yuz-disi-zoom', 'uyari', g.start, g.end, g.s.id, 'Zoom yüze gitmiyor (karede yüz var, zoom merkezi başka yerde)');
    }
  }

  // 4. show dialogue: wording, edit points, subtitle cues, length, lip sync, entry
  for (const s of comp.shots) {
    const dl = s.dialogue;
    if (!dl) continue;
    const t0 = s.start, t1 = s.end;
    const es = ep.shots.find((x) => x.id === s.id);
    const a = analysis?.diyalog?.[s.id];
    if (a) {
      if (a.match < DLG_MATCH) add('diyalog-metin', 'hata', t0, t1, s.id, `Duyulan replik metinle uyuşmuyor (whisper: "${a.heard}")`);
      if (a.suggest && Math.abs(a.suggest.in - dl.in) > DLG_EDGE) add('diyalog-kesim', 'uyari', t0, t1, s.id, `Replik başı yanlış yerden kesilmiş olabilir: in ${fmt(dl.in)} → öneri ${fmt(a.suggest.in)}`);
      if (a.suggest && Math.abs(a.suggest.out - dl.out) > DLG_EDGE) add('diyalog-kesim', 'uyari', t0, t1, s.id, `Replik sonu yanlış yerden kesilmiş olabilir: out ${fmt(dl.out)} → öneri ${fmt(a.suggest.out)}`);
      // the clip with its J-cut fades must not carry a syllable of the speaker before / after (heard as a glitch)
      const audioIn = dl.in - (dl.pre ?? 0), audioOut = dl.out + (dl.post ?? 0);
      if (a.limits?.end != null && audioOut > a.limits.end + 0.005) {
        add('diyalog-tasma', 'hata', Math.max(t0, t1 - 1), t1, s.id, `Diyalog sesi sondaki konuşmanın ilk hecesini alıyor (${fmt(audioOut - a.limits.end)} sn taşıyor)`);
      }
      if (a.limits?.start != null && audioIn < a.limits.start - 0.005) {
        add('diyalog-tasma', 'hata', t0, Math.min(t1, t0 + 1), s.id, `Diyalog sesi önceki konuşmanın sonunu alıyor (${fmt(a.limits.start - audioIn)} sn taşıyor)`);
      }
    }
    if (!dl.cues?.length) add('altyazi-blok', 'uyari', t0, t1, s.id, 'Altyazı tek blok (cues yok): dizi altyazısı gibi parça parça değil');
    for (const c of dl.cues ?? []) {
      const lines = c.text.split(/\n|\s+\/\s+/);
      if (lines.length > 2 || lines.some((l) => l.length > CUE_LINE + 2)) add('altyazi-uzun', 'uyari', t0, t1, s.id, `Altyazı parçası uzun: "${c.text}"`);
    }
    if (dl.out - dl.in > DLG_FAIR) add('diyalog-uzun', 'bilgi', t0, t1, s.id, `Orijinal ses ${fmt(dl.out - dl.in)} sn (adil kullanım için ~3 sn önerilir)`);
    if ((dl.pre ?? 0) < DLG_PRE_MIN) add('sert-gecis', 'uyari', t0, Math.min(t1, t0 + 1), s.id, 'Diyalog girişi sert: ortam sesi önden gelmiyor (pre)');
    if ((es?.lead ?? 0) < DLG_LEAD_MIN) add('sert-gecis', 'uyari', t0, Math.min(t1, t0 + 1), s.id, `Diziye geçişte görüntü replikten önce gelmiyor (lead ${fmt(es?.lead ?? 0)} sn)`);
    // lip sync: the frame on screen when the line starts must be the line's own frame
    const tm = s.dialogueTiming;
    const lineAt = tm ? tm.line_start : s.vo_start;
    if (lineAt == null) continue;
    const g = segs[comp.segIndexAt(lineAt)];
    if (isClip(g) && g.p.props.src === dl.src) {
      const shown = srcIn(g) + (lineAt - g.start) * rate(g);
      if (Math.abs(shown - dl.in) > SYNC_TOL) add('dudak-senkronu', 'uyari', t0, t1, s.id, `Görüntü replikle senkron değil (${fmt(shown - dl.in)} sn kayık)`);
    }
  }

  return out.sort((a, b) => a.t0 - b.t0);
}

/** Faces (frame fractions after cover-cropping the source to the frame, `width` x `height` of a composition) in the
 *  sample nearest source time t. */
export function facesAt(entry, t, { width: W = 1920, height: H = 1080 } = {}) {
  if (!entry?.samples?.length) return null;
  let best = entry.samples[0];
  for (const s of entry.samples) if (Math.abs(s.t - t) < Math.abs(best.t - t)) best = s;
  if (Math.abs(best.t - t) > (entry.step ?? 0.5) * 1.5) return null;
  const k = Math.max(W / entry.w, H / entry.h); // cover scale of the source into the frame
  const ox = (entry.w * k - W) / 2, oy = (entry.h * k - H) / 2;
  return best.faces.filter((f) => (f.score ?? 1) >= FACE_SCORE).map((f) => ({
    x: (f.x * entry.w * k - ox) / W, y: (f.y * entry.h * k - oy) / H,
    w: (f.w * entry.w * k) / W, h: (f.h * entry.h * k) / H, score: f.score,
  }));
}
