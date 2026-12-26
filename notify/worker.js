// Sends the team's notifications. Runs as a free Cloudflare Worker (README, part 3).
//
// It holds no access to the database of its own. It passes the caller's sign-in on to Firestore,
// and Firestore's rules decide: someone who isn't a member can't read the device list, so nothing is sent.
//
// Settings: FIREBASE_PROJECT, APP_URL, VAPID_PUBLIC as text, VAPID_PRIVATE as a secret.

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
// What a device gets if it hasn't chosen anything. Keep in step with the defaults in alerts.js.
const DEFAULTS = ["ready", "late", "songs", "crowd"];
// Messages from a copy of the app that is older than the switches.
const OLD = { songs: ["songs"], ready: ["ready"], crowd: ["crowd"], changes: ["late", "keys", "rekeyed", "original", "removed", "order"] };
const MOST = 45; // the free plan allows 50 outgoing requests per call

const enc = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** Encrypts a message so that only the receiving phone can read it (RFC 8291). */
export async function encrypt(text, p256dh, auth) {
  const theirs = unb64(p256dh);
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const peer = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: peer }, pair.privateKey, 256));
  const secret = await hkdf(unb64(auth), shared, join(enc.encode("WebPush: info\0"), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", await hkdf(salt, secret, enc.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const iv = await hkdf(salt, secret, enc.encode("Content-Encoding: nonce\0"), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, join(enc.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body);
}

/** Signs the request so the push services know it comes from this app (RFC 8292). */
export async function signature(endpoint, env) {
  const pub = unb64(env.VAPID_PUBLIC);
  const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: b64(pub.slice(1, 33)), y: b64(pub.slice(33, 65)), d: env.VAPID_PRIVATE }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (o) => b64(enc.encode(JSON.stringify(o)));
  const head = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.APP_URL })}`;
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head));
  return `vapid t=${head}.${b64(sig)}, k=${env.VAPID_PUBLIC}`;
}

const emailOf = (token) => {
  try { return String(JSON.parse(new TextDecoder().decode(unb64(token.split(".")[1]))).email || "").toLowerCase(); } catch { return ""; }
};
const list = (x) => (Array.isArray(x) ? x.filter((v) => typeof v === "string").slice(0, 20) : []);

/** What one device should be shown, or null: the main message if it chose that, otherwise only the lines it chose. */
export function noteFor(wants, msg) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(msg.day) ? msg.day : "";
  const chose = (kinds) => kinds.some((k) => wants.includes(k));
  if (msg.kind === "test" || chose(Array.isArray(msg.kinds) ? list(msg.kinds) : OLD[msg.kind] || []))
    return { title: short(msg.title, 90), body: short(msg.body, 240), day, ...(msg.kind === "ready" && day ? { tag: `ready-${day}` } : {}) }; // two at once show as one
  const lines = (Array.isArray(msg.parts) ? msg.parts : []).slice(0, 60).filter((p) => chose(list(p?.kinds))).map((p) => short(p.line, 120)).filter(Boolean);
  return lines.length ? { title: short(msg.restTitle, 90) || "The set has changed", body: short(lines.join(". "), 240), day } : null;
}

const short = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export default {
  async fetch(request, env) {
    const headers = { "Access-Control-Allow-Origin": new URL(env.APP_URL).origin, "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "POST", "Access-Control-Max-Age": "86400", Vary: "Origin" };
    const answer = (status, data) => new Response(JSON.stringify(data), { status, headers: { ...headers, "Content-Type": "application/json" } });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return answer(405, { error: "POST only" });

    const token = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
    if (!token) return answer(401, { error: "Not signed in" });
    let msg;
    try { msg = await request.json(); } catch { return answer(400, { error: "Unreadable message" }); }
    if (!short(msg?.title, 90)) return answer(400, { error: "No title" });

    const root = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT}/databases/(default)/documents`;
    const base = `${root}/devices`;
    const signedIn = { Authorization: `Bearer ${token}` };
    const known = await fetch(`${base}?pageSize=300`, { headers: signedIn });
    if (!known.ok) return answer(403, { error: "Members only" });

    const me = emailOf(token); // Firestore has just accepted this token, so its email is genuine
    // People who have the app open see the change there, so they get no push. A line older than 2½ minutes is gone.
    const here = new Set();
    if (msg.kind !== "test") {
      const seen = await fetch(`${root}/presence?pageSize=300`, { headers: signedIn }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
      for (const p of seen.documents || [])
        if (!p.fields?.away?.booleanValue && Date.now() - Date.parse(p.fields?.at?.timestampValue || 0) < 150000) here.add(p.name.split("/").pop());
    }
    const devices = ((await known.json()).documents || [])
      .map((d) => ({ id: d.name.split("/").pop(), email: d.fields?.email?.stringValue, wants: d.fields?.wants?.arrayValue ? (d.fields.wants.arrayValue.values || []).map((v) => v.stringValue) : DEFAULTS, endpoint: d.fields?.endpoint?.stringValue || "", p256dh: d.fields?.p256dh?.stringValue || "", auth: d.fields?.auth?.stringValue || "" }))
      .filter((d) => (msg.kind === "test" ? d.id === msg.device && d.email === me : d.email !== me && !here.has(d.email)))
      .map((d) => ({ ...d, note: noteFor(d.wants, msg) }))
      .filter((d) => d.note)
      .filter((d) => { try { const u = new URL(d.endpoint); return u.protocol === "https:" && PUSH_HOSTS.some((h) => h.test(u.hostname)); } catch { return false; } })
      .slice(0, MOST);

    const results = await Promise.all(devices.map(async (d) => {
      try {
        const res = await fetch(d.endpoint, {
          method: "POST",
          headers: { Authorization: await signature(d.endpoint, env), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "172800", Urgency: "high" },
          body: await encrypt(JSON.stringify(d.note), d.p256dh, d.auth),
        });
        // The app was removed from that phone, or notifications were switched off there.
        if (res.status === 404 || res.status === 410) await fetch(`${base}/${d.id}`, { method: "DELETE", headers: signedIn });
        return res.ok;
      } catch { return false; }
    }));
    return answer(200, { sent: results.filter(Boolean).length, of: devices.length });
  },
};
