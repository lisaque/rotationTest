// Installing on a phone, and notifications to and from the team.
import { notifications } from "./config.js";
import { shared, store } from "./store.js";
import { chosen, DEFAULTS } from "./alerts.js";

export const on = shared && !!notifications?.url && !!notifications?.publicKey;
export const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
export const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const able = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const text = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function deviceId(endpoint) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)));
  return [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
let worker;
if ("serviceWorker" in navigator) worker = navigator.serviceWorker.register("sw.js").then(() => navigator.serviceWorker.ready).catch(() => null);

/** "home-screen" (iPhone needs installing first), "unable", "blocked", "off" or "on" */
export async function state() {
  if (!able) return apple && !installed ? "home-screen" : "unable";
  if (Notification.permission === "denied") return "blocked";
  const sub = await (await worker)?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}
const WANTS = "sunday-set-wants";
/** What this device is notified about: ids from alerts.js. */
export function wants() {
  try { return chosen(JSON.parse(localStorage.getItem(WANTS))); } catch { return [...DEFAULTS]; }
}
async function keep(sub, list) {
  const { endpoint } = sub;
  const id = await deviceId(endpoint);
  // "all" is what the database rules and older versions of the Worker look at.
  const all = list.some((x) => !DEFAULTS.includes(x));
  await store.putDevice(id, { endpoint, p256dh: text(sub.getKey("p256dh")), auth: text(sub.getKey("auth")), all, wants: list });
  try { localStorage.setItem(WANTS, JSON.stringify(list)); } catch { /* the shared copy still counts */ }
}
/** Saves which notifications this device gets. */
export async function choose(list) {
  const sub = await (await worker)?.pushManager.getSubscription();
  if (!sub) throw new Error("not turned on");
  await keep(sub, chosen(list));
}
/** Must be called straight from a tap: phones only ask for permission then. */
export async function turnOn() {
  if ((await Notification.requestPermission()) !== "granted") return false;
  const reg = await worker;
  if (!reg) throw new Error("no service worker");
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(notifications.publicKey) }));
  await keep(sub, wants());
  return true;
}
export async function turnOff() {
  const sub = await (await worker)?.pushManager.getSubscription();
  if (!sub) return;
  await store.removeDevice(await deviceId(sub.endpoint));
  await sub.unsubscribe();
}
/** Phones replace their push address now and then: keep the shared list right each time the app opens. */
export async function refresh() {
  if (!on || !able || Notification.permission !== "granted") return;
  const sub = await (await worker)?.pushManager.getSubscription();
  if (sub) await keep(sub, wants());
}

let token = "";
export async function send(message) {
  if (!on) return null;
  token = (await store.token().catch(() => token)) || token;
  const res = await fetch(notifications.url, { method: "POST", keepalive: true, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(message) });
  if (!res.ok) throw new Error(`notifications answered ${res.status}`);
  return res.json();
}
export async function test() {
  const sub = await (await worker)?.pushManager.getSubscription();
  return send({ kind: "test", device: await deviceId(sub.endpoint), title: "Notifications work", body: "You’ll hear about the songs here." });
}

/* Small changes are gathered, so setting three keys sends one message, not three.
   Each line says which switches it belongs to, and the Worker gives every device only the lines it chose. */
const WAIT = 30000;
const gathered = new Map(); // day → { dayName, lines: Map(what → { line, kinds }) }
let timer;
let online = 0;
export const setOnline = (n) => (online = n);
const withCrowd = (kinds) => (online >= 3 ? [...new Set([...kinds, "crowd"])] : kinds);
const later = () => { clearTimeout(timer); timer = setTimeout(flush, WAIT); };
/** line: "" takes back a message that hasn't been sent yet. */
export function change(day, dayName, what, line, kinds) {
  if (!on) return;
  const g = gathered.get(day) || { dayName, lines: new Map() };
  const before = g.lines.get(what)?.kinds || [];
  if (line) g.lines.set(what, { line, kinds: withCrowd([...new Set([...before, ...kinds])]) }); else g.lines.delete(what);
  gathered.set(day, g);
  later();
}
export const songsAdded = (message) => send({ ...message, kind: "songs", kinds: withCrowd(["songs"]) });
/* The set is finished: every song has a singer's key. It waits as well, so a key that is still being
   tried out isn't announced. It replaces the smaller lines about that day on every device that wants it. */
const finished = new Map(); // day → { title, body, kinds }
export function ready(day, message) {
  if (!on || finished.get(day)?.body === message.body) return; // nothing new: don't start the wait again
  finished.set(day, { ...message, kinds: withCrowd(message.kinds) });
  later();
}
export const isReady = (day) => finished.has(day);
export const notReady = (day) => finished.delete(day);
export function flush() {
  clearTimeout(timer);
  for (const day of new Set([...finished.keys(), ...gathered.keys()])) {
    const main = finished.get(day);
    const g = gathered.get(day);
    const parts = [...(g?.lines.values() || [])];
    if (!main && !parts.length) continue;
    const rest = { restTitle: `Changes for ${g?.dayName || ""}`.trim(), parts };
    // title and body on their own are for a Worker that hasn't been updated yet.
    const message = main ? { kind: "ready", ...main, ...rest }
      : { kind: parts.some((p) => p.kinds.includes("crowd")) ? "crowd" : "changes", title: rest.restTitle, body: parts.map((p) => p.line).join(". "), kinds: [], ...rest };
    send({ day, ...message }).catch((e) => console.warn(e));
  }
  finished.clear();
  gathered.clear();
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });

/* Android offers an install button; iPhones have no such thing and need the Share menu. */
let offer = null;
let changed = () => {};
export const onInstallOffer = (cb) => (changed = cb);
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); offer = e; changed(); });
addEventListener("appinstalled", () => { offer = null; changed(); });
export const canInstall = () => !!offer;
export async function install() { const o = offer; offer = null; await o?.prompt(); changed(); }
