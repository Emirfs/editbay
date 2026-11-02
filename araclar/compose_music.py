"""Procedural Ottoman/Turkish folk score, composed against the episode timeline.

Makam Hicaz on D (D Eb F# G A Bb C D, Eb raised and F# lowered by a comma for the Ottoman colour), usul Düyek
on def/darbuka, bağlama (double-course plucked strings with tezene tremolo), ney (breathy flute with vibrato)
and a dem drone. The mehter mood is a modelled Janissary band without the shrill zurnas: davul, kös and
nakkare from membrane/kettle modes, zil from inharmonic partials, the march tune on a bağlama section doubled
an octave down, over a D–A fifth drone. Each episode maps its scenes to moods (episode.json music.moods);
every section starts on the beat grid nearest its scene, and the tempo is chosen so the loop length holds a
whole number of beats. The melodies are original.
"""
from functools import lru_cache

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

SR = 48000

# MIDI number plus cents offset for the Hicaz colour
NOTES = {
    "A2": (45, 0), "D3": (50, 0), "A3": (57, 0), "C4": (60, 0),
    "D4": (62, 0), "Eb4": (63, 20), "F#4": (66, -20), "G4": (67, 0), "A4": (69, 0), "Bb4": (70, 0), "C5": (72, 0),
    "D5": (74, 0), "Eb5": (75, 20), "F#5": (78, -20), "G5": (79, 0),
}


def hz(name: str) -> float:
    m, c = NOTES[name]
    return 440.0 * 2 ** ((m - 69 + c / 100) / 12)


def _t(dur: float) -> np.ndarray:
    return np.arange(int(dur * SR)) / SR


# ---------------------------------------------------------------- instruments

def saz(f: float, dur: float, vel: float = 1.0, short: bool = False) -> np.ndarray:
    """Bağlama pluck: bright decaying harmonics, double course detuned plus an octave string."""
    t = _t(dur + (0.15 if short else 1.2))
    out = np.zeros_like(t)
    for detune, octave, amp in ((-4, 1, 1.0), (4, 1, 0.8), (0, 2, 0.35)):
        f0 = f * octave * 2 ** (detune / 1200)
        for n in range(1, 16):
            fn = f0 * n * (1 + 0.0004 * n * n)
            if fn > 9000:
                break
            decay = (2.2 + 0.9 * n) * (5 if short else 1)
            out += amp * (n ** -0.9) * np.exp(-decay * t) * np.sin(2 * np.pi * fn * t + n)
    noise = np.random.default_rng(int(f)).standard_normal(len(t)) * np.exp(-t * 90) * 0.25
    out += noise
    return out * vel / 6


def ney(f: float, dur: float, vel: float = 1.0) -> np.ndarray:
    """Ney: soft fundamental-heavy tone, pitch scoop at the onset, delayed vibrato and breath."""
    t = _t(dur + 0.35)
    scoop = -45 * np.exp(-t * 9)
    vib = 9 * np.sin(2 * np.pi * 5.2 * t) * np.clip((t - 0.3) / 0.4, 0, 1)
    phase = 2 * np.pi * np.cumsum(f * 2 ** ((scoop + vib) / 1200)) / SR
    tone = np.sin(phase) + 0.32 * np.sin(2 * phase) + 0.12 * np.sin(3 * phase) + 0.05 * np.sin(4 * phase)
    rng = np.random.default_rng(int(f * 7))
    breath = sosfilt(butter(2, [f * 0.9, f * 2.5], "bandpass", fs=SR, output="sos"), rng.standard_normal(len(t)))
    breath /= max(1e-9, np.abs(breath).max())
    env = np.clip(t / 0.14, 0, 1) * np.clip((dur + 0.3 - t) / 0.3, 0, 1)
    return (tone + breath * 0.12) * env * vel / 3


