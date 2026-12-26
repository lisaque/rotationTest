// Paste your Firebase web app settings here (README, step 2). They are not secret:
// who may read or change anything is decided by firestore.rules and the members list.
// Leave this as null to try the app on one device without logins.
export const firebaseConfig = {
  apiKey: "AIzaSyA4FEXmF9_bO1T608tTk6Ed7glLWnFqa-c",
  authDomain: "sunday-set.firebaseapp.com",
  projectId: "sunday-set",
  storageBucket: "sunday-set.firebasestorage.app",
  messagingSenderId: "757640587374",
  appId: "1:757640587374:web:7e1e91383da224028a9e7f",
};

// Store used for the song catalogue and Apple Music links.
export const country = "DE";

// Notifications (README, part 3): the address of your Cloudflare Worker and the public key.
// Leave as null to run without them. The private key never goes here.
export const notifications = {
  url: "https://sunday-set.sunday-set.workers.dev",
  publicKey: "BH4mEPZZ2DkgPK__L8nJhTJtObISD5lMOWvLZAsyGGd0pggmSnnmxCOf2NQ-NlRWWaZrOtNuKG8WZPS7QmJ6i4M",
}; // { url: "https://….workers.dev", publicKey: "…" }
