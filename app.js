import * as m from "./music.js";
import * as look from "./lookup.js";
import { shared, store } from "./store.js";
import { playlistVideos } from "./youtube.js";
import * as notify from "./notify.js";
import { ALERTS } from "./alerts.js";

const $ = (id) => document.getElementById(id);
/** Small element builder. Text always goes in as text, never as HTML. */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false && x !== ""));
  return el;
}

const S = {
  me: null, day: "", entries: [], songs: new Map(), loaded: false, open: null, pick: null, getSongKey: "",
  busy: {},    // videoId → { lyrics, links, key } while a lookup runs
  failed: {},  // videoId → { lyrics, links, key } messages
  lyrics: {},  // LRCLIB id → text already fetched on this device
  versions: {}, // videoId → other lyrics to choose from
  editing: null,
  view: "set", // "set" for the chosen day, "most" for the songs sung most
  clip: {},     // entry id → "loading", "playing" or a message about the clip in the singer's key
  most: { months: 3, entries: [], loaded: false },
};
const weekday = (d) => d.toLocaleDateString("en-GB", { weekday: "long" });
const long = (d) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const clock = (s) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "");
const thumb = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
const ofDay = (day = S.day) => S.entries.filter((e) => e.date === day).sort((a, b) => a.order - b.order);
const songOf = (e) => S.songs.get(e.videoId) || { videoId: e.videoId, title: "Loading…", artist: "" };
const flag = (box, id, part, value) => { (box[id] ||= {})[part] = value; };

/* ---------- messages ---------- */
let toastTimer;
function toast(text, action) {
  $("toast").replaceChildren(text, action ? h("button", { type: "button", onclick: () => { $("toast").hidden = true; action.run(); } }, action.label) : "");
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), action ? 9000 : 3500);
}
/** Runs a save; says so plainly if it didn't work. */
async function save(work) {
  try {
    await work();
    return true;
  } catch (e) {
    console.error(e);
    toast("That wasn’t saved. Check the connection and try again.");
    return false;
  }
}
async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast("The browser blocked copying. Use the download instead.");
  }
}
function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ---------- calendar ---------- */
let stopEntries = () => {};
let watching = "";
function choose(day) {
  S.day = day;
  S.open = null; S.pick = null; S.editing = null;
  S.view = "set"; stopMost(); showView();
  history.replaceState(null, "", `#${S.day}`);
  const d = m.fromIso(S.day);
  const weeks = m.monthWeeks(d.getFullYear(), d.getMonth());
  const from = m.iso(weeks[0][0]);
  const to = m.iso(weeks.at(-1)[6]);
  if (watching !== from + to) {
    watching = from + to;
    stopEntries();
    S.entries = []; S.loaded = false;
    stopEntries = store.watchEntries(from, to, (list) => { S.entries = list.map((e) => ({ ...e, singerKey: m.parseKey(e.singerKey) })); S.loaded = true; liveEntries(from + to, S.entries); draw(); findMissingKeys(); watchFinished(from, to); }, lost) || (() => {});
  }
  draw();
  drawPick();
}
const lost = (e) => { console.error(e); toast("The shared list could not be loaded. Reload the page."); };
function changeMonth(step) {
  const d = m.fromIso(S.day);
  const target = new Date(d.getFullYear(), d.getMonth() + step, 1);
  const next = m.sundayOf(new Date());
  const same = next.getFullYear() === target.getFullYear() && next.getMonth() === target.getMonth();
  choose(m.iso(same ? next : m.sundayOf(target)));
}
function drawCalendar() {
  const d = m.fromIso(S.day);
  const today = m.iso(new Date());
  const weeks = m.monthWeeks(d.getFullYear(), d.getMonth());
  const upcoming = m.iso(m.sundayOf(new Date()));
  $("calendar").replaceChildren(
    h("div", { class: "month" },
      h("button", { id: "prev", type: "button", "aria-label": "Previous month", onclick: () => changeMonth(-1) }, "‹"),
      h("h2", { "aria-live": "polite" }, d.toLocaleDateString("en-GB", { month: "long", year: "numeric" })),
      h("button", { id: "next", type: "button", "aria-label": "Next month", onclick: () => changeMonth(1) }, "›")),
    h("div", { class: "days", "aria-hidden": "true" }, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((x) => h("span", {}, x)), h("b", {}, "Sunday")),
    ...weeks.map((week) => h("div", { class: `week${week.some((x) => m.iso(x) === S.day) ? " chosen" : ""}` }, week.map((x, i) => {
      const day = m.iso(x);
      const n = ofDay(day).length;
      const count = n ? `${n} song${n === 1 ? "" : "s"}` : "";
      const sunday = i === 6;
      const cls = [sunday ? "sun" : "day", x.getMonth() !== d.getMonth() && "out", day === today && "today", n && "has"].filter(Boolean).join(" ");
      return h("button", { id: `d${day}`, type: "button", class: cls, "aria-pressed": String(day === S.day), "aria-label": `${weekday(x)} ${long(x)}${day === today ? ", today" : ""}, ${count || "no songs yet"}`, onclick: () => choose(day) },
        sunday ? [h("strong", {}, String(x.getDate())), h("small", {}, count)] : h("span", {}, String(x.getDate())));
    }))),
    S.day === upcoming ? "" : h("button", { id: "upcoming", type: "button", class: "plain", onclick: () => choose(upcoming) }, "Go to the coming Sunday"));
}
function drawHead() {
  const d = m.fromIso(S.day);
  const weeks = Math.round((d - m.sundayOf(new Date())) / 6048e5);
  const days = Math.round((d - m.fromIso(m.iso(new Date()))) / 864e5);
  $("set-title").textContent = d.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  const near = days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : days > 0 ? `in ${days} days` : `${-days} days ago`;
  $("set-sub").textContent = d.getDay() ? `${weekday(d)}, ${near}` : weeks === 0 ? (days === 0 ? "Sunday, today" : "The coming Sunday") : weeks === 1 ? "Sunday, a week later" : weeks > 1 ? `Sunday, ${weeks} weeks after the next one` : weeks === -1 ? "Last Sunday" : `Sunday, ${-weeks} weeks ago`;
}

/* ---------- adding a song ---------- */
const say = (text, bad) => { $("add-note").textContent = text; $("add-note").classList.toggle("bad", !!bad); };
$("add").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const link = $("link").value;
  const id = m.youtubeId(link);
  const list = m.playlistId(link);
  // A video opened from a playlist carries both; the playlist wins, and the list lets
  // people tick just that one song if that is all they wanted.
  if (list) return openBatch(list);
  if (id) return addOne(id);
  if (m.videoIds(link).length > 1) return openBatch("", fromText(link));
  say("That isn’t a YouTube link. Copy it from the Share button of a video or playlist and paste it here.", true);
});
// Several links, or a copied playlist page, go straight to the list.
$("link").addEventListener("paste", (ev) => {
  const list = fromClipboard(ev.clipboardData);
  if (list.length > 1) { ev.preventDefault(); openBatch("", list); }
});
async function addOne(id) {
  const there = ofDay().find((e) => e.videoId === id);
  if (there) { S.open = there.id; say("That song is already in this set."); return draw(); }
  const day = S.day;
  S.pick = null; drawPick();
  $("link").value = "";
  if (S.songs.has(id)) { say(""); if (await addEntry(id, day)) tellNew(day, [id]); return; }
  say("Reading the video…");
  const info = await look.video(id);
  if (!info) {
    say("YouTube didn’t return a title. Check that the video is public, or type the song in.", true);
    S.pick = { id, day, manual: true, video: { title: "", channel: "" }, phrase: "", found: [] };
    return drawPick();
  }
  say("Finding the song and artist…");
  const known = await saveNew(id, info);
  if (!known) return;
  say("");
  if (await addEntry(id, day)) tellNew(day, [id]);
  for (const part of ["lyrics", "links", "key"]) find(id, part);
}
/** Names the song and saves it. Returns false if saving failed. */
async function saveNew(id, info) {
  const r = await look.identify(info);
  return keepSong(id, r, { video: info, named: r.sure ? "auto" : "check" });
}
async function keepSong(id, r, more) {
  const none = { spotify: null, apple: null, deezer: null, tidal: null };
  const song = { title: r.title, artist: r.artist, album: r.album, seconds: r.seconds, art: r.art, lyrics: null, links: { ...none, ...(r.apple ? { apple: r.apple } : {}) }, ...more };
  // Sung before from another video: start from the key the team confirmed, and who sang it in what.
  const twin = r.title && S.songs.get(id)?.keyState !== "checked" && m.knownKey(S.songs.values(), r, id);
  if (twin) Object.assign(song, { originalKey: twin.originalKey, keyState: "checked", keyBy: twin.keyBy || null, keyUrl: null, keyFrom: twin.videoId, keyTried: true, lastKeys: { ...(twin.lastKeys || {}), ...(song.lastKeys || {}) } });
  if (!(await save(() => store.putSong(id, song)))) return false;
  S.songs.set(id, { ...S.songs.get(id), ...song, videoId: id });
  return true;
}

