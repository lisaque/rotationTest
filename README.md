# Sunday set

A setlist planner for the worship team. Pick a day (Sunday by default), paste a YouTube video or playlist link, and the song and artist, lyrics, keys and streaming links are kept in one place.

## 1. Put it online

1. Create a **public** GitHub repository, for example `sunday-set`.
2. **Add file > Upload files**: drag in everything from this folder, including the `vendor`, `fonts` and `tests` folders. Commit.
3. **Settings > Pages**: Source "Deploy from a branch", branch `main`, folder `/ (root)`. Save.
4. Open `https://YOUR-NAME.github.io/sunday-set/`.

It now works in trial mode: songs are saved on your own device only. Test it with a few songs before going on.

## 2. Share it with the team, behind a login

The page is public, but the setlists are not: they sit in a Firebase database that only listed people can open.

1. At https://console.firebase.google.com create a project. The free Spark plan is enough. Analytics isn't needed.
2. **Authentication > Sign-in method**: enable Google.
3. **Authentication > Settings > Authorised domains**: add `YOUR-NAME.github.io`.
4. **Firestore Database**: create one in production mode, in a European location such as `europe-west3` (Frankfurt).
5. **Firestore > Rules**: replace everything with the contents of `firestore.rules`. Publish.
6. **Firestore > Data**: start a collection named `members`. For each person add a document whose **ID is their Google email in lower case**. It needs no fields.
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

## 3. Optional: published keys

Request a free API key at https://getsongbpm.com/api, giving your page's address. In Firestore add the document `settings/lookup` with the text field `getSongKey`. Keep it there and not in the code. The link to GetSongBPM at the bottom of the page is a condition of the free key, so leave it in.

## What "accurate" means here

| Shown | Where it comes from | When it isn't certain |
|---|---|---|
| Song and artist | YouTube's title and channel, checked against Apple's catalogue | Marked "Check the name" |
| Lyrics | LRCLIB, a community database | Called a match only if title, artist, version and length all agree. Otherwise "Close match, not certain" |
| Original key | GetSongBPM, if set up | Marked "Original?" until someone confirms it. Otherwise it stays "not set" |
| Singer's key | Your team | |
| Streaming links | Apple Music and Deezer, when the recording matches | Labelled "Search results" |

No free source knows the key of every song, and none covers live or transposed versions reliably. The app never guesses one.

## Lyrics and copyright

The database stores only which LRCLIB entry belongs to a song, plus any text your team corrects or pastes. Showing or handing out lyrics in a church normally needs a licence, usually from CCLI.

## Privacy

Google (Firebase) stores members' names and email addresses. The page also contacts YouTube, Apple, Deezer and LRCLIB when songs are looked up.

## For developers

No build step. `npm start` serves it at http://localhost:8080 and `npm test` checks the date, link, matching and key logic. `vendor/firebase.js` is the Firebase 13.5.1 SDK bundled with esbuild.
