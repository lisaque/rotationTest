import test from "node:test";
import assert from "node:assert/strict";
import worker, { signature } from "../notify/worker.js";

const url = (b) => Buffer.from(b).toString("base64url");
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const env = { FIREBASE_PROJECT: "p", APP_URL: "https://team.github.io/sunday-set/", VAPID_PUBLIC: url(await crypto.subtle.exportKey("raw", pair.publicKey)), VAPID_PRIVATE: (await crypto.subtle.exportKey("jwk", pair.privateKey)).d };
const phone = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const p256dh = url(await crypto.subtle.exportKey("raw", phone.publicKey));
const token = `x.${url(JSON.stringify({ email: "Me@x.org" }))}.y`;
const s = (stringValue) => ({ stringValue });
const device = (id, email, endpoint, all = false) => ({ name: `a/devices/${id}`, fields: { email: s(email), endpoint: s(endpoint), p256dh: s(p256dh), auth: s(url(new Uint8Array(16))), all: { booleanValue: all } } });
const DEVICES = [
  device("mine", "me@x.org", "https://fcm.googleapis.com/mine", true),
  device("ada", "ada@x.org", "https://web.push.apple.com/ada"),
  device("bo", "bo@x.org", "https://fcm.googleapis.com/bo", true),
  device("gone", "cy@x.org", "https://fcm.googleapis.com/gone", true),
  device("bad", "eve@x.org", "https://push.apple.com.evil.example/x", true),
];
const online = (email, at = new Date().toISOString(), away = false) => ({ name: `a/presence/${email}`, fields: { at: { timestampValue: at }, away: { booleanValue: away } } });
async function call(body, { auth = `Bearer ${token}`, member = true, method = "POST", here = [] } = {}) {
  const log = [];
  globalThis.fetch = async (u, o = {}) => {
    log.push(`${o.method || "GET"} ${u}`);
    if (String(u).includes("/presence")) return new Response(JSON.stringify({ documents: here }), { status: member ? 200 : 403 });
    if (String(u).includes("firestore")) return o.method === "DELETE" ? new Response("{}") : new Response(JSON.stringify({ documents: DEVICES }), { status: member ? 200 : 403 });
    return new Response("", { status: String(u).endsWith("/gone") ? 410 : 201 });
  };
  const res = await worker.fetch(new Request("https://w.example/", { method, headers: auth ? { Authorization: auth } : {}, body: method === "POST" ? JSON.stringify(body) : undefined }), env);
  return { res, pushed: log.filter((l) => l.startsWith("POST")).map((l) => l.split("/").pop()), log };
}
test("new songs reach everyone but the sender, and never an unknown server", async () => {
  const { res, pushed, log } = await call({ kind: "songs", title: "New song", day: "2027-01-03" });
  assert.deepEqual(pushed.sort(), ["ada", "bo", "gone"]);
  assert.deepEqual(await res.json(), { sent: 2, of: 3 });
  assert.ok(log.some((l) => l.startsWith("DELETE") && l.endsWith("/devices/gone")));
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://team.github.io");
});
test("a change made while 3+ people are online reaches everyone but the sender", async () => assert.deepEqual((await call({ kind: "crowd", title: "x", day: "2027-01-03" })).pushed.sort(), ["ada", "bo", "gone"]));
test("people with the app open get no push: they see it in the app", async () => {
  const here = [online("ada@x.org"), online("bo@x.org", new Date(Date.now() - 600000).toISOString()), online("cy@x.org", new Date().toISOString(), true)];
  assert.deepEqual((await call({ kind: "ready", title: "x", day: "2027-01-03" }, { here })).pushed.sort(), ["bo", "gone"]);
});
test("a finished set reaches everyone but the sender", async () => assert.deepEqual((await call({ kind: "ready", title: "x", day: "2027-01-03" })).pushed.sort(), ["ada", "bo", "gone"]));
test("other changes reach only people who asked for them", async () => assert.deepEqual((await call({ kind: "changes", title: "x" })).pushed.sort(), ["bo", "gone"]));
test("a test goes only to the sender's own device", async () => {
  assert.deepEqual((await call({ kind: "test", title: "x", device: "mine" })).pushed, ["mine"]);
  assert.deepEqual((await call({ kind: "test", title: "x", device: "ada" })).pushed, []);
});
test("strangers send nothing", async () => {
  for (const [opts, status] of [[{ auth: "" }, 401], [{ member: false }, 403], [{ method: "GET" }, 405]]) {
    const { res, pushed } = await call({ kind: "songs", title: "x" }, opts);
    assert.equal(res.status, status); assert.deepEqual(pushed, []);
  }
});
test("the signature is valid and names the push service", async () => {
  const jwt = (await signature("https://web.push.apple.com/abc", env)).match(/t=([^,]+)/)[1];
  const [h, p, sig] = jwt.split(".");
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, Buffer.from(sig, "base64url"), Buffer.from(`${h}.${p}`)));
  const claims = JSON.parse(Buffer.from(p, "base64url"));
  assert.equal(claims.aud, "https://web.push.apple.com"); assert.equal(claims.sub, env.APP_URL);
  assert.ok(claims.exp - Date.now() / 1000 < 86400);
});