/* ---------- adding a playlist ---------- */
const fromText = (text) => m.videoIds(text).map((id) => ({ id, name: "", channel: "" }));
/** Reads a copied YouTube playlist page: its links carry each video, title and channel. */
function fromClipboard(clip) {
  const html = clip?.getData("text/html") || "";
  const found = new Map();
  let last = null;
  if (html) {
    const anchors = [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("a[href]")].map((a) => {
      const href = new URL(a.getAttribute("href"), "https://www.youtube.com").href;
      return { href, id: m.youtubeId(href), list: m.playlistId(href), text: a.textContent.replace(/\s+/g, " ").trim() };
    });
    // On a playlist page, only its own rows count, not the suggestions around them.
    const tally = {};
    for (const a of anchors) if (a.id && a.list) tally[a.list] = (tally[a.list] || 0) + 1;
    const main = Object.keys(tally).sort((x, y) => tally[y] - tally[x])[0];
    for (const a of anchors) {
      if (a.id) {
        if (main && a.list !== main) { last = null; continue; }
        last = found.get(a.id) || { id: a.id, name: "", channel: "" };
        found.set(a.id, last);
        const label = /^[\d:.\s]*$|^https?:|^(play all|shuffle|now playing|alle wiedergeben|zufallsmix|läuft gerade)$/i.test(a.text) ? "" : a.text;
        if (label.length > last.name.length) last.name = label;
      } else if (last && !last.channel && a.text && /youtube\.com\/(@|channel\/|c\/|user\/)/.test(a.href)) last.channel = a.text;
    }
  }
  return found.size ? [...found.values()] : fromText(clip?.getData("text/plain"));
}
async function openBatch(list, rows) {
  const p = (S.pick = { batch: true, day: S.day, rows: null });
  say(""); drawPick();
  try {
    if (!rows) rows = (await playlistVideos(list)).map((id) => ({ id, name: "", channel: "" }));
    if (!rows.length) p.error = "YouTube didn’t open this playlist. Set it to public or unlisted, or copy the whole playlist page and paste it above.";
    else {
      const there = new Set(ofDay(p.day).map((e) => e.videoId));
      p.rows = rows.map((r) => ({ ...r, there: there.has(r.id), known: S.songs.has(r.id), on: !there.has(r.id) }));
    }
  } catch { p.error = "YouTube didn’t answer. Check the connection and try the link again."; }
  if (S.pick !== p) return;
  drawPick();
  const todo = (p.rows || []).filter((r) => !r.known && !r.name);
  // Titles arrive a few at a time; the list is usable meanwhile.
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let r; (r = todo.shift()) && S.pick === p; ) {
      const info = await look.video(r.id);
      if (info) { r.name = info.title; r.channel = info.channel; } else { r.gone = true; r.on = false; }
      if (S.pick === p) p.show?.(r);
    }
  }));
}
function drawBatch(p, cancel) {
  if (p.error) return [h("h2", {}, "Playlist not opened"), h("p", { class: "bad", role: "alert" }, p.error), h("div", { class: "actions" }, cancel)];
  if (!p.rows) return [h("p", { role: "status" }, "Opening the playlist…"), h("div", { class: "actions" }, cancel)];
  const go = h("button", { class: "gold" });
  const lines = new Map();
  const line = (r) => {
    const song = S.songs.get(r.id);
    const tick = h("input", { type: "checkbox", disabled: r.there || r.gone, onchange: (ev) => { r.on = ev.target.checked; count(); } });
    tick.checked = r.on;
    const sub = r.there ? "Already in this set" : r.gone ? "Private, deleted or not embeddable" : song ? `${song.artist ? `${song.artist}. ` : ""}Used before, so its key comes with it` : r.channel;
    return h("li", {}, h("label", { class: "choice" }, tick, h("img", { src: thumb(r.id), alt: "", loading: "lazy" }), h("span", {}, h("b", {}, song?.title || r.name || (r.gone ? "Not available" : "Reading the title…")), h("small", {}, sub || ""))));
  };
  const count = () => { const n = p.rows.filter((r) => r.on).length; go.textContent = n ? `Add ${n} song${n === 1 ? "" : "s"}` : "Choose songs to add"; go.disabled = !n; };
  p.show = (r) => { const el = line(r); lines.get(r).replaceWith(el); lines.set(r, el); count(); };
  for (const r of p.rows) lines.set(r, line(r));
  const all = (on) => { p.rows.forEach((r) => (r.on = on && !r.there && !r.gone)); drawPick(); };
  count();
  const submit = (ev) => { ev.preventDefault(); go.disabled = true; go.textContent = "Adding…"; addBatch(p, p.rows.filter((r) => r.on)); };
  return [h("div", {}, h("h2", {}, `${p.rows.length} song${p.rows.length === 1 ? "" : "s"} found`), h("p", { class: "note" }, `Choose the ones for ${weekday(m.fromIso(p.day))}. Song and artist are filled in for you.`)),
    h("div", { class: "actions" }, h("button", { type: "button", class: "plain", onclick: () => all(true) }, "Select all"), h("button", { type: "button", class: "plain", onclick: () => all(false) }, "Select none")),
    h("form", { class: "stack", onsubmit: submit }, h("ol", { class: "batch" }, [...lines.values()]), h("div", { class: "actions" }, go, cancel))];
}
async function addBatch(p, chosen) {
  S.pick = null; drawPick();
  $("link").value = "";
  let order = Math.max(0, ...ofDay(p.day).map((e) => e.order));
  const added = [];
  // One after another: the free catalogues allow only so many questions a minute.
  for (const [i, r] of chosen.entries()) {
    say(`Adding ${i + 1} of ${chosen.length}…`);
    const fresh = !S.songs.has(r.id);
    if (fresh) {
      const info = r.name ? { title: r.name, channel: r.channel } : await look.video(r.id);
      if (!info) continue;
      if (!(await saveNew(r.id, info))) break;
    }
    if (!(await save(() => store.putEntry(store.newId(), { date: p.day, videoId: r.id, order: ++order, singer: "", singerKey: null, fromList: true })))) break;
    added.push(r.id);
    if (fresh) await Promise.all(["lyrics", "links", "key"].map((part) => find(r.id, part)));
  }
  const missing = chosen.length - added.length;
  say(missing ? `Added ${added.length}. ${missing} couldn’t be added; try ${missing === 1 ? "it" : "them"} again one by one.` : "", !!missing);
  if (added.length) toast(`Added ${added.length} song${added.length === 1 ? "" : "s"}`);
  tellNew(p.day, added);
}

/* ---------- telling the team ---------- */
const dayName = (day) => `${weekday(m.fromIso(day))} ${m.fromIso(day).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`;
function tellNew(day, ids) {
  if (!ids.length || day < m.iso(new Date())) return; // nobody needs a message about a past service
  const names = ids.map((id) => S.songs.get(id)?.title).filter(Boolean);
  const more = names.length > 4 ? ` and ${names.length - 4} more` : "";
  notify.songsAdded({ day, title: `${ids.length === 1 ? "New song" : `${ids.length} new songs`} for ${dayName(day)}`, body: names.slice(0, 4).join(", ") + more })
    .catch((e) => { console.warn(e); toast("Saved, but the team couldn’t be notified."); });
}
/** kinds: the switches in alerts.js this belongs to. An empty line takes an unsent message back. */
const tellChange = (day, what, line, kinds = []) => { if (day >= m.iso(new Date())) notify.change(day, dayName(day), what, line, kinds); };
/** The team already knows this set as finished, so changing it now is news. */
const settled = (day) => finished(ofDay(day)) && !notify.isReady(day);

/* A set is finished once a person has set a singer's key for every song: for a list of 3 or more songs,
   or for any list with songs added from a playlist. Keys the app finds by itself never count, since only
   people set singer's keys. Whoever completes it tells the team; whoever removes the last song does too. */
const wasFull = new Map(); // day → whether the set counted as finished when last seen
const wasCount = new Map(); // day → how many songs it had when last seen
const edited = new Map(); // day → when this person last changed it
const full = (rows) => rows.length > 0 && rows.every((e) => e.singerKey);
const finished = (rows) => full(rows) && (rows.length >= 3 || rows.some((e) => e.fromList));
function watchFinished(from, to) {
  const days = new Set([...S.entries.map((e) => e.date), ...wasFull.keys()]);
  for (const day of days) {
    if (day < from || day > to) continue; // another month: not loaded right now
    const rows = ofDay(day);
    const now = finished(rows);
    const before = wasFull.get(day);
    const had = wasCount.get(day) || 0;
    wasFull.set(day, now);
    wasCount.set(day, rows.length);
    const justMine = Date.now() - (edited.get(day) || 0) < 2000;
    if (!rows.length && had && justMine && day >= m.iso(new Date())) {
      notify.ready(day, { title: `The set for ${dayName(day)} was cleared`, body: "All songs were removed.", kinds: ["late", "removed"] });
      continue;
    }
    if (!now) { if (rows.length) notify.notReady(day); continue; }
    // Someone else just finished it: people with the app open hear it here, everyone else by push.
    if (before === false && !justMine) live(`All keys are known for ${dayName(day)}`);
    // Your own change shows up at once, so an older one means someone else finished the set and tells the team.
    const mine = before === false && justMine;
    if ((!mine && !notify.isReady(day)) || day < m.iso(new Date())) continue;
    notify.ready(day, { title: `All keys were added for ${dayName(day)}`, body: rows.map((e) => `${songOf(e).title} in ${e.singerKey}${e.singer ? ` (${e.singer.replace(/@.*/, "")})` : ""}`).join(", "), kinds: ["ready"] });
  }
}

