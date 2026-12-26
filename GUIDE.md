# Sunday set: guide

A shared setlist planner for the Solid Rock worship team. It keeps each service's songs, keys, singers, lyrics and links in one place.

- **App:** https://lisaque.github.io/rotationTest/
- **First-time setup:** see `README.md`

## Put it on your phone

- **iPhone:** open the link in Safari, tap **Share**, then **Add to Home Screen**. Open the app from its new icon and sign in there.
- **Android:** open the link in Chrome and tap **Install Sunday set**, or **Install app** in the menu.

The first time you open the app it asks whether you want to hear when Sunday's list is ready: press **Turn on notifications**. You can also turn them on later at the bottom of the app, and press **Send me a test** to check.

**What you'll hear about**

Right after you allow notifications, the app lists every kind with a tick box. Change them any time at the bottom of the app. The choice is per device, so your phone and laptop can differ.

| On at first | Off until you tick it |
|---|---|
| Every song has its singer's key | A missing singer's key is added |
| A finished set changes: a song removed, a singer's key changed, or the set cleared | A singer's key changes, also before the set is finished |
| Songs are added | An original key is added or corrected by a person |
| Any change while 3 or more people are in the app | Missing lyrics are added |
| | A song is removed, also before the set is finished |
| | The song order changes |

You don't get messages about your own changes, or about services that are over. Small changes are gathered for about 30 seconds and sent as one message. When someone sets the last missing singer's key, people who left that box ticked get the full list. That needs at least 3 songs, or songs added from a playlist. Keys the app finds by itself don't count: only singer's keys set by a person. If a song is added later, it's sent again once that song has a key. If someone removes every song from a day, they hear that **the set was cleared**. Tapping a message opens that day.

While the app is open, changes by others show up inside it straight away: keys set or changed, original keys found, and songs added, removed or moved. People with the app open don't get a push as well, because they've already seen it. When 3 or more people have the app open at once, as in a rehearsal, every change is pushed to everyone who left that box ticked. The top of the app shows how many are online.

## Plan a service

1. **Pick the day.** The app opens on the coming Sunday. Tap any other date for a midweek or special service.
2. **Add songs.** Paste a YouTube link and press **Add song**.
   - **Video link:** the song is added with its title and artist.
   - **Playlist link:** tick the songs you want, then add them. The playlist must be public or unlisted.
3. **Check the name** if a song is marked **Check the name**. Open it, then press **Name is right** or **Change song or artist**.
4. **Check the original key.** The app finds it by listening to a short clip of the recording. **Original?** means nobody has confirmed it yet: play the video, press **Play chord** to compare, then press **Confirm** or choose another key. If it says "not set", the sources disagreed or the clip wasn't clear.
5. **Set your key.** Whoever chooses the singer's key is saved as the singer, so there's no name to type. Use **− 1** and **+ 1** to try the next key down or up; each press plays the chord. The app shows how far it is from the original, and offers **Use my last key** when you've sung the song before. Press **Hear it in …** to play 30 seconds of the recording moved into that key, at normal speed. Change the key while it plays and it carries on from the same moment in the new key; **− 1** and **+ 1** switch straight away, a bigger jump takes a moment. It works in the installed app on iPhone and Android too.

Keys are remembered. A confirmed original key stays with the song, and carries over when the same song is added from another video. A live or acoustic version doesn't count as the same, because it may be in another key.
6. **Put the songs in order.** Drag a song with the mouse, or press and hold it with a finger and then drag. The **▲** and **▼** on each row work too.
7. **Share it.** Press **Copy the set** or **Send to WhatsApp**.

**Keys are named by their 1.** A song with only minor chords still takes the key of its 1: if it rests on Am, the key is C, and the app adds that it rests on Am, the 6.

**Remove a song** with the **✕** at the end of its row, or **Remove from this day** inside it. Press **Undo** straight away if it was a mistake.

## Most sung

Open the **Most sung** tab to see how often each song was sung in the last 3, 6 or 12 months, or all time, and when it was last sung. Songs already planned again are marked. Gold means a song was sung at more than one in four Sundays in that period, so it may be coming round too often. Tap a date to open that day.

## Lyrics

Open a song to **Copy lyrics** or **Download .txt**.