def dem(f: float, dur: float, vel: float = 1.0) -> np.ndarray:
    """Drone: dark, slowly breathing low tone."""
    t = _t(dur)
    tone = sum((0.6 ** n) * np.sin(2 * np.pi * f * (n + 1) * t + n) for n in range(5))
    env = np.clip(t / 0.8, 0, 1) * np.clip((dur - t) / 0.8, 0, 1) * (0.85 + 0.15 * np.sin(2 * np.pi * 0.25 * t))
    return tone * env * vel / 3


def dum(vel: float = 1.0) -> np.ndarray:
    t = _t(0.6)
    f = 62 + 70 * np.exp(-t * 28)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 7)
    thump = sosfilt(butter(2, 300, "lowpass", fs=SR, output="sos"),
                    np.random.default_rng(1).standard_normal(len(t))) * np.exp(-t * 40) * 2
    return (body + thump) * vel * 0.9


def tek(vel: float = 1.0, seed: int = 2) -> np.ndarray:
    t = _t(0.14)
    noise = sosfilt(butter(2, [1800, 7000], "bandpass", fs=SR, output="sos"),
                    np.random.default_rng(seed).standard_normal(len(t)))
    ping = np.sin(2 * np.pi * 520 * t) * 0.4
    return (noise * 1.6 + ping) * np.exp(-t * 45) * vel * 0.5


# ---------------------------------------------------------------- mehter band

def _sos(kind: str, f, x: np.ndarray, order: int = 2) -> np.ndarray:
    return sosfilt(butter(order, f, kind, fs=SR, output="sos"), x)


def _norm(x: np.ndarray) -> np.ndarray:
    return x / max(1e-9, np.abs(x).max())


def _modes(t: np.ndarray, f0: float, ratios, decays, amps, bend) -> np.ndarray:
    """Struck membrane / kettle: decaying partials at the given frequency ratios, all bent by `bend`."""
    out = np.zeros_like(t)
    for r, d, a in zip(ratios, decays, amps):
        out += a * np.exp(-d * t) * np.sin(2 * np.pi * np.cumsum(f0 * r * bend) / SR)
    return out


@lru_cache(maxsize=None)
def davul_dum(vel: float = 1.0, seed: int = 0) -> np.ndarray:
    """Davul, tokmak side: big two-headed drum (circular-membrane modes) with the hit's pitch drop, felt thump."""
    rng = np.random.default_rng(seed)
    t = _t(1.3)
    f0 = 56 * (1 + 0.03 * rng.uniform(-1, 1))
    bend = 1 + 0.3 * vel * np.exp(-t / 0.04)
    body = _modes(t, f0, (1, 1.59, 2.14, 2.30, 2.65, 2.92, 3.16), (3.5, 6, 9, 10, 13, 16, 19),
                  (1, .55, .4, .3, .22, .16, .1), bend)
    air = np.sin(2 * np.pi * 36 * t) * np.exp(-t * 10)
    noise = rng.standard_normal(len(t))
    mallet = _norm(_sos("lowpass", 1400, noise)) * np.exp(-t / 0.007)
    skin = _norm(_sos("bandpass", [140, 700], noise)) * np.exp(-t * 16)
    return _norm(_norm(body) + 0.5 * air + 0.45 * mallet + 0.12 * skin) * vel


@lru_cache(maxsize=None)
def davul_tek(vel: float = 1.0, seed: int = 0) -> np.ndarray:
    """Davul, çubuk side: a bundle of thin switches on the tight head, a dry crack smeared over a few ms."""
    rng = np.random.default_rng(100 + seed)
    t = _t(0.3)
    crack = np.zeros_like(t)
    for k in range(4):  # the switches don't land together
        d = int(rng.uniform(0.002, 0.009) * SR) if k else 0
        c = _norm(_sos("highpass", 1500, rng.standard_normal(len(t)))) * np.exp(-t / 0.010)
        crack[d:] += c[: len(t) - d] * 0.75 ** k
    ring = _modes(t, 330 * (1 + 0.02 * rng.uniform(-1, 1)), (1, 1.42, 1.98, 2.6, 3.4), (28, 34, 40, 50, 60),
                  (1, .7, .5, .35, .2), 1.0)
    return _norm(_norm(crack) + 0.45 * _norm(ring)) * vel


