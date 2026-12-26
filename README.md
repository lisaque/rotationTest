# Sunday set

A setlist planner for the worship team. Pick a day (Sunday by default), paste a YouTube video or playlist link, and the song and artist, lyrics, keys and streaming links are kept in one place.

## 1. Put it online

1. Create a **public** GitHub repository, for example `sunday-set`.
2. **Add file > Upload files**: drag in everything from this folder, including the `vendor`, `fonts`, `icons`, `notify` and `tests` folders. Commit.
3. **Settings > Pages**: Source "Deploy from a branch", branch `main`, folder `/ (root)`. Save.
4. Open `https://YOUR-NAME.github.io/sunday-set/`.

It now works in trial mode: songs are saved on your own device only. Test it with a few songs before going on.

## 2. Share it with the team, behind a login

The page is public, but the setlists are not: they sit in a Firebase database that only listed people can open.

1. At https://console.firebase.google.com create a project. The free Spark plan is enough. Analytics isn't needed.
2. **Authentication > Sign-in method**: enable **Google** and **Email/Password**. Some installed iPhone apps can't open the Google window, so people need the second way in.
3. **Authentication > Settings > Authorised domains**: add `YOUR-NAME.github.io`.
4. **Firestore Database**: create one in production mode, in a European location such as `europe-west3` (Frankfurt).
5. **Firestore > Rules**: replace everything with the contents of `firestore.rules`. Publish.
6. **Firestore > Data**: start a collection named `members`. For each person add a document whose **ID is their email in lower case**. It needs no fields.
7. **Project settings > Your apps > Web**: register an app and copy its settings into `config.js` in place of `null`:

   ```js
   export const firebaseConfig = {
     apiKey: "…",
     authDomain: "….firebaseapp.com",
     projectId: "…",
     appId: "…",
   };
   ```

These settings are not secrets. The rules and the member list decide who gets in, so never loosen the rules. To remove someone, delete their document in `members`.

**Check it before you rely on it:** sign in with an account that is on the list, then with one that isn't. The second must see "Not on the list yet" and no songs.

Songs saved in trial mode stay on that device and don't move to the shared list.

## 3. Turn on notifications

Phones only accept notifications from a server. A free Cloudflare Worker does that job. It keeps no data.

1. On your computer, in this folder, run `node notify/keys.mjs`. It prints a public and a private key. Keep the private one out of GitHub.
2. Create a free account at https://dash.cloudflare.com. Go to **Workers & Pages**, create a Worker (for example `sunday-set`), and deploy the sample.
3. Choose **Edit code**, replace everything with the contents of `notify/worker.js`, and deploy.
4. In the Worker's **Settings > Variables and Secrets**, add:

   | Name | Type | Value |
   |---|---|---|
   | `FIREBASE_PROJECT` | Text | your Firebase project ID |
   | `APP_URL` | Text | `https://YOUR-NAME.github.io/sunday-set/` |
   | `VAPID_PUBLIC` | Text | the public key |
   | `VAPID_PRIVATE` | Secret | the private key |

5. In `config.js` replace `null`:

   ```js
   export const notifications = { url: "https://sunday-set.YOUR-NAME.workers.dev", publicKey: "the public key" };
   ```

6. Publish `firestore.rules` in the Firebase console again if you did part 2 with an older copy.
7. Open the app on a phone, turn notifications on, and press **Send me a test**.

Don't change the keys later: every phone would have to turn notifications off and on again. One message reaches at most 45 devices, which is a limit of the free plan.

## 4. Install it on phones

Send the team the link.

- **iPhone (iOS 16.4 or later):** open it in Safari, tap **Share > Add to Home Screen**. Open the app from the new icon, sign in there, then turn on notifications.
- **Android:** open it in Chrome, tap **Install Sunday set** or the menu's **Install app**, sign in, then turn on notifications.

Installed apps load the page from GitHub, so changes arrive by themselves. There is nothing to reinstall and no store account is needed.

## 5. Optional: published keys

Request a free API key at https://getsongbpm.com/api, giving your page's address. In Firestore add the document `settings/lookup` with the text field `getSongKey`. Keep it there and not in the code. The link to GetSongBPM at the bottom of the page is a condition of the free key, so leave it in.

## What "accurate" means here

| Shown | Where it comes from | When it isn't certain |
|---|---|---|
| Song and artist | YouTube's title and channel, checked against Apple's catalogue | Marked "Check the name" |
| Lyrics | LRCLIB, a community database | Called a match only if title, artist, version and length all agree. Otherwise "Close match, not certain" |
| Original key | A 30-second clip from Apple Music or Deezer, analysed on the phone, and GetSongBPM if set up. Named by its 1 | Marked "Original?" until someone confirms it. "Not set" if sources disagree or the clip isn't clear |
| Singer's key | Your team | |
| Streaming links | Apple Music and Deezer, when the recording matches | Labelled "Search results" |

**Hear it in …** plays the same 30-second clip moved into the singer's key with a phase vocoder (`pitch.js`, run in `pitchworker.js`). The speed stays the same; big moves can sound a little hollow. The clip is held in memory only while the page is open.

The key found is that of the released recording. A live video can be in another key, and a song that changes key only gets one. Clips are held in memory while they are analysed and never saved.

## Lyrics and copyright

The database stores only which LRCLIB entry belongs to a song, plus any text your team corrects or pastes. Showing or handing out lyrics in a church normally needs a licence, usually from CCLI.

## Privacy

Google (Firebase) stores members' names and email addresses, and an address for each device that receives notifications. Messages are encrypted for the receiving phone and pass through Cloudflare and Apple's, Google's or Mozilla's push service. The page also contacts YouTube, Apple, Deezer and LRCLIB when songs are looked up.

## For developers

No build step. `npm start` serves it at http://localhost:8080 and `npm test` checks the date, link, matching, key and notification logic. `vendor/firebase.js` is the Firebase 13.5.1 SDK bundled with esbuild.
