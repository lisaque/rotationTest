// Installing on a phone, and notifications to and from the team.
import { notifications } from "./config.js";
import { shared, store } from "./store.js";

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
async function keep(sub, all) {
  const { endpoint } = sub;
  const id = await deviceId(endpoint);
  await store.putDevice(id, { endpoint, p256dh: text(sub.getKey("p256dh")), auth: text(sub.getKey("auth")), all });
  localStorage.setItem("sunday-set-all", all ? "1" : "");
}
export const wantsAll = () => localStorage.getItem("sunday-set-all") !== "";
/** Must be called straight from a tap: phones only ask for permission then. */
export async function turnOn(all = true) {
  if ((await Notification.requestPermission()) !== "granted") return false;
  const reg = await worker;
  if (!reg) throw new Error("no service worker");
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(notifications.publicKey) }));
  await keep(sub, all);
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
  if (sub) await keep(sub, wantsAll());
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
  return send({ kind: "test", device: await deviceId(sub.endpoint), title: "Notifications work", body: "You’ll hear about new songs here." });
}

/* Small changes are gathered, so setting three keys sends one message, not three.
   A change made while 3 or more people have the app open goes to everyone, whatever they chose. */
const WAIT = 30000;
const gathered = new Map(); // day → Map(what → line)
let timer;
let online = 0;
export const setOnline = (n) => (online = n);
export const crowd = () => online >= 3;
export function change(day, dayName, what, line) {
  if (!on) return;
  const g = gathered.get(day) || { dayName, lines: new Map(), crowd: false };
  if (line) { g.lines.set(what, line); if (crowd()) g.crowd = true; } else g.lines.delete(what);
  gathered.set(day, g);
  clearTimeout(timer);
  timer = setTimeout(flush, WAIT);
}
/* The set is finished: every song has a singer's key. It waits as well, so a key that is still being
   tried out isn't announced, and it replaces the smaller messages about that day. */
const finished = new Map(); // day → { title, body }
export function ready(day, message) {
  if (!on) return;
  finished.set(day, message);
  clearTimeout(timer);
  timer = setTimeout(flush, WAIT);
}
export const isReady = (day) => finished.has(day);
export const notReady = (day) => finished.delete(day);
export function flush() {
  clearTimeout(timer);
  for (const [day, message] of finished) {
    gathered.delete(day);
    send({ kind: "ready", day, ...message }).catch((e) => console.warn(e));
  }
  finished.clear();
  for (const [day, g] of gathered) if (g.lines.size) send({ kind: g.crowd ? "crowd" : "changes", day, title: `Changes for ${g.dayName}`, body: [...g.lines.values()].join(". ") }).catch((e) => console.warn(e));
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