/* ---------- correcting a song ---------- */
function changeSong(id) {
  const song = S.songs.get(id);
  const video = song.video || { title: `${song.title} - ${song.artist || ""}`, channel: "" };
  S.pick = { id, change: true, video, phrase: m.searchPhrase(video.title), manual: false };
  findRecordings(S.pick);
  $("pick").scrollIntoView({ block: "center" });
}
async function findRecordings(pick) {
  pick.busy = true; pick.error = ""; drawPick();
  try {
    pick.found = await look.recordings(pick.video, pick.phrase);
  } catch {
    pick.found = []; pick.error = "The song catalogue didn’t answer. Search again, or type the song in.";
  }
  pick.busy = false;
  if (S.pick === pick) drawPick();
}
function drawPick() {
  const p = S.pick;
  $("pick").hidden = !p;
  if ($("pick").hidden) return;
  const search = (ev) => { ev.preventDefault(); p.phrase = $("phrase").value.trim(); if (p.phrase) findRecordings(p); };
  const manual = (ev) => {
    ev.preventDefault();
    const title = $("m-title").value.trim();
    if (!title) return $("m-title").focus();
    confirmSong(p, { title, artist: $("m-artist").value.trim(), album: "", seconds: 0, art: "", apple: "" });
  };
  const cancel = h("button", { type: "button", class: "plain", onclick: () => { S.pick = null; drawPick(); say(""); } }, "Cancel");
  if (p.batch) return $("pick").replaceChildren(...drawBatch(p, cancel));
  $("pick").replaceChildren(
    h("div", {}, h("h2", {}, p.manual ? "Type the song in" : "Which recording is in the video?"),
      p.video.title ? h("p", { class: "note" }, `Video: ${p.video.title}${p.video.channel ? `, by ${p.video.channel}` : ""}`) : "",
      p.manual ? "" : h("p", { class: "note" }, "Lyrics, key and streaming links follow this choice, so pick the same artist and version.")),
    ...(p.manual
      ? [h("form", { class: "stack", onsubmit: manual },
          h("div", { class: "fields" },
            h("div", {}, h("label", { for: "m-title" }, "Song title"), h("input", { id: "m-title", value: S.songs.get(p.id)?.title || "", required: true, maxlength: 300 })),
            h("div", {}, h("label", { for: "m-artist" }, "Artist"), h("input", { id: "m-artist", value: S.songs.get(p.id)?.artist || "", maxlength: 300 }))),
          h("div", { class: "actions" }, h("button", { class: "gold" }, "Use this song"),
            p.video.title ? h("button", { type: "button", class: "plain", onclick: () => { p.manual = false; drawPick(); } }, "Back to search") : "", cancel))]
      : [p.busy ? h("p", { role: "status" }, "Searching the catalogue…")
          : p.found?.length
            ? h("ul", {}, p.found.map((r) => h("li", {}, h("button", { type: "button", class: "option", onclick: () => confirmSong(p, r) },
                h("img", { src: r.art, alt: "", loading: "lazy" }), h("span", {}, h("b", {}, r.title), h("small", {}, [r.artist, r.album].filter(Boolean).join(", "))), h("span", {}, clock(r.seconds))))))
            : h("p", { class: p.error ? "bad" : null }, p.error || "Nothing found. Try only the song title and artist."),
        h("form", { class: "add-row", onsubmit: search }, h("input", { id: "phrase", value: p.phrase, "aria-label": "Search the catalogue" }), h("button", {}, "Search")),
        h("div", { class: "actions" }, h("button", { type: "button", class: "plain", onclick: () => { p.manual = true; drawPick(); } }, "Type it in instead"), cancel)]));
}
async function confirmSong(p, r) {
  const old = S.songs.get(p.id);
  // Words and a key someone already checked against the video stay; everything looked up is looked up again.
  const more = { video: p.video.title ? p.video : old?.video || null, named: "team" };
  if (old?.lyrics?.state === "team") more.lyrics = old.lyrics;
  if (old?.keyState !== "checked") Object.assign(more, { originalKey: null, keyState: null, keyBy: null, keyUrl: null, keyFound: null, keyTried: null });
  if (!(await keepSong(p.id, r, more))) return;
  S.pick = null; drawPick(); say("");
  delete S.versions[p.id];
  if (!p.change && (await addEntry(p.id, p.day))) tellNew(p.day, [p.id]);
  for (const part of ["lyrics", "links", "key"]) if (part !== "lyrics" || !more.lyrics) find(p.id, part);
}
async function addEntry(videoId, day = S.day) {
  const id = store.newId();
  const order = Math.max(0, ...ofDay(day).map((e) => e.order)) + 1;
  if (day === S.day) S.open = id;
  return save(() => store.putEntry(id, { date: day, videoId, order, singer: "", singerKey: null }));
}

/* ---------- lookups for a confirmed song ---------- */
async function find(id, part) {
  const song = S.songs.get(id);
  if (!song) return;
  flag(S.busy, id, part, true); flag(S.failed, id, part, ""); draw();
  try {
    if (part === "lyrics") {
      const { best, exact, others } = await look.lyrics(song);
      if (best) S.lyrics[best.id] = best.text;
      for (const o of others) S.lyrics[o.id] = o.text;
      S.versions[id] = [best, ...others].filter(Boolean);
      await store.putSong(id, { title: song.title, lyrics: best ? source(best, exact ? "exact" : "check") : { state: "none", id: null, text: null, title: null, artist: null, album: null, seconds: null, by: null } });
    }
    if (part === "links" && song.artist && song.seconds) {
      const hit = await look.deezer(song);
      if (hit) await store.putSong(id, { title: song.title, links: { deezer: hit.link } });
    }
    if (part === "key" && (S.songs.get(id) || song).keyState !== "checked") {
      const keyFound = await look.keySources(song, S.getSongKey);
      const { key, state } = m.settle(keyFound);
      const now = S.songs.get(id) || song;
      const data = { title: song.title, keyFound, keyTried: true };
      // A key someone confirmed is never replaced.
      if (now.keyState !== "checked") Object.assign(data, { originalKey: key, keyState: state, keyBy: null, keyUrl: null });
      await store.putSong(id, data);
    }
  } catch (e) {
    console.warn(part, e);
    flag(S.failed, id, part, { lyrics: "The lyrics service didn’t answer.", links: "Deezer didn’t answer.", key: "The song’s clip couldn’t be played." }[part]);
  }
  flag(S.busy, id, part, false); draw();
}
/** Older songs may still carry a minor key: show those by their 1 as well. */
function byTheOne(song) {
  song.originalKey = m.parseKey(song.originalKey);
  for (const [name, key] of Object.entries(song.lastKeys || {})) song.lastKeys[name] = m.parseKey(key);
}
/** Songs on the chosen day that nobody has looked up a key for yet, one after another. */
const seenForKey = new Set();
let keyRun = Promise.resolve();
function findMissingKeys() {
  setTimeout(() => {
    for (const { videoId: id } of ofDay()) {
      const song = S.songs.get(id);
      if (!song || song.originalKey || song.keyTried || seenForKey.has(id) || S.busy[id]?.key) continue;
      seenForKey.add(id);
      keyRun = keyRun.then(() => (S.songs.get(id)?.keyTried ? null : find(id, "key")));
    }
  }, 1500);
}
const source = (l, state) => ({ state, id: l.id, text: null, title: l.title, artist: l.artist, album: l.album, seconds: l.seconds || null, by: null });
/** Lyrics are read from LRCLIB when needed; only text someone on the team corrected is stored. */
function lyricsText(song) {
  const l = song.lyrics;
  if (!l || l.state === "none") return "";
  if (l.text) return l.text;
  if (S.lyrics[l.id] === undefined) {
    S.lyrics[l.id] = null;
    look.lyricsById(l.id).then((r) => { S.lyrics[l.id] = r?.text || ""; draw(); })
      .catch(() => { delete S.lyrics[l.id]; flag(S.failed, song.videoId, "lyrics", "The lyrics service didn’t answer."); draw(); });
  }
  return flagged(song, "lyrics") ? "" : S.lyrics[l.id];
}
const flagged = (song, part) => S.failed[song.videoId]?.[part];

/* ---------- the set ---------- */
let pending = false;
function draw() {
  const at = document.activeElement;
  // Someone else's change never wipes what you are typing: it is drawn when you leave the field.
  if (at && $("songs").contains(at) && at.matches("input, textarea")) { pending = true; return; }
  if (drag) { pending = true; return; }
  pending = false;
  const focus = at?.id;
  drawCalendar(); drawHead();
  const rows = ofDay();
  $("songs").replaceChildren(...(rows.length ? rows.map(row) : [h("li", { class: "empty" }, S.loaded ? "No songs yet. Paste the first YouTube link above." : "Loading the set…")]));
  drawShare(rows);
  if (focus && document.activeElement !== at) $(focus)?.focus({ preventScroll: true });
}
$("songs").addEventListener("focusout", () => setTimeout(() => pending && draw()));

function row(e, i) {
  const song = songOf(e);
  const open = S.open === e.id;
  const waiting = S.busy[e.videoId]?.key;
  const last = ofDay().length - 1;
  return h("li", { "data-id": e.id },
    h("button", { id: `row-${e.id}`, type: "button", class: "row", "aria-expanded": String(open), onpointerdown: (ev) => grab(ev, e.id), onclick: () => { if (dropped) return; S.open = open ? null : e.id; S.editing = null; draw(); } },
      h("span", { class: "n" }, String(i + 1)),
      h("img", { src: thumb(e.videoId), alt: "", loading: "lazy", draggable: "false" }),
      h("span", { class: "name" }, h("b", {}, song.title), h("span", {}, song.artist || "Artist not known"), song.named === "check" ? h("span", { class: "check" }, "Check the name") : ""),
      h("span", { class: "keys" },
        h("span", {}, h("small", {}, song.keyState === "listed" ? "Original?" : "Original"), song.originalKey ? h("strong", {}, song.originalKey) : h("em", {}, waiting ? "…" : "not set")),
        h("span", { class: `sung${e.singerKey ? " has" : ""}` }, h("small", {}, e.singer || "Singer"), e.singerKey ? h("strong", {}, e.singerKey) : h("em", {}, "not set")))),
    open ? "" : h("div", { class: "tools" },
      h("button", { id: `mu-${e.id}`, type: "button", class: "step", title: "Move up", "aria-label": `Move ${song.title} up`, disabled: i === 0, onclick: () => moveTo(e, i - 1) }, "▲"),
      h("button", { id: `md-${e.id}`, type: "button", class: "step", title: "Move down", "aria-label": `Move ${song.title} down`, disabled: i === last, onclick: () => moveTo(e, i + 1) }, "▼"),
      h("button", { id: `del-${e.id}`, type: "button", class: "del", title: "Remove from this day", "aria-label": `Remove ${song.title} from this day`, onclick: () => remove(e, song) }, "✕")),
    open ? detail(e, song) : "");
}

