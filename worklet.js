class KSProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.fs = sampleRate;
    this.voices = [];
    // A voice can be born with the node itself, which makes offline rendering deterministic.
    const po = (options && options.processorOptions) || null;
    if (po && po.plucks) for (const p of po.plucks) this.pluck(p);
    else if (po && po.pluck) this.pluck(po.pluck);
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'pluck') this.pluck(m);
      else if (m.type === 'release') this.release(m.id);
      else if (m.type === 'allOff') this.voices.length = 0;
    };
  }

  // One voice = one delay line with a 2-tap lowpass inside the loop.
  pluck(m) {
    const fs = this.fs;
    const f0 = Math.min(Math.max(m.freq, 40), fs * 0.4);
    const bright = Math.min(Math.max(m.bright == null ? 0.6 : m.bright, 0), 1);
    // k is the loop-filter weight: 1 = dark (heavy smoothing), 0 = bright.
    const k = 1 - 0.82 * bright;
    // The 2-tap FIR (a0 + a1 z^-1) adds a phase delay of a1 = k/2 samples,
    // so the delay line is sized fs/f0 - k/2 to land the pitch exactly on f0.
    const delay = Math.max(2.2, fs / f0 - k / 2);
    const size = Math.ceil(delay) + 4;
    const vel = Math.min(Math.max(m.vel == null ? 0.6 : m.vel, 0.02), 1);
    const t60 = Math.min(7, Math.max(0.6, 3.4 * Math.pow(130 / f0, 0.5)));
    const g = Math.pow(10, -3 / (t60 * fs));

    // Excitation: a short burst of lowpassed noise, brightness follows the stroke.
    const buf = new Float32Array(size);
    const a = 0.12 + 0.8 * bright;
    let lp = 0;
    const amp = vel * 1.25;
    for (let i = 0; i < size; i++) {
      const n = Math.random() * 2 - 1;
      lp += a * (n - lp);
      buf[i] = lp * amp;
    }

    for (let i = this.voices.length - 1; i >= 0; i--) {
      if (this.voices[i].id === m.id) this.voices.splice(i, 1);
    }
    this.voices.push({
      id: m.id, buf, size, w: 0, delay, k, g,
      gain: 0, target: 1, silent: 0
    });
    while (this.voices.length > 10) this.voices.shift();
  }

  release(id) {
    for (const v of this.voices) if (v.id === id) v.target = 0;
  }

  read(buf, size, p) {
    if (p < 0) p += size;
    else if (p >= size) p -= size;
    const i0 = p | 0;
    const f = p - i0;
    const im1 = i0 === 0 ? size - 1 : i0 - 1;
    const i1 = i0 + 1 >= size ? 0 : i0 + 1;
    const i2 = i1 + 1 >= size ? 0 : i1 + 1;
    const s0 = buf[im1], s1 = buf[i0], s2 = buf[i1], s3 = buf[i2];
    // 4-point Lagrange (cubic) interpolation: keeps the loop length fractional and in tune.
    const c1 = 0.5 * (s2 - s0);
    const c2 = s0 - 2.5 * s1 + 2 * s2 - 0.5 * s3;
    const c3 = 0.5 * (s3 - s0) + 1.5 * (s1 - s2);
    return s1 + f * (c1 + f * (c2 + f * c3));
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const L = out[0];
    const R = out[1] || null;
    const n = L.length;
    L.fill(0);
    if (R) R.fill(0);
    // keep the sum of many strings from stacking up: loudness stays roughly even
    const norm = 1 / Math.max(1, Math.pow(this.voices.length, 0.85));

    const attack = 1 / (0.004 * this.fs);
    const decay = 1 / (0.13 * this.fs);

    for (let vi = this.voices.length - 1; vi >= 0; vi--) {
      const v = this.voices[vi];
      const buf = v.buf, size = v.size, delay = v.delay, k = v.k, g = v.g;
      const a0 = 1 - k * 0.5, a1 = k * 0.5;
      let w = v.w, peak = 0;
      for (let i = 0; i < n; i++) {
        const y0 = this.read(buf, size, w - delay);
        const y1 = this.read(buf, size, w - delay - 1);
        let s = (a0 * y0 + a1 * y1) * g;
        if (s > -1e-7 && s < 1e-7) s = 0;
        buf[w] = s;
        w = w + 1 >= size ? 0 : w + 1;
        if (v.gain < v.target) v.gain = Math.min(v.target, v.gain + attack);
        else if (v.gain > v.target) v.gain = Math.max(v.target, v.gain - decay);
        const o = y0 * v.gain * norm;
        L[i] += o;
        if (R) R[i] += o;
        const av = o < 0 ? -o : o;
        if (av > peak) peak = av;
      }
      v.w = w;
      if (v.target === 0 && v.gain <= 0) { this.voices.splice(vi, 1); continue; }
      if (peak < 1e-5) { if (++v.silent > 10) this.voices.splice(vi, 1); }
      else v.silent = 0;
    }
    return true;
  }
}
registerProcessor('ks-voice', KSProcessor);
