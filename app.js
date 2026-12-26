import * as m from "./music.js";
import * as look from "./lookup.js";
import { shared, store } from "./store.js";
import { playlistVideos } from "./youtube.js";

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
  history.replaceState(null, "", `#${S.day}`);
  const d = m.fromIso(S.day);
  const weeks = m.monthWeeks(d.getFullYear(), d.getMonth());
  const from = m.iso(weeks[0][0]);
  const to = m.iso(weeks.at(-1)[6]);
  if (watching !== from + to) {
    watching = from + to;
    stopEntries();
    S.entries = []; S.loaded = false;
    stopEntries = store.watchEntries(from, to, (list) => { S.entries = list; S.loaded = true; draw(); }, lost) || (() => {});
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
  if (S.songs.has(id)) { say(""); return addEntry(id); }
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
  await addEntry(id, day);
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
      p.rows = rows.map((r) => ({ ...r, there: there.has(r.id), known: S.songs.has(r.id), on: rows.length <= 10 && !there.has(r.id) }));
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
  let added = 0;
  // One after another: the free catalogues allow only so many questions a minute.
  for (const [i, r] of chosen.entries()) {
    say(`Adding ${i + 1} of ${chosen.length}…`);
    const fresh = !S.songs.has(r.id);
    if (fresh) {
      const info = r.name ? { title: r.name, channel: r.channel } : await look.video(r.id);
      if (!info) continue;
      if (!(await saveNew(r.id, info))) break;
    }
    if (!(await save(() => store.putEntry(store.newId(), { date: p.day, videoId: r.id, order: ++order, singer: "", singerKey: null })))) break;
    added++;
    if (fresh) await Promise.all(["lyrics", "links", "key"].map((part) => find(r.id, part)));
  }
  const missing = chosen.length - added;
  say(missing ? `Added ${added}. ${missing} couldn’t be added; try ${missing === 1 ? "it" : "them"} again one by one.` : "", !!missing);
  if (added) toast(`Added ${added} song${added === 1 ? "" : "s"}`);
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
  if (old?.keyState !== "checked") Object.assign(more, { originalKey: null, keyState: null, keyBy: null, keyUrl: null });
  if (!(await keepSong(p.id, r, more))) return;
  S.pick = null; drawPick(); say("");
  delete S.versions[p.id];
  if (!p.change) await addEntry(p.id, p.day);
  for (const part of ["lyrics", "links", "key"]) if (part !== "lyrics" || !more.lyrics) find(p.id, part);
}
async function addEntry(videoId, day = S.day) {
  const id = store.newId();
  const order = Math.max(0, ...ofDay(day).map((e) => e.order)) + 1;
  if (day === S.day) S.open = id;
  await save(() => store.putEntry(id, { date: day, videoId, order, singer: "", singerKey: null }));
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
      const link = await look.deezer(song);
      if (link) await store.putSong(id, { title: song.title, links: { deezer: link } });
    }
    if (part === "key" && !song.originalKey) {
      const k = await look.listedKey(song, S.getSongKey);
      if (k && !S.songs.get(id)?.originalKey) await store.putSong(id, { title: song.title, originalKey: k.key, keyState: "listed", keyUrl: k.url, keyBy: null });
    }
  } catch (e) {
    console.warn(part, e);
    flag(S.failed, id, part, { lyrics: "The lyrics service didn’t answer.", links: "Deezer didn’t answer.", key: "GetSongBPM didn’t answer." }[part]);
  }
  flag(S.busy, id, part, false); draw();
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
  return h("li", {},
    h("button", { id: `row-${e.id}`, type: "button", class: "row", "aria-expanded": String(open), onclick: () => { S.open = open ? null : e.id; S.editing = null; draw(); } },
      h("span", { class: "n" }, String(i + 1)),
      h("img", { src: thumb(e.videoId), alt: "", loading: "lazy" }),
      h("span", { class: "name" }, h("b", {}, song.title), h("span", {}, song.artist || "Artist not known"), song.named === "check" ? h("span", { class: "check" }, "Check the name") : ""),
      h("span", { class: "keys" },
        h("span", {}, h("small", {}, song.keyState === "listed" ? "Original?" : "Original"), song.originalKey ? h("strong", {}, song.originalKey) : h("em", {}, waiting ? "…" : "not set")),
        h("span", { class: `sung${e.singerKey ? " has" : ""}` }, h("small", {}, e.singer || "Singer"), e.singerKey ? h("strong", {}, e.singerKey) : h("em", {}, "not set")))),
    open ? detail(e, song) : "");
}

