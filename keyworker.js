// Runs the key finder beside the page, so the app stays responsive while it listens.
import { findKey } from "./keyfinder.js";
self.onmessage = (ev) => self.postMessage(findKey(ev.data));
