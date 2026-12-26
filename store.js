// Shared data. With Firebase settings: live for the whole team, behind a login.
// Without them: the same functions on this device only.
//   songs/{videoId}   the song: title, artist, original key, lyrics source, links, last keys per singer
//   entries/{id}      one song on one Sunday: date, order, singer, singerKey
//   members/{email}   who may use the app (edited in the Firebase console only)
//   devices/{id}      where a phone or browser receives notifications
//   presence/{email}  who has the app open right now: { at, away }
//   settings/lookup   { getSongKey } optional GetSongBPM key, kept out of the public code
import { firebaseConfig } from "./config.js";

export const shared = !!firebaseConfig;
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
export const store = shared ? await cloud() : device();

async function cloud() {
  const fb = await import("./vendor/firebase.js");
  const app = fb.initializeApp(firebaseConfig);
  const auth = fb.getAuth(app);
  const db = fb.getFirestore(app);
  const ref = (...path) => fb.doc(db, ...path);
  const stamp = () => ({ by: auth.currentUser?.displayName || auth.currentUser?.email || "", at: fb.serverTimestamp() });
  return {
    /** cb(null) signed out · cb({name,email,member:false}) not on the list · member:true in */
    onUser(cb) {
      fb.onAuthStateChanged(auth, async (u) => {
        if (!u) return cb(null);
        const me = { name: u.displayName || u.email, email: (u.email || "").toLowerCase() };
        if (!u.emailVerified) return cb({ ...me, unconfirmed: true });
        try {
          me.member = (await fb.getDoc(ref("members", me.email))).exists();
        } catch (e) {
          if (e.code === "permission-denied") me.member = false;
          else me.error = "The member list could not be loaded. Check the connection and reload.";
        }
        cb(me);
      });
    },
    signIn: () => fb.signInWithPopup(auth, new fb.GoogleAuthProvider()),
    emailSignIn: (email, password) => fb.signInWithEmailAndPassword(auth, email, password),
    async emailCreate(email, password) {
      const { user } = await fb.createUserWithEmailAndPassword(auth, email, password);
      await fb.sendEmailVerification(user);
    },
    resetPassword: (email) => fb.sendPasswordResetEmail(auth, email),
    resendConfirmation: () => fb.sendEmailVerification(auth.currentUser),
    /** After the person tapped the link in the email. */
    async confirmed() {
      await auth.currentUser.reload();
      if (auth.currentUser.emailVerified) await auth.currentUser.getIdToken(true);
      return auth.currentUser.emailVerified;
    },
    token: () => auth.currentUser.getIdToken(),
    putDevice: (id, data) => fb.setDoc(ref("devices", id), { ...data, email: auth.currentUser.email.toLowerCase(), at: fb.serverTimestamp() }),
    removeDevice: (id) => fb.deleteDoc(ref("devices", id)),
    signOut: () => fb.signOut(auth),
    watchEntries: (from, to, cb, fail) =>
      fb.onSnapshot(fb.query(fb.collection(db, "entries"), fb.where("date", ">=", from), fb.where("date", "<=", to)),
        (s) => cb(s.docs.map((d) => ({ ...d.data(), id: d.id }))), fail),
    watchSongs: (cb, fail) =>
      fb.onSnapshot(fb.collection(db, "songs"), (s) => cb(new Map(s.docs.map((d) => [d.id, { ...d.data(), videoId: d.id }]))), fail),
    /** "I have the app open" (or, with away, "not any more"). */
    putPresence: (away) => fb.setDoc(ref("presence", auth.currentUser.email.toLowerCase()), { name: auth.currentUser.displayName || "", at: fb.serverTimestamp(), away: !!away }),
    watchPresence: (cb, fail) =>
      fb.onSnapshot(fb.collection(db, "presence"), (s) => cb(s.docs.map((d) => { const x = d.data({ serverTimestamps: "estimate" }); return { email: d.id, away: !!x.away, at: x.at?.toMillis?.() || 0 }; })), fail),
    newId: () => fb.doc(fb.collection(db, "entries")).id,
    putEntry: (id, data) => fb.setDoc(ref("entries", id), { ...clean(data), ...stamp() }, { merge: true }),
    removeEntry: (id) => fb.deleteDoc(ref("entries", id)),
    putSong: (videoId, data) => fb.setDoc(ref("songs", videoId), { ...clean(data), ...stamp() }, { merge: true }),
    async reorder(pairs) {
      const batch = fb.writeBatch(db);
      for (const [id, order] of pairs) batch.update(ref("entries", id), { order, ...stamp() });
      await batch.commit();
    },
    lookupKey: async () => (await fb.getDoc(ref("settings", "lookup"))).data()?.getSongKey || "",
  };
}

function device() {
  const NAME = "sunday-set";
  let data = { songs: {}, entries: {} };
  try { data = { ...data, ...JSON.parse(localStorage.getItem(NAME) || "{}") }; } catch { /* start empty */ }
  const watchers = new Set();
  const merge = (a = {}, b) => {
    const out = { ...a };
    for (const [k, v] of Object.entries(clean(b)))
      out[k] = v && typeof v === "object" && !Array.isArray(v) ? merge(a[k] && typeof a[k] === "object" ? a[k] : {}, v) : v;
    return out;
  };
  const save = async () => {
    watchers.forEach((w) => w());
    localStorage.setItem(NAME, JSON.stringify(data));
  };
  const watch = (run) => { watchers.add(run); run(); return () => watchers.delete(run); };
  return {
    onUser: (cb) => cb({ name: "", email: "", member: true }),
    signIn: async () => {}, signOut: async () => {},
    watchEntries: (from, to, cb) =>
      watch(() => cb(Object.entries(data.entries).map(([id, e]) => ({ ...e, id })).filter((e) => e.date >= from && e.date <= to))),
    watchSongs: (cb) => watch(() => cb(new Map(Object.entries(data.songs).map(([id, s]) => [id, { ...s, videoId: id }])))),
    putPresence: async () => {},
    watchPresence: (cb) => { cb([]); return () => {}; },
    newId: () => crypto.randomUUID(),
    putEntry: (id, d) => { data.entries[id] = merge(data.entries[id], d); return save(); },
    removeEntry: (id) => { delete data.entries[id]; return save(); },
    putSong: (id, d) => { data.songs[id] = merge(data.songs[id], d); return save(); },
    reorder: (pairs) => { for (const [id, order] of pairs) if (data.entries[id]) data.entries[id].order = order; return save(); },
    lookupKey: async () => "",
  };
}
