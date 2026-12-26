// Moves a recording up or down by whole semitones without changing its speed. Pure maths: no network, no page.
// Tested by tests/pitch.test.mjs.
//
// 1. Stretch the sound in time with a phase vocoder: cut it into overlapping slices, keep each slice's
//    frequencies, and lay the slices further apart (or closer together) while keeping their phases joined up.
// 2. Play the stretched sound back faster (or slower) so it has its old length again. Its pitch moves by the
//    same factor.
import { fft } from "./keyfinder.js";

const SIZE = 2048;
const HOP = 512;

/** Inverse FFT, in place, through the forward one. */
function ifft(re, im) {
  for (let i = 0; i < im.length; i++) im[i] = -im[i];
  fft(re, im);
  const n = re.length;
  for (let i = 0; i < n; i++) { re[i] /= n; im[i] = -im[i] / n; }
}

/** The same sound, stretched to about `factor` times its length. Returns the factor actually used. */
function stretch(x, factor) {
  const out = Math.max(1, Math.round(HOP * factor));
  const window = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const frames = Math.max(1, Math.ceil((x.length - SIZE) / HOP) + 1);
  const y = new Float64Array((frames - 1) * out + SIZE);
  const weight = new Float64Array(y.length);
  const half = SIZE / 2;
  const last = new Float64Array(half + 1);
  const sum = new Float64Array(half + 1);
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  for (let f = 0; f < frames; f++) {
    const at = f * HOP;
    for (let i = 0; i < SIZE; i++) { re[i] = (x[at + i] || 0) * window[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k <= half; k++) {
      const mag = Math.hypot(re[k], im[k]);
      const phase = Math.atan2(im[k], re[k]);
      const expected = (2 * Math.PI * k * HOP) / SIZE;
      let d = phase - last[k] - expected;
      d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
      last[k] = phase;
      // The frequency this bin really holds, carried forward over the longer (or shorter) step.
      sum[k] = f === 0 ? phase : sum[k] + ((expected + d) * out) / HOP;
      re[k] = mag * Math.cos(sum[k]);
      im[k] = mag * Math.sin(sum[k]);
      if (k > 0 && k < half) { re[SIZE - k] = re[k]; im[SIZE - k] = -im[k]; }
    }
    ifft(re, im);
    const to = f * out;
    for (let i = 0; i < SIZE; i++) { y[to + i] += re[i] * window[i]; weight[to + i] += window[i] * window[i]; }
  }
  for (let i = 0; i < y.length; i++) if (weight[i] > 1e-3) y[i] /= weight[i];
  return { y, used: out / HOP };
}

/** samples: one channel. Returns a new channel of the same length, `semitones` higher (or lower if negative). */
export function shiftPitch(samples, semitones) {
  if (!semitones) return Float32Array.from(samples);
  const { y, used } = stretch(samples, 2 ** (semitones / 12));
  const out = new Float32Array(samples.length);
  // Read the stretched sound back `used` times faster, which puts it back to its old length.
  for (let i = 0; i < out.length; i++) {
    const p = i * used;
    const j = Math.floor(p);
    const a = y[j] || 0;
    out[i] = a + ((y[j + 1] || 0) - a) * (p - j);
  }
  return out;
}
