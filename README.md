# أوتار في الهوا — Air Strings

A camera instrument. The front camera tracks your hands, strings hang in the air in
front of you, and you play them with a fingertip.

Built from the reel's own specification:

- **Hand tracking** — Google MediaPipe `HandLandmarker` (`@mediapipe/tasks-vision`),
  21 landmarks per hand, two hands.
- **Strings** — pinch with both hands and a string is drawn between the two pinch
  points. Let go and it stays hanging where it was.
- **Note from length** — longer is lower. 24 notes drawn from the five-note scale
  C, D, Eb, G, Ab (C2 up to G6).
- **Playing** — a fingertip crossing a string plays it. Finger speed sets volume and
  brightness.
- **Sound** — no samples. Every string is synthesised with Karplus–Strong
  (delay line + lowpass in the feedback path) inside an `AudioWorkletProcessor`.
- **Graphics** — canvas 2D.

## Using it

Open the page on the phone, tap **ابدأ** once (iOS needs that gesture before it will
open the camera or start audio), allow the camera, and add it to the home screen.

Hold the phone sideways. Landscape is the case the page is laid out for: the picture
fills the screen edge to edge, with the strings and the skeleton over it. The crop is
capped, so no more than a third of the frame's height is lost however wide the screen
is. Portrait still works: the picture is fitted by width, and if that leaves it less
than half the screen tall it is scaled up to twice the width fit, so at least half the
frame's width stays on screen. Whatever the picture does not cover is filled with a
blurred, darkened copy of the same frame, so the screen always looks whole. The
transform is settled once per layout and never moves with your hands.

The camera is asked for the widest frame it will give: 1920x1080 first, then 720p, then
a bare request, and where the phone exposes a camera zoom it is pulled back to its
widest setting. A page cannot pick the lens, so this is the whole of the frame the front
camera returns, shown as large as the screen allows.

| Gesture | Result |
| --- | --- |
| Pinch with both hands, let go | A string hangs where you left it |
| One fingertip across a string | Plays it |
| Open hand swept across a string | Cuts it, silently |
| **امسح الكل** (hold ~½ s) | Clears every string |

Up to 8 strings hang at once. The oldest is retired when a ninth is added.

## How it is put together

One file, no build step: `index.html` holds the styles, the app, and the worklet
source (which is loaded from a blob URL). The only external pieces are the MediaPipe
bundle, its wasm files and the hand model, all fetched from the CDN.

Details worth knowing:

- **Tuning.** The delay line is sized `fs / f0 - k/2`, where `k` is the loop filter's
  weight: the two-tap lowpass adds `k/2` samples of phase delay, so subtracting it
  lands the pitch on the note instead of a few cents above it. The delay is read with
  4-point Lagrange interpolation so the fractional part is real. Measured error across
  all 24 notes: ≤ 1.5 cents at both 44.1 kHz and 48 kHz.
- **No crackle.** Voices are normalised by `1/n^0.85` inside the worklet, then a
  compressor and a `tanh` soft-clip shaper. Eight strings at once peak at 0.65 with
  zero clipped samples.
- **Pluck vs cut.** A cut needs the *whole hand*: all four fingers extended past
  their middle joints, thumb out, fingertips fanned wider than the knuckles, and at
  least two of {palm, four fingertips} crossing the string in one step. A single
  fingertip crossing, on a hand that is not open, plucks. An open hand never plucks.
- **The picture.** Drawn on the canvas, not laid out by CSS: the frame rect is computed
  once from the stage and the video dimensions (landscape: fill the screen, capped so at
  most 30% of the frame's height is cropped; portrait: fit the width, up to a 2x width
  fit), and the landmarks are mapped into that same rect, so the skeleton cannot drift
  from the picture. Nothing recomputes it except a resize or a rotation.
- **Degrading.** Frame time is measured continuously. If it stays above ~42 ms the app
  steps down through four levels: a smaller detection input (384 → 224 px wide), then
  every second frame. It steps back up when frames get cheap again. The number of hands
  is never one of the things given up: the model is asked for two hands and the app
  listens for two hands at every level, because a string takes two. `?debug` shows the
  level, the frame time and the string count.

## What was verified, and how

Driven headless Chrome with a fake camera (a video of two real hands) and synthetic
landmarks:

- page loads, one tap opens camera + AudioContext + model; camera is mirrored and live
- the model loads from the CDN and tracks the hands in the fake video (21 landmarks,
  classified as open hands)
- pinch → string, note chosen from length (150 px → G5, index 18 of 24)
- fingertip sweep → one pluck at 783.99 Hz, the string's own note
- open-hand sweep → cut, and no sound
- pinch → not a cut
- 9th string retires the oldest (cap 8)
- clear-all control clears everything
- rotation resizes the canvas and keeps the strings
- tab hidden → loop and video pause, audio ducks; visible again → resumes
- model fetch blocked → error in words, camera still running
- camera denied → Arabic explanation, retry button
- all 24 notes rendered offline and pitch-measured: max 1.5 cents error
- 8 voices at once: peak 0.65, no clipping, no NaN

### The landscape round

Same headless harness, a still of two real hands as the camera feed, a 0.1 grid burned
into the fake frame so the picture rect is visible:

- 844x390 landscape: the picture fills the screen — 100% of the frame's width on screen,
  82% of its height — and the model tracks both hands, with each skeleton landing on the
  hand in the picture
- 390x844 portrait: unchanged, 50% of the frame's width on screen, both hands tracked
- 1440x900 desktop: fills the screen, 90% of the frame's width on screen
- every level of the ladder (0-3): `maxHands` 2 and `numHands` 2
- the picture rect is byte-identical before and after hands move across the frame
- audio: `worklet.js` loads from its file into the live graph, and a pinch-then-sweep
  through the real interaction path measures 0.35 peak on the master bus (0.58 at the
  worklet output, 0.92 rendered offline)
- the start gate fits a 390 px-tall landscape screen without scrolling

Not tested: a real hand in front of a real iPhone camera, real-world frame rate on a
phone, and iOS Safari itself (the tests ran in desktop Chrome). Frame time in the
headless test is meaningless — software WebGL made it ~2-4 s per frame, which is why the
app degraded all the way down and still tracked correctly. The wider camera request and
the zoom-to-widest call cannot be verified without a phone: the fake camera ignores the
constraints, and no desktop Chrome exposes a camera zoom.