const keyOptions = (value, mode) => [
  h("option", { value: "" }, "Not set"),
  ...(mode === "minor" ? [] : [h("optgroup", { label: "Major" }, m.KEYS.filter((k) => !m.isMinor(k)).map((k) => h("option", { value: k }, k)))]),
  ...(mode === "major" ? [] : [h("optgroup", { label: "Minor" }, m.KEYS.filter(m.isMinor).map((k) => h("option", { value: k }, k)))]),
];
function keySelect(id, label, value, onpick, mode) {
  const el = h("select", { id, "aria-label": label, onchange: (ev) => onpick(ev.target.value || null) }, keyOptions(value, mode));
  el.value = value || "";
  return el;
}
let audio;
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
  const setOriginal = (key) => put({ originalKey: key, keyState: key ? "checked" : null, keyBy: key ? S.me.name || null : null, keyUrl: null });
  const setSinger = (singer, singerKey) => {
    save(() => store.putEntry(e.id, { singer, singerKey }));
    if (singer && singerKey) put({ lastKeys: { [singer]: singerKey } });
  };
  const mode = song.originalKey ? (m.isMinor(song.originalKey) ? "minor" : "major") : null;
  const failed = S.failed[id] || {};
  const busy = S.busy[id] || {};
  const retry = (part) => (failed[part] ? h("p", { class: "bad" }, `${failed[part]} `, h("button", { type: "button", class: "plain", onclick: () => { find(id, part); } }, "Try again")) : "");
  const keyNote = busy.key ? "Looking for the listed key…"
    : song.keyState === "listed" ? "Listed for the released recording, not checked yet. Play the chord against the video before you confirm it."
    : song.keyState === "checked" ? (song.keyBy ? `Checked by ${song.keyBy}.` : "Checked by the team.")
    : "Play the video, find the chord that feels like home, and set it here.";
  const last = Object.entries(song.lastKeys || {}).filter(([name, k]) => k && name !== e.singer);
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
        song.keyState === "listed" ? h("button", { id: `oc-${e.id}`, type: "button", class: "gold", onclick: () => setOriginal(song.originalKey) }, `Confirm ${song.originalKey}`) : "",
        h("p", { class: "note" }, keyNote, song.keyUrl ? [" ", h("a", { href: song.keyUrl, target: "_blank", rel: "noopener" }, "See the listing")] : ""),
        retry("key")),
      h("div", {}, h("h3", {}, "Singer and key that day"),
        h("input", { id: `si-${e.id}`, "aria-label": "Singer", placeholder: "Singer’s name", value: e.singer || "", list: "singers", maxlength: 60, autocomplete: "off",
          onchange: (ev) => { const name = ev.target.value.trim(); setSinger(name, e.singerKey || song.lastKeys?.[name] || null); } }),
        h("div", { class: "pair" }, keySelect(`sk-${e.id}`, "Singer’s key", e.singerKey, (k) => setSinger(e.singer || "", k), e.singerKey && mode && m.isMinor(e.singerKey) !== (mode === "minor") ? null : mode),
          h("button", { id: `sp-${e.id}`, type: "button", disabled: !e.singerKey, onclick: () => play(e.singerKey) }, "Play chord")),
        move ? h("p", { class: "note" }, move) : "",
        last.length ? h("p", { class: "note" }, `Sung before: ${last.map(([n, k]) => `${n} in ${k}`).join(", ")}.`) : "",
        h("datalist", { id: "singers" }, singers().map((n) => h("option", { value: n }))))),
    lyricsBlock(e, song, put, busy, retry),
    linksBlock(e, song, put, retry),
    h("div", { class: "actions" }, moves(e), h("button", { id: `rm-${e.id}`, type: "button", class: "plain bad", onclick: () => remove(e, song) }, "Remove from this day")));
}
function shift(song, e) {
  if (!song.originalKey || !e.singerKey) return "";
  const text = m.shiftText(song.originalKey, e.singerKey);
  if (!text) return `${song.originalKey} and ${e.singerKey} are not both major or both minor. Check them.`;
  return text === "same key" ? "Same as the original." : `${text[0].toUpperCase()}${text.slice(1)}, from ${song.originalKey} to ${e.singerKey}.`;
}
const singers = () => [...new Set([...S.songs.values()].flatMap((s) => Object.keys(s.lastKeys || {})).concat(S.entries.map((e) => e.singer).filter(Boolean)))].sort();

