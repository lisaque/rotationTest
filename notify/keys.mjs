// Makes the key pair for notifications. Run once: node notify/keys.mjs
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
const pub = Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url");
const { d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
console.log(`Public key  (config.js and VAPID_PUBLIC):\n${pub}\n\nPrivate key (VAPID_PRIVATE in Cloudflare only, never on GitHub):\n${d}`);