@lru_cache(maxsize=None)
def kos(vel: float = 1.0, seed: int = 0) -> np.ndarray:
    """Kös: huge kettledrum; near-harmonic kettle modes, a slow pitch settle and a long low rumble."""
    rng = np.random.default_rng(200 + seed)
    t = _t(2.6)
    bend = 1 + 0.18 * vel * np.exp(-t / 0.07)
    body = _modes(t, 47 * (1 + 0.02 * rng.uniform(-1, 1)), (1, 1.5, 1.99, 2.44, 2.98), (1.6, 2.2, 3, 3.8, 5),
                  (1, .6, .4, .25, .15), bend)
    noise = rng.standard_normal(len(t))
    rumble = _norm(_sos("lowpass", 120, noise)) * np.exp(-t * 2.5)
    mallet = _norm(_sos("bandpass", [200, 2000], noise)) * np.exp(-t / 0.01)
    thump = np.sin(2 * np.pi * 28 * t) * np.exp(-t * 6)
    return _norm(_norm(body) + 0.3 * rumble + 0.25 * mallet + 0.6 * thump) * vel


@lru_cache(maxsize=None)
def zil(vel: float = 1.0, seed: int = 0) -> np.ndarray:
    """Zil (clash cymbals): a cloud of inharmonic partials, highs dying first, two plates a hair apart."""
    rng = np.random.default_rng(300 + seed)
    t = _t(2.2)
    ring = np.zeros_like(t)
    for f in np.exp(rng.uniform(np.log(350), np.log(13000), 70)):
        tau = 1.6 * (f / 350) ** -0.45
        ring += np.exp(-t / tau) * np.sin(2 * np.pi * f * t + rng.uniform(0, 2 * np.pi)) * (f / 1000) ** -0.2
    splash = _norm(_sos("highpass", 3000, rng.standard_normal(len(t)))) * np.exp(-t / 0.12)
    one = (_norm(ring) + 0.6 * splash) * (1 - np.exp(-t / 0.002))
    d = int(0.003 * SR)
    both = one.copy()
    both[d:] += 0.6 * one[:-d]
    return _norm(both) * vel


@lru_cache(maxsize=None)
def nakkare(vel: float = 1.0, high: bool = False, seed: int = 0) -> np.ndarray:
    """Nakkare: the pair of small kettledrums, a short pitched knock."""
    rng = np.random.default_rng(400 + seed)
    t = _t(0.35)
    body = _modes(t, 300 if high else 225, (1, 1.5, 1.98, 2.44), (16, 20, 26, 32), (1, .55, .35, .2),
                  1 + 0.08 * np.exp(-t / 0.01))
    click = _norm(_sos("highpass", 2500, rng.standard_normal(len(t)))) * np.exp(-t / 0.004)
    return _norm(_norm(body) + 0.5 * click) * vel


def _upper(f: float) -> float:
    """Next note of the scale above f (the neighbour used for grace notes)."""
    above = sorted(h for h in (hz(n) for n in NOTES) if h > f * 1.01)
    return above[0] if above else f * 2 ** (2 / 12)


