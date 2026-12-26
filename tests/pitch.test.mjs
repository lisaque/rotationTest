import test from "node:test";
import assert from "node:assert/strict";
import { shiftPitch } from "../pitch.js";

const RATE = 22050;
const tone = (hz, seconds = 2) => Float32Array.from({ length: RATE * seconds }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / RATE));
/** The strongest frequency in the middle of a sound, found by trying each candidate within a semitone of a guess. */
function pitchOf(x, near) {
  const part = x.subarray(x.length / 4, (3 * x.length) / 4);
  let best = 0; let bestPower = -1;
  for (let hz = near / 1.06; hz <= near * 1.06; hz += 0.5) {
    let s = 0; let c = 0;
    for (let i = 0; i < part.length; i += 2) { s += part[i] * Math.sin((2 * Math.PI * hz * i) / RATE); c += part[i] * Math.cos((2 * Math.PI * hz * i) / RATE); }
    if (s * s + c * c > bestPower) { bestPower = s * s + c * c; best = hz; }
  }
  return best;
}
const cents = (a, b) => 1200 * Math.log2(a / b);

test("moves the pitch by whole semitones and keeps the length", () => {
  for (const n of [3, -2, 5, -6, 12]) {
    const out = shiftPitch(tone(440), n);
    assert.equal(out.length, RATE * 2);
    const want = 440 * 2 ** (n / 12);
    const got = pitchOf(out, want);
    assert.ok(Math.abs(cents(got, want)) < 15, `${n} semitones: got ${got} Hz, wanted ${want.toFixed(1)} Hz`);
  }
});

test("keeps the sound about as loud, and no shift leaves it unchanged", () => {
  const x = tone(330);
  const rms = (a) => Math.sqrt(a.subarray(a.length / 4, (3 * a.length) / 4).reduce((s, v) => s + v * v, 0) / (a.length / 2));
  const out = shiftPitch(x, 4);
  assert.ok(Math.abs(rms(out) / rms(x) - 1) < 0.25, `loudness ratio ${rms(out) / rms(x)}`);
  assert.deepEqual(shiftPitch(x, 0), x);
});