| The app says | What to do |
|---|---|
| Title, artist, version and length all match | Read through once, then use them |
| Close match, not certain | Compare with the video. Press **These are right**, or pick another version |
| No lyrics found | Press **Paste lyrics** and add them for everyone |

Press **Correct them** to fix a mistake. The whole team then sees the corrected text.

Showing or handing out lyrics in church normally needs a licence, usually from CCLI.

## Streaming links

- **This song** opens the exact recording.
- **Search results** opens a search, because the exact page wasn't found. Paste the right link into the song to replace it.

## Before each service

- [ ] Every song has a singer and a key
- [ ] No song is marked **Check the name** or **Original?**
- [ ] Lyrics have been read against the video
- [ ] The order is final
- [ ] The set has been sent to the team

## Who does what

| Role | Can do | Person |
|---|---|---|
| Team member | Add, change and remove songs, keys and lyrics on any day | Everyone on the member list |
| Admin | Add and remove members in Firebase | [name] and [backup] |
| Maintainer | Change the app on GitHub | [name] and [backup] |

This file is public on GitHub, so use roles or first names only. Never add passwords, phone numbers or email addresses.

## Manage members

In the Firebase console, open **Firestore > Data > members**.

- **Add:** create a document whose ID is the person's email in lower case. It needs no fields.
- **Remove:** delete that document.

## Change the app

1. Describe the change to an AI tool such as Claude and give it this repository.
2. Run `npm test`, then `npm start`, and try the change with a real song.
3. Commit to `main`. GitHub Pages updates the app by itself.
4. If something breaks, revert the commit on GitHub.

| File | What it holds |
|---|---|
| `app.js` | The screens and buttons |
| `music.js` | Dates, links, song matching and keys |
| `keyfinder.js`, `keyworker.js` | Work out a key from the sound |
| `pitch.js`, `pitchworker.js` | Move a clip into the singer's key |
| `lookup.js` | Requests to YouTube, Apple Music, Deezer, LRCLIB and GetSongBPM |
| `youtube.js` | Reads playlists |
| `store.js` | Saves and loads the shared data, and signs people in |
| `notify.js` | Installing and notifications in the app |
| `sw.js` | Shows notifications while the app is closed |
| `notify/worker.js` | Sends the notifications. Runs on Cloudflare |
| `firestore.rules` | Who may read and change it |
| `config.js` | Firebase settings |
| `styles.css` | Colours and layout |

**Rules for any change**

- Never guess a key, title or lyric. Anything unconfirmed must say so.
- Never open up `firestore.rules` to people who aren't members.
- Changing `firestore.rules` or `notify/worker.js` on GitHub does nothing by itself. Update them in Firebase and Cloudflare too.
- Never put the private notification key on GitHub.
- Keep the GetSongBPM link at the bottom of the page if its key is used.

## If something goes wrong

| Problem | Try this |
|---|---|
| "Trial mode" at the bottom of the page | Firebase isn't connected, so songs are saved on that device only. See `README.md`, part 2 |
| "Not on the list yet" | Ask an admin to add the email shown |
| Sign-in window doesn't open | Allow pop-ups, or use an email and password |
| No notifications on an iPhone | Open the app from its home screen icon, not in Safari, and turn them on there |
| Notifications are blocked | Allow them for Sunday set in the phone's settings, then reopen the app |
| The test didn't go through | An admin should check the Worker's four settings. See `README.md`, part 3 |
| "YouTube didn't return a title" | The video may be private or deleted. Type the song in |
| "Playlist not opened" | Set the playlist to public or unlisted |
| "The lyrics service didn't answer" | Press **Try again** |
| The app looks out of date | Close it completely and open it again. When a new version is out, the app also offers **Update** when you come back to it |
| Can't install on a Mac or PC | Safari: **File > Add to Dock** (macOS Sonoma or newer). Chrome: the install icon at the end of the address bar. Edge: **… > Apps > Install this site as an app**. Firefox can't install web apps |
| Too big or too small on a phone | Use **Size on this phone** at the bottom of the app. It starts at 85% and each phone keeps its own choice |
| A song was removed by mistake | Press **Undo** straight away, or paste its link again. Its original key and lyrics are kept |