def baglama(events, dur: float, beat: float) -> np.ndarray:
    """The march tune on a bağlama section: the written pitch plus a kaba saz an octave down (pure 2:1, so the
    doubling adds weight without any beating). Notes of a beat or longer are tezene tremolo in sixteenths, shorter
    ones single ringing strokes; ornament "grace" is a quick stroke on the upper neighbour first.
    events: (t0, dur, freq | None, vel, ornament) in seconds from the line start. Returns (n, 2)."""
    n = int((dur + 1.5) * SR)
    out = np.zeros((n, 2))

    def put(clip: np.ndarray, at: float, pan: float, g: float):
        a = int(round(at * SR))
        b = min(n, a + len(clip))
        if b > a:
            out[a:b, 0] += clip[: b - a] * g * np.sqrt(0.5 * (1 - pan))
            out[a:b, 1] += clip[: b - a] * g * np.sqrt(0.5 * (1 + pan))

    for t0, d, f, vel, orn in events:
        if f is None:
            continue
        for octave, pan, g in ((1.0, -0.3, 1.0), (0.5, 0.3, 0.7)):
            fo = f * octave
            start = t0
            if orn == "grace":
                put(saz(_upper(fo), 0.06, 0.7 * vel, short=True), t0, pan, g)
                start = t0 + 0.06
            if d >= beat - 1e-6:
                step, i, t = beat / 4, 0, start
                while t < t0 + d - 1e-6:
                    put(saz(fo, step, vel * (1.0 if i % 4 == 0 else 0.7) * 0.8, short=True), t, pan, g)
                    t += step
                    i += 1
            else:
                put(saz(fo, d, vel), start, pan, g)
    return np.stack([_sos("lowpass", 6000, out[:, c]) for c in range(2)], axis=1)  # warm: no pick scratch on top


# ---------------------------------------------------------------- score

class Score:
    def __init__(self, total: float, beats: int):
        self.total = total
        self.beat = total / beats
        self.n = int(round(total * SR))
        self.bus = {}  # name -> mono (n,) or pre-panned stereo (n, 2), created on first use

    def grid(self, t: float) -> float:
        """Nearest beat at or after t."""
        return np.ceil(t / self.beat - 1e-6) * self.beat

    def add(self, bus: str, clip: np.ndarray, at: float, until: float | None = None):
        a = int(round(at * SR))
        if a >= self.n:
            return
        b = min(self.n, a + len(clip), int(round(until * SR)) if until else self.n)
        if b > a:
            seg = clip[: b - a].copy()
            shape = (lambda r: r[:, None]) if seg.ndim == 2 else (lambda r: r)
            k0 = min(len(seg), int(0.002 * SR))  # 2 ms attack ramp: no clicks from non-zero starting phase
            seg[:k0] *= shape(np.linspace(0, 1, k0))
            if until and a + len(clip) > b:  # short fade where a section cuts a ringing note
                k = min(len(seg), int(0.03 * SR))
                seg[-k:] *= shape(np.linspace(1, 0, k))
            if bus not in self.bus:
                self.bus[bus] = np.zeros((self.n, 2) if clip.ndim == 2 else self.n)
            self.bus[bus][a:b] += seg

    def phrase(self, bus: str, notes, start: float, end: float, inst, vel=1.0, loop=True, **kw):
        """notes: [(name|None, beats), ...]; repeats until end when loop."""
        t = start
        while t < end - 1e-6:
            for name, beats in notes:
                if t >= end - 1e-6:
                    break
                dur = beats * self.beat
                if name:
                    self.add(bus, inst(hz(name), dur, vel, **kw), t, end)
                t += dur
            if not loop:
                break

    def line(self, bus: str, intro, body, start: float, end: float, inst):
        """One legato line for a whole section: `intro` once, then `body` repeated until end.
        notes: [(name|None, beats[, ornament]), ...]; the instrument renders the full line at once."""
        events, t = [], 0.0
        for name, beats, *orn in intro + body * 64:
            if start + t >= end - 1e-6:
                break
            dur = beats * self.beat
            events.append((t, dur, hz(name) if name else None, 1.0, orn[0] if orn else None))
            t += dur
        self.add(bus, inst(events, end - start, self.beat), start, end)

    def mehter_usul(self, start: float, end: float):
        """Mehter march in eighths: davul düm . tek . düm düm tek . per bar, nakkare on every eighth,
        kös on every downbeat, zil crash every second bar."""
        davul = ["D", None, "T", None, "D", "D", "T", None]
        accent = [1, .45, .75, .45, .9, .5, .75, .55]
        step = self.beat / 2
        t, i = start, 0
        while t < end - 1e-6:
            pos, bar = i % 8, i // 8
            if davul[pos] == "D":
                self.add("davul", davul_dum(1.0 if pos == 0 else 0.8, seed=i % 5), t)
            elif davul[pos] == "T":
                self.add("davul", davul_tek(0.85, seed=i % 7), t)
            self.add("nakkare", nakkare(accent[pos], high=bool(i % 2), seed=i % 4), t)
            if pos == 0:
                self.add("kos", kos(1.0 if bar % 2 == 0 else 0.7, seed=bar % 3), t)
                if bar % 2 == 0:
                    self.add("zil", zil(1.0 if bar == 0 else 0.7, seed=bar % 3), t)
            t += step
            i += 1

    def tremolo(self, name: str, start: float, end: float, vel=0.6, per_beat=4, crescendo=0.0):
        step = self.beat / per_beat
        t, i = start, 0
        while t < end - 1e-6:
            p = (t - start) / max(1e-6, end - start)
            accent = 1.0 if i % per_beat == 0 else 0.7
            self.add("saz", saz(hz(name), step, vel * accent * (1 + crescendo * p), short=True), t, end)
            t += step
            i += 1

    def usul(self, start: float, end: float, vel=1.0, pattern="duyek", crescendo=0.0):
        """Düyek (8/8): düm tek . tek düm . tek .  — in eighth notes."""
        pats = {
            "duyek": ["D", "T", None, "T", "D", None, "T", None],
            "half": ["D", None, None, None, "D", None, None, None],
            "tek": [None, "T", None, "T", None, "T", "T", None],
            "eighths": ["D", "T", "T", "T", "D", "T", "T", "T"],
        }[pattern]
        step = self.beat / 2
        t, i = start, 0
        while t < end - 1e-6:
            p = (t - start) / max(1e-6, end - start)
            v = vel * (1 + crescendo * p)
            hit = pats[i % len(pats)]
            if hit == "D":
                self.add("perc", dum(v), t)
            elif hit == "T":
                self.add("perc", tek(v * 0.8, seed=i), t)
            t += step
            i += 1