function keySelect(id, label, value, onpick) {
  const el = h("select", { id, "aria-label": label, onchange: (ev) => onpick(ev.target.value || null) },
    h("option", { value: "" }, "Not set"), m.KEYS.map((k) => h("option", { value: k }, k)));
  el.value = value || "";
  return el;
}
let audio;
/* The recording's 30-second clip, moved from the original key into the singer's key.
   Changing the key while it plays carries on from the same moment in the new key. */
const CLIP_RATE = 32000;
const raw = new Map();    // videoId → the clip as it was recorded, one channel
const clips = new Map();  // "videoId:semitones" → AudioBuffer, kept while the page is open
const making = new Map(); // "videoId:semitones" → Promise of that AudioBuffer
let clipNow = null;       // { entry, videoId, n, want, source, gain, startedAt, offset }
function stopClip() {
  if (!clipNow) return;
  const { entry, source } = clipNow;
  clipNow = null;
  source.onended = null;
  try { source.stop(); } catch { /* already over */ }
  delete S.clip[entry];
}
function moved(samples, semitones) {
  return new Promise((resolve, reject) => {
    const worker = new Worker("pitchworker.js", { type: "module" });
    const end = (fn, v) => { clearTimeout(timer); worker.terminate(); fn(v); };
    const timer = setTimeout(() => end(reject, new Error("took too long")), 60000);
    worker.onmessage = (ev) => end(resolve, ev.data);
    worker.onerror = () => end(reject, new Error("pitch shift failed"));
    worker.postMessage({ samples, semitones }, [samples.buffer]);
  });
}
/** The clip moved by n semitones, made once and shared. null if the recording has no clip. */
function clipIn(song, n) {
  const name = `${song.videoId}:${n}`;
  if (clips.has(name)) return Promise.resolve(clips.get(name));
  if (!making.has(name)) {
    making.set(name, (async () => {
      if (!raw.has(song.videoId)) raw.set(song.videoId, await look.clip(song, CLIP_RATE));
      const samples = raw.get(song.videoId);
      if (!samples) { raw.delete(song.videoId); return null; }
      const out = n ? await moved(samples.slice(), n) : samples;
      const buffer = audio.createBuffer(1, out.length, CLIP_RATE);
      buffer.copyToChannel(out, 0);
      clips.set(name, buffer);
      return buffer;
    })().finally(() => making.delete(name)));
  }
  return making.get(name);
}
const semis = (song, key) => m.shift(song.originalKey, key) || 0;
/** Gets the keys one step up and down ready, one after the other, so − 1 and + 1 change at once. */
async function warmNeighbours(song, key) {
  for (const k of [m.moved(key, 1), m.moved(key, -1)]) {
    if (!clipNow || clipNow.videoId !== song.videoId) return;
    await clipIn(song, semis(song, k)).catch(() => {});
  }
}
/** Starts a buffer from `at` seconds, fading in, and fades out whatever was playing. */
function startAt(e, song, n, buffer, at) {
  const old = clipNow;
  const now = audio.currentTime;
  const gain = audio.createGain();
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.connect(gain).connect(audio.destination);
  gain.gain.setValueAtTime(old ? 0.0001 : 0.9, now);
  if (old) gain.gain.exponentialRampToValueAtTime(0.9, now + 0.08);
  source.onended = () => { if (clipNow?.source === source) { clipNow = null; delete S.clip[e.id]; draw(); } };
  source.start(now, at);
  if (old) {
    old.source.onended = null;
    old.gain.gain.setValueAtTime(old.gain.gain.value, now);
    old.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    try { old.source.stop(now + 0.1); } catch { /* already over */ }
  }
  clipNow = { entry: e.id, videoId: song.videoId, n, want: n, source, gain, startedAt: now, offset: at };
  S.clip[e.id] = "playing";
}
async function hearClip(e, song) {
  const was = clipNow?.entry;
  stopClip();
  if (was === e.id) return draw();
  // The sound has to be allowed while the tap is still happening, especially on iPhones.
  audio ||= new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
  const n = semis(song, e.singerKey);
  S.clip[e.id] = "loading"; draw();
  try {
    const buffer = await clipIn(song, n);
    if (S.clip[e.id] !== "loading") return; // stopped or replaced meanwhile
    if (!buffer) { S.clip[e.id] = "No clip of this recording was found on Apple Music or Deezer."; return draw(); }
    stopClip();
    startAt(e, song, n, buffer, 0);
    draw();
    warmNeighbours(song, e.singerKey);
  } catch (err) {
    console.warn(err);
    S.clip[e.id] = "The clip couldn’t be played. Check the connection and try again.";
    draw();
  }
}
/** The singer's key changed while the clip plays: carry on from the same moment in the new key. */
async function retune(e, song, key) {
  if (clipNow?.entry !== e.id) return;
  const n = semis(song, key);
  clipNow.want = n;
  if (n === clipNow.n) { S.clip[e.id] = "playing"; return draw(); }
  if (!clips.has(`${song.videoId}:${n}`)) { S.clip[e.id] = `moving:${key}`; draw(); }
  try {
    const buffer = await clipIn(song, n);
    const now = clipNow;
    if (!buffer || now?.entry !== e.id || now.want !== n) return; // stopped, or another key was chosen meanwhile
    const at = now.offset + (audio.currentTime - now.startedAt);
    if (at >= buffer.duration - 0.2) { stopClip(); return draw(); }
    startAt(e, song, n, buffer, at);
    draw();
    warmNeighbours(song, key);
  } catch (err) {
    console.warn(err);
    if (clipNow?.entry === e.id) { S.clip[e.id] = "playing"; draw(); }
  }
}
function clipButton(e, song) {
  const state = S.clip[e.id] || "";
  const n = semis(song, e.singerKey);
  const busy = state === "loading";
  const on = state === "playing" || state.startsWith("moving:");
  const problem = state && !busy && !on;
  const label = on ? "Stop the clip" : busy ? "Preparing the clip…" : n ? `Hear it in ${e.singerKey}` : "Hear the recording";
  const where = n ? `moved ${m.shiftText(song.originalKey, e.singerKey)} from ${song.originalKey}` : "in its own key";
  const note = problem ? state
    : state.startsWith("moving:") ? `Moving to ${state.slice(7)}… it carries on from the same moment.`
    : on ? `Playing in ${e.singerKey}, ${where}. Change the key and it follows.`
    : `30 seconds of the recording, ${where}. You can change the key while it plays.${n ? " Changing the pitch can make it sound a little hollow." : ""}`;
  return h("div", { class: "clip" },
    h("button", { id: `hc-${e.id}`, type: "button", class: on ? "gold" : null, disabled: busy, onclick: () => hearClip(e, song) }, label),
    h("p", { class: problem ? "note bad" : "note" }, note));
}
function play(key) {
  audio ||= new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
  for (const f of m.homeChord(key)) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "triangle"; osc.frequency.value = f;
    gain.gain.setValueAtTime(0.0001, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.16, audio.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 2.6);
    osc.connect(gain).connect(audio.destination);
    osc.start(); osc.stop(audio.currentTime + 2.7);
  }
}

