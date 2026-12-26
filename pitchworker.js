// Moves a clip's pitch beside the page, so the app stays responsive while it works.
import { shiftPitch } from "./pitch.js";
self.onmessage = (ev) => {
  const out = shiftPitch(ev.data.samples, ev.data.semitones);
  self.postMessage(out, [out.buffer]);
};
