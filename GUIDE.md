# Sunday set: guide

A shared setlist planner for the Solid Rock worship team. It keeps each service's songs, keys, singers, lyrics and links in one place.

- **App:** https://lisaque.github.io/rotationTest/
- **First-time setup:** see `README.md`

## Plan a service

1. **Pick the day.** The app opens on the coming Sunday. Tap any other date for a midweek or special service.
2. **Add songs.** Paste a YouTube link and press **Add song**.
   - **Video link:** the song is added with its title and artist.
   - **Playlist link:** tick the songs you want, then add them. The playlist must be public or unlisted.
3. **Check the name** if a song is marked **Check the name**. Open it, then press **Name is right** or **Change song or artist**.
4. **Set the original key.** Play the video, press **Play chord** to compare, and choose the key. If it shows **Original?**, the key was found online and still needs confirming.
5. **Set the singer and their key.** The app shows how far it is from the original, and suggests the same key the next time that singer has the song.
6. **Put the songs in order** with **Move up** and **Move down**.
7. **Share it.** Press **Copy the set** or **Send to WhatsApp**.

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

- **Add:** create a document whose ID is the person's Google email in lower case. It needs no fields.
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
| `lookup.js` | Requests to YouTube, Apple Music, Deezer, LRCLIB and GetSongBPM |
| `youtube.js` | Reads playlists |
| `store.js` | Saves and loads the shared data |
| `firestore.rules` | Who may read and change it |
| `config.js` | Firebase settings |
| `styles.css` | Colours and layout |

**Rules for any change**

- Never guess a key, title or lyric. Anything unconfirmed must say so.
- Never open up `firestore.rules` to people who aren't members.
- Changing `firestore.rules` on GitHub does nothing by itself. Publish it in the Firebase console too.
- Keep the GetSongBPM link at the bottom of the page if its key is used.

## If something goes wrong

| Problem | Try this |
|---|---|
| "Trial mode" at the bottom of the page | Firebase isn't connected, so songs are saved on that device only. See `README.md`, part 2 |
| "Not on the list yet" | Ask an admin to add the email shown |
| Sign-in window doesn't open | Allow pop-ups for the page |
| "YouTube didn't return a title" | The video may be private or deleted. Type the song in |
| "Playlist not opened" | Set the playlist to public or unlisted |
| "The lyrics service didn't answer" | Press **Try again** |
| A song was removed by mistake | Press **Undo** straight away, or paste its link again. Its original key and lyrics are kept |