function detail(e, song) {
  const id = e.videoId;
  const put = (data) => save(() => store.putSong(id, { title: song.title, ...data }));
  const setOriginal = (key) => {
    if (key) tellChange(e.date, `ok${id}`, `${song.title}: original key ${key}`, ["original"]);
    return put({ originalKey: key, keyState: key ? "checked" : null, keyBy: key ? S.me.name || null : null, keyUrl: null });
  };
  // Whoever sets the key that day is the one singing it; their name is kept with the key.
  const me = S.me?.name || "";
  const setSinger = (singerKey) => {
    const singer = singerKey ? me : "";
    if (clipNow?.entry === e.id) { if (singerKey) retune(e, song, singerKey); else { stopClip(); draw(); } }
    const late = settled(e.date) ? ["late"] : [];
    edited.set(e.date, Date.now());
    save(() => store.putEntry(e.id, { singer, singerKey }));
    if (singerKey) tellChange(e.date, `s${e.id}`, `${song.title}: ${[singer.replace(/@.*/, ""), `in ${singerKey}`].filter(Boolean).join(" ")}`, [e.singerKey ? "rekeyed" : "keys", ...late]);
    else tellChange(e.date, `s${e.id}`, late.length ? `${song.title}: singer’s key taken off` : "", late);
    if (singer && singerKey) put({ lastKeys: { [singer]: singerKey } });
  };
  const failed = S.failed[id] || {};
  const busy = S.busy[id] || {};
  const retry = (part) => (failed[part] ? h("p", { class: "bad" }, `${failed[part]} `, h("button", { type: "button", class: "plain", onclick: () => { find(id, part); } }, "Try again")) : "");
  const heard = song.keyFound || [];
  const keyNote = busy.key ? "Listening to the recording…"
    : song.keyState === "checked" && song.keyFrom ? `Known from another video of this song${song.keyBy ? `, checked by ${song.keyBy}` : ""}. Play the chord against this video if it might be in another key.`
    : song.keyState === "checked" ? (song.keyBy ? `Checked by ${song.keyBy}.` : "Checked by the team.")
    : song.keyState === "agreed" ? "Found automatically: the recording and the published key agree."
    : song.keyState === "listed" ? heard.some((x) => x.published) ? "Published online, not checked yet. Play the chord against the video before you confirm it." : "Heard in the recording, not checked yet. Play the chord against the video before you confirm it."
    : heard.length > 1 && new Set(heard.map((x) => x.key)).size > 1 ? "The sources disagree, so no key is set. Check by ear and choose one."
    : heard.length ? "The recording wasn’t clear enough to be sure. Check by ear."
    : song.keyTried ? "No clip or published key found for this recording. Play the video, find the 1, and set it here."
    : "Play the video, find the 1, and set it here.";
  const minor = song.originalKey && heard.some((x) => x.key === song.originalKey && x.minor);
  // One step up or down from the key this song is sung in, or from the original.
  const step = (n) => { const k = m.moved(e.singerKey || song.originalKey, n); if (clipNow?.entry !== e.id) play(k); setSinger(k); };
  const last = Object.entries(song.lastKeys || {}).filter(([name, k]) => k && name !== e.singer);
  const mine = me && song.lastKeys?.[me];
  const move = shift(song, e);

  return h("div", { class: "detail" },
    h("div", {}, song.video?.title ? h("p", { class: "note" }, `Video: ${song.video.title}${song.video.channel ? `, by ${song.video.channel}` : ""}`) : "",
      song.named === "check" ? h("p", { class: "check" }, "Song and artist come from the video’s title and couldn’t be confirmed.") : "",
      h("div", { class: "actions" }, song.named === "check" ? h("button", { id: `nk-${e.id}`, type: "button", onclick: () => put({ named: "team" }) }, "Name is right") : "",
        h("button", { id: `ch-${e.id}`, type: "button", class: "plain flush", onclick: () => changeSong(id) }, "Change song or artist"))),
    h("div", { class: "actions" },
      h("button", { id: `video-${e.id}`, type: "button", onclick: () => showVideo(id, song.title) }, "Play the video here"),
      h("a", { href: `https://www.youtube.com/watch?v=${id}`, target: "_blank", rel: "noopener" }, "Open on YouTube")),
    h("div", { class: "keyset" },
      h("div", {}, h("h3", {}, "Original key"),
        h("div", { class: "pair" }, keySelect(`ok-${e.id}`, "Original key", song.originalKey, setOriginal),
          h("button", { id: `op-${e.id}`, type: "button", disabled: !song.originalKey, onclick: () => play(song.originalKey) }, "Play chord")),
        ["listed", "agreed"].includes(song.keyState) ? h("button", { id: `oc-${e.id}`, type: "button", class: song.keyState === "listed" ? "gold" : null, onclick: () => setOriginal(song.originalKey) }, `Confirm ${song.originalKey}`) : "",
        h("p", { class: "note" }, failed.key ? "" : keyNote, minor ? ` It seems to rest on ${m.sixOf(song.originalKey)}, the 6.` : ""),
        heard.length ? h("ul", { class: "found" }, heard.map((x) => h("li", {}, h("strong", {}, x.key), /^https:\/\//.test(x.url || "") ? h("a", { href: x.url, target: "_blank", rel: "noopener" }, x.from) : x.from, x.clear ? "" : " (not clear)"))) : "",
        retry("key"),
        busy.key || failed.key || song.keyState === "checked" ? "" : h("button", { id: `kf-${e.id}`, type: "button", class: "plain flush", onclick: () => find(id, "key") }, "Find the key again")),
      h("div", {}, h("h3", {}, "Singer’s key that day"),
        h("p", { class: "note" }, e.singerKey ? (e.singer ? `Set by ${e.singer}${e.singer === me ? " (you)" : ""}.` : "Set by the team.") : "Choose the key you’ll sing it in. Your name is kept with it."),
        h("div", { class: "pair" }, keySelect(`sk-${e.id}`, "Singer’s key", e.singerKey, setSinger),
          h("button", { id: `sp-${e.id}`, type: "button", disabled: !e.singerKey, onclick: () => play(e.singerKey) }, "Play chord")),
        e.singerKey || song.originalKey ? h("div", { class: "steps" }, h("button", { id: `s-${e.id}`, type: "button", "aria-label": "One semitone lower", onclick: () => step(-1) }, "− 1"), h("button", { id: `s+${e.id}`, type: "button", "aria-label": "One semitone higher", onclick: () => step(1) }, "+ 1")) : "",
        move ? h("p", { class: "note" }, move) : "",
        song.originalKey && e.singerKey ? clipButton(e, song) : "",
        mine && (mine !== e.singerKey || e.singer !== me) ? h("button", { id: `my-${e.id}`, type: "button", class: "plain flush", onclick: () => { if (clipNow?.entry !== e.id) play(mine); setSinger(mine); } }, `Use my last key, ${mine}`) : "",
        last.length ? h("p", { class: "note" }, `Sung before: ${last.map(([n, k]) => `${n} in ${k}`).join(", ")}.`) : "")),
    lyricsBlock(e, song, put, busy, retry),
    linksBlock(e, song, put, retry),
    h("div", { class: "actions" }, moves(e), h("button", { id: `rm-${e.id}`, type: "button", class: "plain bad", onclick: () => remove(e, song) }, "Remove from this day")));
}
function shift(song, e) {
  if (!song.originalKey || !e.singerKey) return "";
  const text = m.shiftText(song.originalKey, e.singerKey);
  return text === "same key" ? "Same as the original." : `${text[0].toUpperCase()}${text.slice(1)}, from ${song.originalKey} to ${e.singerKey}.`;
}

function lyricsBlock(e, song, put, busy, retry) {
  const l = song.lyrics;
  const text = lyricsText(song);
  const versions = (S.versions[e.videoId] || []).filter((v) => v.id !== l?.id || l?.text);
  const edit = () => { S.editing = e.id; draw(); $(`ed-${e.id}`)?.focus(); };
  const head = h("h3", {}, "Lyrics");
  const missing = !l || l.state === "none";
  const tellLyrics = () => tellChange(e.date, `ly${e.videoId}`, `${song.title}: lyrics added`, ["lyrics"]);
  const searchAgain = async () => { await find(e.videoId, "lyrics"); const now = S.songs.get(e.videoId)?.lyrics; if (missing && now && now.state !== "none") tellLyrics(); };
  if (S.editing === e.id) {
    const box = h("textarea", { id: `ed-${e.id}`, "aria-label": "Lyrics", value: text || "", spellcheck: "false" });
    const done = async (keep) => {
      const value = box.value.trim();
      if (keep && value && !(await put({ lyrics: { ...(l && l.id ? l : { id: null, title: song.title, artist: song.artist, album: null, seconds: null }), state: "team", text: value, by: S.me.name || null } }))) return;
      if (keep && value && missing) tellLyrics();
      box.blur(); S.editing = null; draw();
    };
    return h("div", {}, head, h("p", { class: "note" }, "Correct or paste the words. The team then sees this text."), box,
      h("div", { class: "actions", style: "margin-top:10px" }, h("button", { type: "button", class: "gold", onclick: () => done(true) }, "Save lyrics"), h("button", { type: "button", class: "plain", onclick: () => done(false) }, "Cancel")));
  }
  const from = l && l.title ? `${l.title}, ${l.artist}${l.album ? ` (${l.album})` : ""}${l.seconds ? `, ${clock(Math.round(l.seconds))}` : ""}` : "";
  const status = busy.lyrics ? "Looking for lyrics…"
    : !l || retry("lyrics") ? ""
    : l.state === "none" ? "No lyrics found for this recording. Paste them in if the team has them."
    : l.state === "exact" ? "Title, artist, version and length all match the recording."
    : l.state === "team" ? `${l.by ? `Checked by ${l.by}` : "Checked by the team"}.`
    : `Close match, not certain. These are for: ${from}. Read them against the video.`;
  return h("div", {}, head, status ? h("p", { class: "note", role: "status" }, status) : "", busy.lyrics ? "" : retry("lyrics"),
    h("div", { class: "actions", style: "margin-top:10px" },
      text ? h("button", { id: `cp-${e.id}`, type: "button", onclick: () => copy(text, "Lyrics copied") }, "Copy lyrics") : "",
      text ? h("button", { id: `dl-${e.id}`, type: "button", onclick: () => download(m.fileName(song), m.lyricsFile(song, text)) }, "Download .txt") : "",
      text && l.state === "check" ? h("button", { id: `lc-${e.id}`, type: "button", onclick: () => put({ lyrics: { ...l, state: "team", by: S.me.name || null } }) }, "These are right") : "",
      busy.lyrics ? "" : h("button", { id: `le-${e.id}`, type: "button", class: "plain", onclick: edit }, text ? "Correct them" : "Paste lyrics"),
      busy.lyrics || versions.length || l?.state === "exact" || retry("lyrics") ? "" : h("button", { id: `lf-${e.id}`, type: "button", class: "plain", onclick: searchAgain }, "Search again")),
    versions.length && l?.state !== "exact" ? h("div", { class: "stack", style: "margin-top:10px" }, h("label", { for: `lv-${e.id}` }, "Use another version"),
      h("select", { id: `lv-${e.id}`, onchange: (ev) => { const v = versions.find((x) => String(x.id) === ev.target.value); if (v) put({ lyrics: source(v, "check") }); } },
        h("option", { value: "" }, "Choose a version"), versions.map((v) => h("option", { value: v.id }, `${v.title}, ${v.artist}${v.album ? ` (${v.album})` : ""} ${clock(Math.round(v.seconds))}`)))) : "",
    text ? h("p", { class: "lyrics" }, text) : text === null && l?.id && !busy.lyrics ? h("p", { class: "note" }, "Loading the lyrics…") : "");
}

function linksBlock(e, song, put, retry) {
  const links = song.links || {};
  const field = h("input", { id: `ln-${e.id}`, placeholder: "Paste a Spotify, Apple Music, Deezer or Tidal link", "aria-label": "Exact streaming link", inputmode: "url", autocomplete: "off" });
  const add = async (ev) => {
    ev.preventDefault();
    const service = look.serviceOf(field.value);
    if (!service) return toast("That isn’t a Spotify, Apple Music, Deezer or Tidal link.");
    const link = field.value.trim();
    field.blur();
    if (await put({ links: { [service]: link } })) toast("Link saved");
  };
  const song4 = { title: song.title.replace(/\s*[([].*$/, "") || song.title, artist: song.artist };
  return h("div", {}, h("h3", {}, "Listen elsewhere"),
    h("div", { class: "links" },
      h("a", { href: `https://music.youtube.com/watch?v=${e.videoId}`, target: "_blank", rel: "noopener" }, "YouTube Music", h("small", {}, "This video")),
      look.SERVICES.map((s) => (links[s.id]
        ? h("a", { href: links[s.id], target: "_blank", rel: "noopener" }, s.name, h("small", {}, "This song"))
        : h("a", { href: s.search(song4), target: "_blank", rel: "noopener", class: "search" }, s.name, h("small", {}, "Search results"))))),
    retry("links"),
    h("form", { class: "add-row", style: "margin-top:10px", onsubmit: add }, field, h("button", {}, "Save link")));
}

/** Saves a new order for the chosen day, given entry ids from first to last. */
function setOrder(ids) {
  const now = ofDay().map((x) => x.id);
  if (ids.length !== now.length || ids.every((id, n) => id === now[n])) return draw();
  // Shown at once; the shared list confirms it a moment later.
  ids.forEach((id, n) => { const x = S.entries.find((y) => y.id === id); if (x) x.order = n + 1; });
  draw();
  save(() => store.reorder(ids.map((id, n) => [id, n + 1])));
  tellChange(S.day, "order", "New song order", ["order"]);
}
function moveTo(e, j) {
  const ids = ofDay().map((x) => x.id);
  const i = ids.indexOf(e.id);
  if (i < 0 || j < 0 || j >= ids.length) return;
  ids.splice(j, 0, ...ids.splice(i, 1));
  setOrder(ids);
  // Keep the keyboard on the song that moved.
  setTimeout(() => { const b = $(`${j < i ? "mu" : "md"}-${e.id}`); (b && !b.disabled ? b : $(`row-${e.id}`))?.focus({ preventScroll: true }); });
}
function moves(e) {
  const rows = ofDay();
  const i = rows.findIndex((x) => x.id === e.id);
  return [
    h("button", { id: `up-${e.id}`, type: "button", disabled: i <= 0, onclick: () => moveTo(e, i - 1) }, "Move up"),
    h("button", { id: `dn-${e.id}`, type: "button", disabled: i >= rows.length - 1, onclick: () => moveTo(e, i + 1) }, "Move down"),
  ];
}

/* Dragging a closed row: a mouse drags as soon as it moves, a finger after holding still for a moment,
   so that a normal swipe still scrolls the page. */
let drag = null;
let dropped = false;
function grab(ev, id) {
  if (ev.button > 0 || S.open === id || ofDay().length < 2) return;
  const li = ev.currentTarget.closest("li");
  const d = { id, li, pointer: ev.pointerId, y0: ev.clientY, x0: ev.clientX, on: false, mouse: ev.pointerType === "mouse", timer: 0 };
  const start = () => {
    d.on = true; drag = d;
    d.top0 = li.offsetTop;
    li.classList.add("dragging");
    $("songs").classList.add("sorting");
    navigator.vibrate?.(12);
  };
  const move = (e) => {
    if (e.pointerId !== d.pointer) return;
    if (!d.on) {
      const far = Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 8;
      if (!far) return;
      if (!d.mouse) return end();
      start();
    }
    e.preventDefault();
    // Move the row past its neighbours as it crosses their middles.
    for (let n = li.previousElementSibling; n && e.clientY < n.getBoundingClientRect().top + n.offsetHeight / 2; n = li.previousElementSibling) li.after(n);
    for (let n = li.nextElementSibling; n && e.clientY > n.getBoundingClientRect().top + n.offsetHeight / 2; n = li.nextElementSibling) li.before(n);
    li.style.transform = `translateY(${e.clientY - d.y0 - (li.offsetTop - d.top0)}px)`;
    if (e.clientY < 60) scrollBy(0, -14); else if (e.clientY > innerHeight - 60) scrollBy(0, 14);
  };
  const end = () => {
    clearTimeout(d.timer);
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", end);
    removeEventListener("pointercancel", end);
    if (!d.on) return;
    li.classList.remove("dragging"); li.style.transform = "";
    $("songs").classList.remove("sorting");
    drag = null;
    // The click that follows a drop shouldn't open the song.
    dropped = true; setTimeout(() => (dropped = false), 50);
    setOrder([...$("songs").children].map((x) => x.dataset.id).filter(Boolean));
  };
  if (!d.mouse) d.timer = setTimeout(start, 350);
  addEventListener("pointermove", move, { passive: false });
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);
}
// Once a finger has picked a song up, the page stays still under it.
document.addEventListener("touchmove", (e) => { if (drag) e.preventDefault(); }, { passive: false });
async function remove(e, song) {
  const { id, date, videoId, order, singer, singerKey } = e;
  const late = settled(date) ? ["late"] : [];
  edited.set(date, Date.now()); // removing the last song without a key finishes the set too
  if (!(await save(() => store.removeEntry(id)))) return;
  tellChange(date, `rm${id}`, `${song.title} removed`, ["removed", ...late]);
  toast(`Removed ${song.title}`, { label: "Undo", run: async () => {
    if (await save(() => store.putEntry(id, { date, videoId, order, singer: singer || "", singerKey: singerKey || null, ...(e.fromList ? { fromList: true } : {}) }))) tellChange(date, `rm${id}`, "");
  } });
}
function showVideo(id, title) {
  const close = () => { $("player").hidden = true; $("player").replaceChildren(); };
  $("player").replaceChildren(
    h("iframe", { src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`, title: `Video: ${title}`, allow: "autoplay; encrypted-media; picture-in-picture; fullscreen", referrerpolicy: "strict-origin-when-cross-origin" }),
    h("div", {}, h("p", {}, title), h("button", { type: "button", class: "plain", onclick: close }, "Close")));
  $("player").hidden = false;
  $("player").scrollIntoView({ block: "nearest" });
}
function drawShare(rows) {
  if (!rows.length) return $("share").replaceChildren();
  const text = () => m.setAsText(`${weekday(m.fromIso(S.day))} ${long(m.fromIso(S.day))}`, rows.map((e) => ({ ...songOf(e), ...e })));
  const keyed = rows.filter((e) => e.singerKey).length;
  $("share").replaceChildren(
    h("p", { id: "keyed", class: "note" }, full(rows) ? "Every song has a singer’s key." : `${keyed} of ${rows.length} song${rows.length === 1 ? "" : "s"} ${keyed === 1 ? "has" : "have"} a singer’s key.`),
    h("button", { id: "copy-set", type: "button", onclick: () => copy(text(), "Set copied") }, "Copy the set"),
    h("a", { href: `https://wa.me/?text=${encodeURIComponent(text())}`, target: "_blank", rel: "noopener" }, "Send to WhatsApp"));
}

/* ---------- most sung ---------- */
let stopMost = () => {};
function showView() {
  const most = S.view === "most";
  $("set-view").hidden = most; $("most").hidden = !most;
  $("tab-set").href = `#${S.day}`;
  for (const [id, on] of [["tab-set", !most], ["tab-most", most]]) on ? $(id).setAttribute("aria-current", "page") : $(id).removeAttribute("aria-current");
}
const mostFrom = (months) => {
  if (!months) return "0000-01-01";
  const t = new Date();
  return m.iso(new Date(t.getFullYear(), t.getMonth() - months, t.getDate()));
};
function openMost() {
  S.view = "most"; S.open = null; S.pick = null; drawPick();
  showView();
  stopMost();
  S.most.loaded = false; drawMost();
  // Planned services count too, so a song booked again soon shows up.
  const until = m.iso(m.addDays(new Date(), 366));
  stopMost = store.watchEntries(mostFrom(S.most.months), until, (list) => { S.most.entries = list; S.most.loaded = true; if (S.view === "most") drawMost(); }, lost) || (() => {});
}
function ago(day) {
  const days = Math.round((m.fromIso(m.iso(new Date())) - m.fromIso(day)) / 864e5);
  if (days <= 0) return "today";
  if (days < 7) return days === 1 ? "yesterday" : `${days} days ago`;
  const weeks = Math.round(days / 7);
  if (weeks < 9) return weeks === 1 ? "a week ago" : `${weeks} weeks ago`;
  const months = Math.round(days / 30.4);
  return months < 12 ? `${months} months ago` : (months < 18 ? "a year ago" : `${Math.round(months / 12)} years ago`);
}
function drawMost() {
  const today = m.iso(new Date());
  const all = S.most.entries;
  const sung = m.mostSung(all, mostFrom(S.most.months), today);
  const next = new Map();
  for (const e of all) if (e.date > today && (!next.has(e.videoId) || e.date < next.get(e.videoId))) next.set(e.videoId, e.date);
  const periods = [[3, "the last 3 months"], [6, "the last 6 months"], [12, "the last 12 months"], [0, "all time"]];
  const pick = h("select", { id: "most-months", onchange: (ev) => { S.most.months = +ev.target.value; openMost(); } },
    periods.map(([n, label]) => { const o = h("option", { value: String(n) }, label); o.selected = n === S.most.months; return o; }));
  // With weekly services, more than one in four Sundays is "often".
  const weeks = S.most.months ? S.most.months * 4.35 : null;
  const often = (times) => times >= 3 && (!weeks || times / weeks > 0.25);
  const date = (day) => m.fromIso(day).toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}) });
  const list = !S.most.loaded ? h("p", { class: "empty", role: "status" }, "Counting…")
    : !sung.length ? h("p", { class: "empty" }, "No songs were sung in this period yet.")
    : h("ol", { class: "most" }, sung.map((r, i) => {
      const song = S.songs.get(r.videoId) || { title: "Loading…", artist: "" };
      const again = next.get(r.videoId);
      return h("li", {},
        h("span", { class: "n" }, String(i + 1)),
        h("img", { src: thumb(r.videoId), alt: "", loading: "lazy" }),
        h("span", { class: "name" }, h("b", {}, song.title), h("span", {}, song.artist || "Artist not known"),
          h("small", {}, "Last sung ", h("a", { href: `#${r.last}` }, date(r.last)), `, ${ago(r.last)}`),
          again ? h("small", { class: "again" }, "Planned again for ", h("a", { href: `#${again}` }, `${weekday(m.fromIso(again))} ${date(again)}`)) : ""),
        h("span", { class: `count${often(r.times) ? " often" : ""}` }, h("strong", {}, String(r.times)), h("small", {}, r.times === 1 ? "time" : "times")));
    }));
  $("most").replaceChildren(
    h("div", { class: "set-head" }, h("h1", {}, "Most sung"), h("p", {}, "How often each song was sung, so the same ones don’t come round too often.")),
    h("div", { class: "most-pick" }, h("label", { for: "most-months" }, "Sung in"), pick),
    list,
    S.most.loaded && sung.length ? h("p", { class: "note" }, "Each service counts once per song. Gold means it was sung at more than one in four Sundays in this period.") : "");
}

/* ---------- on your phone ---------- */
/** One switch per kind of notification. Each tap is saved straight away, for this device only. */
// The list folds away once notifications are set up; it opens by itself right after turning them on.
let alertsOpen = false;
function alertSwitches(where) {
  const note = h("p", { class: "note", role: "status" });
  const boxes = new Map();
  const count = h("small", {});
  const say = () => {
    const on = [...boxes.values()].filter((b) => b.checked).length;
    note.textContent = on ? "" : "Everything is off, so this device stays quiet.";
    count.textContent = on ? `${on} of ${ALERTS.length} on` : "all off";
  };
  const now = notify.wants();
  const line = (a) => {
    const id = `${where}-${a.id}`;
    const tick = h("input", { id, type: "checkbox", "aria-describedby": a.hint ? `${id}-h` : null, onchange: async () => {
      const ok = await save(() => notify.choose([...boxes].filter(([, b]) => b.checked).map(([x]) => x)));
      if (!ok) tick.checked = !tick.checked; else if (where === "ask") drawPhone();
      say();
    } });
    tick.checked = now.includes(a.id);
    boxes.set(a.id, tick);
    return h("div", { class: "alert" }, tick, h("div", {}, h("label", { for: id }, a.name), a.hint ? h("small", { id: `${id}-h` }, a.hint) : ""));
  };
  const group = (legend, list) => h("fieldset", {}, h("legend", {}, legend), list.map(line));
  const el = h("div", { class: "alerts" }, group("Tell me when", ALERTS.filter((a) => a.main)), group("Also tell me when", ALERTS.filter((a) => !a.main)), note);
  say();
  const box = h("details", { class: "alerts-box", ontoggle: () => { if (where !== "ask") alertsOpen = box.open; } },
    h("summary", {}, h("span", {}, "What this device tells you"), count), el);
  box.open = where === "ask" || alertsOpen;
  return box;
}
/* ---------- asking once for notifications ---------- */
// The first time someone uses the app on a device, say what the notifications are for and offer them.
// Phones only show the permission question after a tap, so this waits for the button.
const ASKED = "sunday-set-asked";
async function drawAsk(message = "") {
  const box = $("ask");
  const hide = () => { box.hidden = true; box.replaceChildren(); };
  let asked = "";
  try { asked = localStorage.getItem(ASKED) || ""; } catch { /* ask again next time */ }
  if (!notify.on || (asked && !message)) return hide();
  const now = await notify.state().catch(() => "unable");
  if (!message && !["off", "home-screen"].includes(now)) return hide();
  const done = () => { try { localStorage.setItem(ASKED, "1"); } catch { /* fine */ } };
  const later = h("button", { type: "button", class: "plain", onclick: () => { done(); hide(); } }, message ? "Done" : "Not now");
  const title = h("h2", { id: "ask-title" }, "Know when Sunday’s list is ready");
  const why = h("p", {}, "Get a notification when every song for the next service has its singer’s key, so you can practise in the right key. You’ll also hear when songs are added or a finished set changes, and you choose what else.");
  if (message) return box.replaceChildren(title, h("p", { role: "status" }, message), now === "on" ? alertSwitches("ask") : "", h("div", { class: "actions" }, later)), (box.hidden = false);
  if (now === "home-screen")
    box.replaceChildren(title, why, h("p", { class: "note" }, "On an iPhone, notifications only work in the installed app: tap Share, then Add to Home Screen, and open Sunday set from its new icon."), h("div", { class: "actions" }, later));
  else
    box.replaceChildren(title, why,
      h("p", { class: "note" }, "You can change this or turn it off at any time at the bottom of the app."),
      h("div", { class: "actions" },
        h("button", { id: "ask-on", type: "button", class: "gold", onclick: async (ev) => {
          ev.target.disabled = true;
          done();
          let ok = false;
          try { ok = await notify.turnOn(); } catch (e) { console.warn(e); }
          drawPhone();
          drawAsk(ok ? "Notifications are on. Choose what this device tells you about:" : "Notifications weren’t allowed. You can allow them later in this device’s settings, then turn them on at the bottom of the app.");
        } }, "Turn on notifications"),
        later));
  box.hidden = false;
}

/** How to install in this computer's browser, which shows no button of its own for it. */
function computerInstall() {
  const ua = navigator.userAgent;
  if (/Firefox\//.test(ua)) return "Firefox can’t install web apps. Open this page in Chrome, Edge or Safari to install it.";
  if (/Edg\//.test(ua)) return "Open the … menu, then Apps, then Install this site as an app.";
  if (/Chrome\//.test(ua)) return "Click the install icon at the right end of the address bar, or open the ⋮ menu, then Cast, save and share, then Install page as app.";
  if (/Macintosh/.test(ua) && /Safari\//.test(ua)) return "In the menu bar, choose File, then Add to Dock. It needs macOS Sonoma or newer.";
  return "Use your browser’s menu to install this page as an app, or add it to your bookmarks.";
}
async function drawPhone(message = "") {
  const box = [];
  const p = (text) => h("p", { class: "note" }, text);
  if (!notify.installed) {
    if (notify.canInstall()) box.push(h("h2", {}, "Install on this device"), h("button", { type: "button", onclick: () => notify.install() }, "Install Sunday set"));
    else if (notify.apple) box.push(h("h2", {}, "Install on this iPhone"), h("ol", { class: "note" }, h("li", {}, "Open this page in Safari."), h("li", {}, "Tap Share, then Add to Home Screen."), h("li", {}, "Open Sunday set from its new icon and sign in there.")));
    else if (/Android/.test(navigator.userAgent)) box.push(h("h2", {}, "Install on this phone"), p("In Chrome, open the menu and tap Install app or Add to Home screen."));
    else box.push(h("h2", {}, "Install on this computer"), p(computerInstall()));
  }
  if (notify.on) {
    const act = (work, done, failed) => async (ev) => {
      ev.target.disabled = true;
      try { drawPhone((await work()) === false ? failed : done); } catch (e) { console.warn(e); drawPhone(failed); }
    };
    const now = await notify.state();
    box.push(h("h2", {}, "Notifications"));
    if (now === "home-screen") box.push(p("On an iPhone, install the app first. Then turn notifications on inside it."));
    if (now === "unable") box.push(p("This browser can’t receive them. Use Safari on iPhone, or Chrome on Android."));
    if (now === "blocked") box.push(p("Notifications are blocked. Allow them for Sunday set in this device’s settings, then reload."));
    if (now === "off") box.push(p("Hear when a set is finished, when it changes afterwards, and when songs are added. You choose which."), h("button", { id: "n-on", type: "button", class: "gold", onclick: act(() => notify.turnOn(), "", "They weren’t turned on. Allow notifications when the phone asks.") }, "Turn on notifications"));
    if (now === "on") {
      box.push(alertSwitches("n"), h("div", { class: "actions" }, h("button", { id: "n-test", type: "button", onclick: act(async () => (await notify.test()).sent === 1, "Sent. It should appear within a few seconds.", "The test didn’t go through. Check the Worker’s settings.") }, "Send me a test"),
        h("button", { id: "n-off", type: "button", class: "plain", onclick: act(() => notify.turnOff(), "", "They couldn’t be turned off. Try again.") }, "Turn off")));
    }
    if (message) box.push(h("p", { class: "note", role: "status" }, message));
  }
  $("phone").replaceChildren(...box);
}
notify.onInstallOffer(() => S.me?.member && drawPhone());
navigator.serviceWorker?.addEventListener("message", (ev) => { if (S.me?.member && /^\d{4}-\d{2}-\d{2}$/.test(ev.data?.day)) choose(ev.data.day); });

/* ---------- signing in ---------- */
const TROUBLE = {
  "auth/invalid-credential": "That email and password don’t match. If you’re new, choose Create account.",
  "auth/email-already-in-use": "There is already an account for that email. Sign in, or reset the password.",
  "auth/weak-password": "Use a longer password.",
  "auth/invalid-email": "That email address isn’t complete.",
  "auth/too-many-requests": "Too many tries. Wait a few minutes.",
  "auth/popup-blocked": "Allow pop-ups for this page, or use an email and password.",
  "auth/network-request-failed": "There’s no connection. Try again.",
};
function signInForm() {
  const email = h("input", { id: "g-email", type: "email", autocomplete: "email", required: true });
  const password = h("input", { id: "g-pass", type: "password", autocomplete: "current-password", minlength: 8, required: true });
  const note = h("p", { class: "note", role: "status" });
  const run = async (work, done = "") => { note.textContent = "One moment…"; try { await work(); note.textContent = done; } catch (e) { note.textContent = TROUBLE[e.code] || "That didn’t work. Try again."; } };
  const form = h("form", { onsubmit: (ev) => { ev.preventDefault(); run(() => store.emailSignIn(email.value.trim(), password.value)); } },
    h("p", { class: "note" }, "Or use an email and password. Choose this if the Google window doesn’t open in the installed iPhone app."),
    h("div", {}, h("label", { for: "g-email" }, "Email"), email), h("div", {}, h("label", { for: "g-pass" }, "Password, 8 characters or more"), password),
    h("div", { class: "actions" }, h("button", {}, "Sign in"), h("button", { type: "button", onclick: () => form.reportValidity() && run(() => store.emailCreate(email.value.trim(), password.value)) }, "Create account"),
      h("button", { type: "button", class: "plain", onclick: () => (email.value.trim() ? run(() => store.resetPassword(email.value.trim()), "If that email has an account, a reset link is on its way.") : email.focus()) }, "Forgot password")), note);
  return form;
}
function confirmEmail(me) {
  const note = h("p", { class: "note", role: "status" });
  const check = async () => { try { if (await store.confirmed()) location.reload(); else note.textContent = "Not confirmed yet. Tap the link in the email first."; } catch { note.textContent = "That didn’t work. Try again."; } };
  gate("Confirm your email", `We sent a link to ${me.email}. Tap it, then come back here. Look in the spam folder too.`, h("div", { class: "stack" },
    h("div", { class: "actions" }, h("button", { type: "button", class: "gold", onclick: check }, "I’ve confirmed it"),
      h("button", { type: "button", class: "plain", onclick: () => store.resendConfirmation().then(() => (note.textContent = "Sent again."), () => (note.textContent = "Wait a few minutes before asking again.")) }, "Send it again"), out()), note));
}

/* ---------- live messages while the app is open ---------- */
// Everything that changes in the shared list shows up here: someone else's keys and song changes,
// and original keys the app finds. Your own changes don't, as you've just made them.
let liveQueue = [];
let liveTimer;
function live(text) {
  liveQueue.push(text);
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    const shown = liveQueue.slice(0, 3).join(" · ");
    toast(liveQueue.length > 3 ? `${shown} · and ${liveQueue.length - 3} more` : shown);
    liveQueue = [];
  }, 400);
}
const byOther = (x) => x.by && x.by !== S.me?.name;
let seenEntries = null; // id → entry, from the last update of the same months
let seenRange = "";
function liveEntries(range, list) {
  const now = new Map(list.map((e) => [e.id, e]));
  if (seenEntries && seenRange === range) {
    const title = (e) => songOf(e).title;
    for (const e of list) {
      const was = seenEntries.get(e.id);
      if (!was) { if (byOther(e)) live(`${e.by} added ${title(e)} to ${dayName(e.date)}`); continue; }
      if (!byOther(e)) continue;
      if (was.singerKey !== e.singerKey) live(e.singerKey ? `${e.singer || e.by} will sing ${title(e)} in ${e.singerKey}` : `${e.by} cleared the key for ${title(e)}`);
      else if (was.order !== e.order) live(`${e.by} changed the song order for ${dayName(e.date)}`);
    }
    for (const [id, was] of seenEntries) if (!now.has(id) && Date.now() - (edited.get(was.date) || 0) > 2000) live(`${title(was)} was removed from ${dayName(was.date)}`);
  }
  seenEntries = now; seenRange = range;
}
let seenSongs = null;
function liveSongs(songs) {
  if (seenSongs) for (const [id, s] of songs) {
    const was = seenSongs.get(id);
    if (!was || !s.originalKey || was.originalKey === s.originalKey) continue;
    if (s.keyState === "checked") { if (byOther(s)) live(`${s.keyBy || s.by} set the original key of ${s.title}: ${s.originalKey}`); }
    else live(`Original key found for ${s.title}: ${s.originalKey}`);
  }
  seenSongs = new Map([...songs].map(([id, s]) => [id, { originalKey: s.originalKey }]));
}

/* ---------- who has the app open ---------- */
// Each open app says so every minute; a line older than 2½ minutes counts as gone.
let presenceTimer;
let stopPresence = () => {};
let presence = [];
function countOnline() {
  const n = presence.filter((p) => !p.away && Date.now() - p.at < 150000).length;
  notify.setOnline(n);
  $("online").textContent = shared && n > 1 ? `\u25cf ${n} online` : "";
  $("online").title = n >= 3 ? "3 or more people are here, so every change is sent to the whole team" : "";
}
function startPresence() {
  stopPresenceNow();
  if (!shared) return;
  const beat = () => { if (!document.hidden) store.putPresence(false).catch(() => {}); };
  beat();
  presenceTimer = setInterval(() => { beat(); countOnline(); }, 60000);
  stopPresence = store.watchPresence((list) => { presence = list; countOnline(); }, () => {}) || (() => {});
}
function stopPresenceNow() { clearInterval(presenceTimer); stopPresence(); stopPresence = () => {}; presence = []; }
document.addEventListener("visibilitychange", () => {
  if (!shared || !S.me?.member) return;
  store.putPresence(document.hidden).catch(() => {});
});

/* ---------- size on phones ---------- */
// The page is drawn smaller or larger by the phone itself (see the script in index.html), so the
// layout, dragging and everything else work as usual. Choosing a size reloads the page.
const SIZES = [0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.2];
function drawSize() {
  const phone = matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 700;
  if (!phone) return;
  let now = 0.85;
  try { now = Number(localStorage.getItem("sunday-set-size")) || 0.85; } catch { /* default */ }
  const i = Math.max(0, SIZES.indexOf(now));
  const pick = (j) => { try { localStorage.setItem("sunday-set-size", String(SIZES[j])); } catch { return; } location.reload(); };
  $("size").replaceChildren("Size on this phone ",
    h("button", { type: "button", "aria-label": "Smaller", disabled: i === 0, onclick: () => pick(i - 1) }, "\u2212"),
    h("strong", {}, `${Math.round(now * 100)}%`),
    h("button", { type: "button", "aria-label": "Larger", disabled: i === SIZES.length - 1, onclick: () => pick(i + 1) }, "+"));
  $("size").hidden = false;
}
drawSize();

/* ---------- newer versions ---------- */
// An installed app can stay open for days. When it comes back to the front, check whether a newer
// version was published (any change to the site changes the page's ETag) and offer to load it.
const published = async () => (await fetch("./", { method: "HEAD", cache: "no-cache" })).headers.get("etag");
let running = null;
published().then((v) => (running = v)).catch(() => {});
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !running) return;
  try {
    const now = await published();
    if (now && now !== running) toast("A new version of the app is ready.", { label: "Update", run: () => location.reload() });
  } catch { /* offline: try again next time */ }
});

/* ---------- start ---------- */
function gate(title, text, button) {
  $("app").hidden = true; $("gate").hidden = false;
  $("gate").replaceChildren(h("h1", {}, title), h("p", {}, text), button || "");
}
const out = () => h("button", { type: "button", class: "plain", onclick: async () => { notify.flush(); await store.putPresence(true).catch(() => {}); if (notify.on) await notify.turnOff().catch(() => {}); store.signOut(); } }, "Sign out");
let stopSongs = () => {};
$("mode").textContent = shared ? "Shared with the worship team." : "Trial mode: songs are saved on this device only, and nobody else can see them yet.";
gate("Sunday set", "Loading…");
store.onUser(async (me) => {
  S.me = me;
  stopSongs(); stopEntries(); stopMost(); stopPresenceNow(); watching = ""; seenEntries = null; seenSongs = null;
  $("who").replaceChildren(...(shared && me ? [me.name, out()] : []));
  if (!me) return gate("Songs for Sunday", "For the Solid Rock worship team. Sign in with the email the SRFM worship team added for you.", h("div", { class: "stack", style: "width:100%;justify-items:start" },
    h("button", { type: "button", class: "gold", onclick: () => store.signIn().catch((e) => { if (!/popup-closed|cancelled/.test(e.code)) toast(TROUBLE[e.code] || "Sign-in didn’t work. Use an email and password instead."); }) }, "Sign in with Google"), signInForm()));
  if (me.unconfirmed) return confirmEmail(me);
  if (me.error) return gate("Not loaded", me.error, out());
  if (!me.member) return gate("Not on the list yet", `Ask the SRFM worship team to add ${me.email}, then reload this page.`, out());
  $("gate").hidden = true; $("app").hidden = false;
  store.lookupKey().then((k) => (S.getSongKey = k)).catch(() => {});
  drawPhone();
  drawAsk();
  startPresence();
  notify.refresh().catch((e) => console.warn(e));
  stopSongs = store.watchSongs((songs) => { songs.forEach(byTheOne); liveSongs(songs); S.songs = songs; if (S.day) draw(); if (S.view === "most") drawMost(); findMissingKeys(); }, lost) || (() => {});
  const asked = location.hash.slice(1);
  choose(/^\d{4}-\d{2}-\d{2}$/.test(asked) && !isNaN(m.fromIso(asked)) ? asked : m.iso(m.sundayOf(new Date())));
  if (asked === "most-sung") openMost();
});
addEventListener("hashchange", () => {
  const d = location.hash.slice(1);
  if (!S.me?.member) return;
  if (d === "most-sung") return S.view === "most" || openMost();
  if (/^\d{4}-\d{2}-\d{2}$/.test(d) && (d !== S.day || S.view !== "set")) choose(d);
});
