import test from "node:test";
import assert from "node:assert/strict";
import { findKey, RATE } from "../keyfinder.js";

/** Ten seconds of chords with a bass and overtones, tuned cents sharp. */
function band(chords, up, cents = 0) {
  const out = new Float32Array(RATE * 12);
  chords.concat(chords, chords).forEach((chord, n) => {
    const at = n * RATE;
    for (const [p, loud] of [...chord.map((p) => [p + 48, 0.12]), [chord[0] + 36, 0.3]])
      for (let k = 1; k <= 4; k++)
        for (let i = 0; i < RATE; i++) out[at + i] += (loud / k) * Math.exp((-1.5 * i) / RATE) * Math.sin((2 * Math.PI * 440 * 2 ** ((p + up + cents / 100 - 69) / 12) * k * i) / RATE);
  });
  return out;
}
const C = [0, 4, 7]; const Dm = [2, 5, 9]; const Em = [4, 7, 11]; const F = [5, 9, 12]; const G = [7, 11, 14]; const Am = [9, 12, 16];
const NAMES = ["C", "D♭", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

test("finds the 1 in all twelve keys, also when tuned sharp or flat", () => {
  NAMES.forEach((name, up) => assert.equal(findKey(band([C, G, Am, F], up, up % 2 ? 20 : -20)).key, name));
});
test("a song with only minor chords is still named by its 1", () => {
  const r = findKey(band([Am, Dm, Em, Am], 0));
  assert.equal(r.key, "C"); assert.equal(r.minor, true);
});
test("silence and noise give no confident answer", () => {
  assert.equal(findKey(new Float32Array(RATE * 12)), null);
  const r = findKey(Float32Array.from({ length: RATE * 12 }, (_, i) => Math.sin(i * i * 0.37) * 0.3));
  assert.ok(!r || !r.clear);
});