function lyricsBlock(e, song, put, busy, retry) {
  const l = song.lyrics;
  const text = lyricsText(song);
  const versions = (S.versions[e.videoId] || []).filter((v) => v.id !== l?.id || l?.text);
  const edit = () => { S.editing = e.id; draw(); $(`ed-${e.id}`)?.focus(); };
  const head = h("h3", {}, "Lyrics");
  if (S.editing === e.id) {
    const box = h("textarea", { id: `ed-${e.id}`, "aria-label": "Lyrics", value: text || "", spellcheck: "false" });
    const done = async (keep) => {
      const value = box.value.trim();
      if (keep && value && !(await put({ lyrics: { ...(l && l.id ? l : { id: null, title: song.title, artist: song.artist, album: null, seconds: null }), state: "team", text: value, by: S.me.name || null } }))) return;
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
      busy.lyrics || versions.length || l?.state === "exact" || retry("lyrics") ? "" : h("button", { id: `lf-${e.id}`, type: "button", class: "plain", onclick: () => find(e.videoId, "lyrics") }, "Search again")),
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

function moves(e) {
  const rows = ofDay();
  const i = rows.findIndex((x) => x.id === e.id);
  const swap = (j) => {
    const ids = rows.map((x) => x.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    save(() => store.reorder(ids.map((id, n) => [id, n + 1])));
  };
  return [
    h("button", { id: `up-${e.id}`, type: "button", disabled: i <= 0, onclick: () => swap(i - 1) }, "Move up"),
    h("button", { id: `dn-${e.id}`, type: "button", disabled: i >= rows.length - 1, onclick: () => swap(i + 1) }, "Move down"),
  ];
}
async function remove(e, song) {
  const { id, date, videoId, order, singer, singerKey } = e;
  if (await save(() => store.removeEntry(id)))
    toast(`Removed ${song.title}`, { label: "Undo", run: () => save(() => store.putEntry(id, { date, videoId, order, singer: singer || "", singerKey: singerKey || null })) });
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
  $("share").replaceChildren(
    h("button", { id: "copy-set", type: "button", onclick: () => copy(text(), "Set copied") }, "Copy the set"),
    h("a", { href: `https://wa.me/?text=${encodeURIComponent(text())}`, target: "_blank", rel: "noopener" }, "Send to WhatsApp"));
}

/* ---------- start ---------- */
function gate(title, text, button) {
  $("app").hidden = true; $("gate").hidden = false;
  $("gate").replaceChildren(h("h1", {}, title), h("p", {}, text), button || "");
}
const out = () => h("button", { type: "button", class: "plain", onclick: () => store.signOut() }, "Sign out");
let stopSongs = () => {};
$("mode").textContent = shared ? "Shared with the worship team." : "Trial mode: songs are saved on this device only, and nobody else can see them yet.";
gate("Sunday set", "Loading…");
store.onUser(async (me) => {
  S.me = me;
  stopSongs(); stopEntries(); watching = "";
  $("who").replaceChildren(...(shared && me ? [me.name, out()] : []));
  if (!me) return gate("Songs for Sunday", "For the Solid Rock worship team. Sign in with the Google account your team lead added.",
    h("button", { type: "button", class: "gold", onclick: () => store.signIn().catch((e) => { if (!/popup-closed|cancelled/.test(e.code)) toast("Sign-in didn’t work. Allow pop-ups for this page and try again."); }) }, "Sign in with Google"));
  if (me.error) return gate("Not loaded", me.error, out());
  if (!me.member) return gate("Not on the list yet", `Ask your team lead to add ${me.email}, then reload this page.`, out());
  $("gate").hidden = true; $("app").hidden = false;
  store.lookupKey().then((k) => (S.getSongKey = k)).catch(() => {});
  stopSongs = store.watchSongs((songs) => { S.songs = songs; if (S.day) draw(); }, lost) || (() => {});
  const asked = location.hash.slice(1);
  choose(/^\d{4}-\d{2}-\d{2}$/.test(asked) && !isNaN(m.fromIso(asked)) ? asked : m.iso(m.sundayOf(new Date())));
});
addEventListener("hashchange", () => { const d = location.hash.slice(1); if (S.me?.member && /^\d{4}-\d{2}-\d{2}$/.test(d) && d !== S.day) choose(d); });
