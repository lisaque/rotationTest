// Works out a song's key from its sound. Pure maths: no network, no page. Tested by tests/keyfinder.test.mjs.
//
// 1. Find the notes sounding in each moment (spectrum peaks, corrected for songs tuned a little sharp or flat).
// 2. Add up how much of each of the 12 notes there is.
// 3. Compare that with what a song in each of the 12 keys typically looks like, resting on its 1 or on its 6.
//
// Keys are named by their 1, as the team does: a song resting on Am comes out as C, with Am as its 6.
import { KEYS } from "./music.js";

export const RATE = 22050; // samples per second the audio must be converted to first
const SIZE = 16384;
const HOP = 4096;
const LOW = 60;
const HIGH = 2100;
const BASS = 52; // the E below middle C and everything under it
// How strongly each step of the scale is heard in pop and band music, from the home note upwards.
const MAJOR = [1, 0, 0.42, 0, 0.53, 0.37, 0, 0.77, 0, 0.38, 0.21, 0.3];
const MINOR = [1, 0, 0.36, 0.39, 0, 0.38, 0, 0.74, 0.27, 0, 0.42, 0.23];
const SCALE = [1, 0, 1, 0, 1, 0.9, 0, 1, 0, 1, 0, 0.8]; // the seven notes that belong to the key
// A sounding note also rings at its overtones, so each tone counts a little for the notes below it.
const BELOW = [[0, 1], [12, 0.6], [19.02, 0.36], [24, 0.22], [27.86, 0.13]];

/** Plain radix-2 FFT, in place. */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const step = (-2 * Math.PI) / len;
    const half = len >> 1;
    for (let k = 0; k < half; k++) {
      const wr = Math.cos(step * k);
      const wi = Math.sin(step * k);
      for (let i = k; i < n; i += len) {
        const j = i + half;
        const xr = re[j] * wr - im[j] * wi;
        const xi = re[j] * wi + im[j] * wr;
        re[j] = re[i] - xr; im[j] = im[i] - xi; re[i] += xr; im[i] += xi;
      }
    }
  }
}

/** The clear tones in each moment: [pitch in semitones, strength] */
function tones(samples) {
  const window = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const from = Math.floor((LOW * SIZE) / RATE);
  const to = Math.ceil((HIGH * SIZE) / RATE);
  const frames = [];
  for (let at = 0; at + SIZE <= samples.length; at += HOP) {
    const re = new Float64Array(SIZE);
    const im = new Float64Array(SIZE);
    for (let i = 0; i < SIZE; i++) re[i] = samples[at + i] * window[i];
    fft(re, im);
    const mag = new Float64Array(to + 2);
    let top = 0;
    for (let i = from - 1; i <= to + 1; i++) { mag[i] = Math.hypot(re[i], im[i]); if (mag[i] > top) top = mag[i]; }
    const found = [];
    if (top > 1e-3)
      for (let i = from; i <= to; i++) {
        if (mag[i] <= mag[i - 1] || mag[i] < mag[i + 1] || mag[i] < top * 0.01) continue;
        const [a, b, c] = [Math.log(mag[i - 1] + 1e-9), Math.log(mag[i] + 1e-9), Math.log(mag[i + 1] + 1e-9)];
        const bin = i + (a - c) / (2 * (a - 2 * b + c) || 1);
        found.push([12 * Math.log2((bin * RATE) / SIZE / 440) + 69, Math.sqrt(mag[i] / top)]);
      }
    frames.push(found);
  }
  return frames;
}

/** How much of each of the 12 notes there is. The bass counts twice, as it usually plays the home note. */
function noteTotals(frames, tuning) {
  const total = new Float64Array(12);
  for (const frame of frames) {
    const all = new Float64Array(12);
    const bass = new Float64Array(12);
    for (const [pitch, strength] of frame) {
      for (const [down, weight] of BELOW) {
        const p = pitch - tuning - down;
        const near = Math.round(p);
        all[((near % 12) + 12) % 12] += weight * strength * Math.cos(Math.PI * Math.abs(p - near)) ** 2;
      }
      if (pitch < BASS) bass[((Math.round(pitch - tuning) % 12) + 12) % 12] += strength;
    }
    const most = Math.max(...all) || 1;
    const mostBass = Math.max(...bass) || 1;
    for (let i = 0; i < 12; i++) total[i] += all[i] / most + bass[i] / mostBass;
  }
  return total;
}

function match(notes, shape, home) {
  const x = Array.from({ length: 12 }, (_, i) => notes[(home + i) % 12]);
  const mx = x.reduce((a, b) => a + b) / 12;
  const my = shape.reduce((a, b) => a + b) / 12;
  let xy = 0; let xx = 0; let yy = 0;
  for (let i = 0; i < 12; i++) { xy += (x[i] - mx) * (shape[i] - my); xx += (x[i] - mx) ** 2; yy += (shape[i] - my) ** 2; }
  return xx ? xy / Math.sqrt(xx * yy) : 0;
}
const rank = (notes) =>
  KEYS.map((key, i) => {
    const one = match(notes, MAJOR, i);
    const six = match(notes, MINOR, (i + 9) % 12);
    return { key, score: (Math.max(one, six) + match(notes, SCALE, i)) / 2, minor: six > one };
  }).sort((a, b) => b.score - a.score);

/** samples: one channel at RATE. Returns { key, clear, minor } or null if there is no music to judge. minor: it seems to rest on the 6. */
export function findKey(samples) {
  const frames = tones(samples);
  if (frames.filter((f) => f.length).length < 8) return null;
  // How far the whole recording sits from concert pitch, in semitones.
  let s = 0; let c = 0;
  for (const f of frames) for (const [p, w] of f) { s += w * Math.sin(2 * Math.PI * p); c += w * Math.cos(2 * Math.PI * p); }
  const tuning = Math.atan2(s, c) / (2 * Math.PI);
  const [first, second] = rank(noteTotals(frames, tuning));
  if (first.score < 0.4) return null;
  // Clear means: ahead of the runner-up, and heard in at least half of the clip on its own.
  const size = Math.floor(frames.length / 4);
  let agree = 0;
  for (let i = 0; i < 4; i++) if (rank(noteTotals(frames.slice(i * size, (i + 1) * size), tuning))[0].key === first.key) agree++;
  const lead = first.score - second.score;
  return { key: first.key, minor: first.minor, clear: lead >= 0.05 && agree >= 2, lead, agree };
}