MELODY_BAND = [  # lively saz tune, eighth notes
    ("A4", .5), ("G4", .5), ("F#4", .5), ("G4", .5), ("A4", 1), ("A4", .5), ("Bb4", .5),
    ("A4", .5), ("G4", .5), ("F#4", .5), ("Eb4", .5), ("D4", 2),
    ("D4", .5), ("Eb4", .5), ("F#4", .5), ("G4", .5), ("A4", .5), ("Bb4", .5), ("C5", .5), ("Bb4", .5),
    ("A4", .5), ("Bb4", .5), ("A4", .5), ("G4", .5), ("F#4", 1), ("G4", .5), ("F#4", .5),
    ("D5", 1), ("C5", .5), ("Bb4", .5), ("A4", 1), ("G4", .5), ("F#4", .5),
    ("G4", .5), ("A4", .5), ("G4", .5), ("F#4", .5), ("Eb4", .5), ("F#4", .5), ("D4", 1),
]
MEHTER_INTRO = [  # fanfare on the harmonic series of D (partials 4:6:8, then 6:5): only pure fifths, octaves, thirds
    ("D4", .5), ("A4", .5), ("D5", 2), ("A4", .5), ("F#4", .5),
    ("G4", .5), ("A4", .5), ("Bb4", .5), ("A4", .5), ("G4", .5), ("F#4", .5), ("D4", 1),
]
MELODY_MEHTER = [  # heroic march: dotted pick-ups, leaps to the dominant, chord tones on the strong beats
    ("D4", .75), ("D4", .25), ("A4", 1, "grace"), ("A4", .5), ("Bb4", .5), ("A4", 1),
    ("G4", .5), ("A4", .5), ("Bb4", .5), ("C5", .5), ("A4", 2),
    ("Bb4", .75), ("A4", .25), ("G4", .5), ("F#4", .5), ("G4", .75), ("F#4", .25), ("Eb4", .5), ("F#4", .5),
    ("D4", 1), ("Eb4", .5), ("F#4", .5), ("D4", 2),
    ("A4", .75), ("A4", .25), ("D5", 1, "grace"), ("D5", .5), ("C5", .5), ("D5", 1),
    ("Eb5", .5), ("D5", .5), ("C5", .5), ("Bb4", .5), ("A4", 2),
    ("G4", .75), ("A4", .25), ("Bb4", .5), ("A4", .5), ("G4", .5), ("F#4", .5), ("G4", 1),
    ("F#4", .5), ("Eb4", .5), ("D4", 2), (None, 1),
]
RIFF_SNEAKY = [  # staccato
    ("D4", .5), (None, .5), ("F#4", .5), (None, .5), ("G4", .5), ("A4", .5), (None, .5), ("F#4", .5),
    ("Eb4", .5), (None, .5), ("D4", .5), (None, .5), ("A3", 1), (None, 1),
]
NEY_INTRO = [("A4", 2), ("Bb4", 1), ("A4", 1), ("G4", 1), ("F#4", 1)]
NEY_SAD = [("D5", 2), ("C5", 1), ("Bb4", 1), ("A4", 2), ("G4", 1), ("F#4", 1)]
NEY_MELANCHOLY = [("A4", 1.5), ("G4", .5), ("F#4", 1), ("Eb4", 1), ("D4", 3)]


