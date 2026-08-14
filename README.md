# 🎨 Sound Doodle

Draw on a canvas with your mouse or finger — every stroke becomes music. No audio files, no build step: everything is synthesized live in the browser with the Web Audio API.

## How it works

- **Pitch** — vertical position on the canvas maps to a 3-octave pentatonic scale, so no matter where you draw, notes always sound musically "correct."
- **Instrument** — each of the 6 colors plays a different oscillator waveform (sine, triangle, square, sawtooth), giving each one its own timbre.
- **Expression** — how fast you drag controls volume and filter brightness: slow strokes are soft, held notes; fast flicks are bright, percussive blips.
- **Multi-touch** — each finger/pointer gets tracked independently, so you can layer notes.

## Features

- 🖌️ Freehand drawing with adjustable brush size, volume, and per-color instrument
- ⏺️ **Record** — captures every stroke (position, color, size, timing)
- ▶️ **Play** — replays a recorded doodle exactly as drawn, redrawing strokes and re-triggering audio in sync
- ✨ **Preset doodles** — four built-in patterns that play themselves through the same record/playback engine:
  - 🌊 Wave — five overlapping sine waves
  - 🌀 Spiral — a rainbow spiral built from six color segments
  - 💗 Heart — a parametric heart curve
  - ⚡ Zigzag — staccato bouncing notes

## Running it locally

No dependencies or build step — just serve the folder statically:

```bash
python -m http.server 5173
```

Then open `http://localhost:5173` in your browser. (Opening `index.html` directly as a `file://` URL also works in most browsers, but a local server avoids any relative-path quirks.)

## Files

| File | Purpose |
|---|---|
| `index.html` | Page structure and controls |
| `style.css` | Dark, neon-glow visual styling |
| `script.js` | Canvas drawing, Web Audio synthesis, recording/playback engine, preset generators |

## Tech

Plain HTML, CSS, and JavaScript — no frameworks, no dependencies. Uses the Canvas 2D API for drawing and the Web Audio API (`OscillatorNode`, `GainNode`, `BiquadFilterNode`) for sound.