def _merge_spans(scenes: list[dict], moods: dict, total: float, grid) -> list[tuple]:
    """Consecutive scenes with the same mood play as one section, starting on the beat grid."""
    spans = []
    for i, s in enumerate(scenes):
        mood = moods[s["id"]]
        kind = mood if isinstance(mood, str) else mood["type"]
        a = 0.0 if i == 0 else grid(s["start"])
        if spans and spans[-1][0] == kind and isinstance(mood, str):
            spans[-1][3].append(s)
        else:
            spans.append([kind, mood, a, [s]])
    out = []
    for k, (kind, mood, a, group) in enumerate(spans):
        b = spans[k + 1][2] if k + 1 < len(spans) else total
        out.append((kind, mood, a, b, group))
    return out


def compose(scenes: list[dict], total: float, moods: dict, bpm: float = 100) -> np.ndarray:
    """moods: scene id -> "intro" | "band" | "mehter" | "sneaky" | "sad" | "tension" | "melancholy" | "finale"
    or {"type": "climax", "peak": <event>, "hit": <event>} (rise to the peak, held breath, hit on the event)."""
    beats = max(1, round(total * bpm / 60))
    sc = Score(total, beats)
    cut = total - 0.24

    for kind, mood, a, b, group in _merge_spans(scenes, moods, total, sc.grid):
        if kind == "intro":  # ney over the drone
            sc.add("dem", dem(hz("D3"), b - a + 0.8, 0.6), a)
            sc.phrase("ney", NEY_INTRO, a + 0.15, b, ney, 0.8, loop=False)
        elif kind == "band":  # full folk band
            sc.add("dem", dem(hz("D3"), b - a + 0.8, 0.7), a)
            sc.phrase("saz", MELODY_BAND, a, b, saz, 0.9)
            sc.usul(a, b, 0.8, "duyek")
        elif kind == "mehter":  # Janissary band: fanfare, then the march on bağlamas over davul, kös, nakkare, zil
            sc.add("dem", dem(hz("D3"), b - a + 0.8, 0.5), a)
            sc.add("dem", dem(hz("A3"), b - a + 0.8, 0.3), a)
            sc.line("mehter_saz", MEHTER_INTRO, MELODY_MEHTER, a, b, baglama)
            sc.mehter_usul(a, b)
        elif kind == "sneaky":
            sc.phrase("saz", RIFF_SNEAKY, a, b, saz, 0.85, short=True)
            sc.usul(a, b, 0.6, "tek")
        elif kind == "sad":  # ney, low drone, slow düm like a heartbeat
            sc.add("dem", dem(hz("D3"), b - a + 0.8, 0.6), a)
            sc.phrase("ney", NEY_SAD, a, b, ney, 0.75, loop=False)
            sc.usul(a, b, 0.5, "half")
        elif kind == "tension":  # low tremolo D/Eb
            sc.add("dem", dem(hz("A2"), b - a + 0.8, 0.8), a)
            t = a
            while t < b - 1e-6:
                sc.tremolo("D4" if int(round((t - a) / sc.beat)) % 4 < 2 else "Eb4", t, min(b, t + 2 * sc.beat), 0.5)
                t += 2 * sc.beat
            sc.usul(a, b, 0.7, "half")
        elif kind == "climax":  # rising tremolo + accelerating drums, held breath, then the hit
            ev = group[-1]["events"]
            peak, hit = ev[mood["peak"]], ev[mood["hit"]]
            climb = ["D4", "Eb4", "F#4", "G4", "A4", "Bb4", "C5", "D5"]
            step = (peak - a) / len(climb)
            for i, n in enumerate(climb):
                sc.tremolo(n, a + i * step, a + (i + 1) * step, 0.45, per_beat=4, crescendo=0.4)
            sc.usul(a, peak, 0.6, "eighths", crescendo=0.8)
            sc.add("dem", dem(hz("D3"), hit - a + 0.4, 0.8), a)
            sc.add("ney", ney(hz("D5"), hit - peak, 0.9), peak)
            sc.add("perc", dum(1.6), hit)
            for n in ("D3", "A3", "D4", "F#4"):
                sc.add("saz", saz(hz(n), 1.5, 0.9), hit)
            sc.add("dem", dem(hz("D3"), b - hit + 0.8, 0.5), hit)
        elif kind == "melancholy":
            sc.add("dem", dem(hz("D3"), b - a + 0.8, 0.5), a)
            sc.phrase("ney", NEY_MELANCHOLY, a, b, ney, 0.75, loop=False)
        elif kind == "finale":  # drone + rising tremolo under the drum roll; stops dead with it
            sc.add("dem", dem(hz("D3"), cut - a, 0.7), a)
            rise = ["A4", "Bb4", "C5", "D5"]
            step = (cut - a) / len(rise)
            for i, n in enumerate(rise):
                sc.tremolo(n, a + i * step, a + (i + 1) * step, 0.35 + 0.15 * i, per_beat=4)
        else:
            raise ValueError(f"unknown music mood: {kind}")

    # mix: gentle stereo placement + a small hall (stereo buses arrive pre-panned)
    pan = {"saz": -0.25, "ney": 0.25, "dem": 0.0, "perc": 0.1, "davul": 0.05, "kos": -0.1, "nakkare": -0.35, "zil": 0.35}
    gain = {"saz": 0.9, "ney": 0.8, "dem": 0.45, "perc": 0.8,
            "mehter_saz": 1.0, "davul": 0.95, "kos": 0.75, "nakkare": 0.3, "zil": 0.2}
    out = np.zeros((sc.n, 2))
    for k, v in sc.bus.items():
        if v.ndim == 2:
            out += v * gain[k]
            continue
        out[:, 0] += v * gain[k] * np.sqrt(0.5 * (1 - pan[k]))
        out[:, 1] += v * gain[k] * np.sqrt(0.5 * (1 + pan[k]))
    rng = np.random.default_rng(11)
    ir_t = _t(1.6)
    ir = rng.standard_normal((len(ir_t), 2)) * np.exp(-ir_t * 4.5)[:, None]
    ir[: int(0.012 * SR)] = 0
    wet = np.stack([fftconvolve(out[:, c], ir[:, c])[: sc.n] for c in range(2)], axis=1)
    out = out + wet * (0.25 * np.abs(out).max() / max(1e-9, np.abs(wet).max()))
    k = int(round(cut * SR))
    out[k:] = 0  # "kesiliyor": dead stop together with the drum roll
    f8 = int(0.008 * SR)
    out[k - f8:k] *= np.linspace(1, 0, f8)[:, None]
    return (out / max(1e-9, np.abs(out).max()) * 0.8).astype(np.float32)
