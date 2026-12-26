// Everything the app asks the outside world. Nothing here guesses: each result says
// whether it is an exact match, and callers show anything else as "check this".
import { country } from "./config.js";
import { fit, parseKey, sameLength, sameSong, sameVersion, searchPhrase, splitTitle } from "./music.js";
import { videoData } from "./youtube.js";
import { RATE } from "./keyfinder.js";

const TIMEOUT = 9000;

async function getJson(url, options = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
  return res.json();
}

// Apple's and Deezer's public catalogues answer browsers through a callback script.
let calls = 0;
function getByCallback(url) {
  return new Promise((resolve, reject) => {
    const name = `__set${Date.now()}_${calls++}`;
    const script = document.createElement("script");
    const finish = (fn, value) => {
      clearTimeout(timer);
      script.remove();
      window[name] = () => {}; // a late answer lands here harmlessly
      fn(value);
    };
    const fail = () => finish(reject, new Error(`${new URL(url).hostname} did not answer`));
    const timer = setTimeout(fail, TIMEOUT);
    window[name] = (data) => finish(resolve, data);
    script.onerror = fail;
    script.src = `${url}&callback=${name}`;
    document.head.append(script);
  });
}

/** Title and channel of a video, straight from YouTube, with a public mirror as backup. */
export async function video(id) {
  const page = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
  for (const url of [`https://www.youtube.com/oembed?format=json&url=${page}`, `https://noembed.com/embed?url=${page}`]) {
    try {
      const d = await getJson(url);
      if (d?.title) return { title: d.title, channel: d.author_name || "" };
    } catch { /* try the next one */ }
  }
  return videoData(id).catch(() => null);
}

/** Names the song in a video without asking anyone.
 *  sure: a released recording, or the channel itself, confirms title and artist.
 *  Otherwise the names are read from the video's title and the app asks the team to check them. */
export async function identify(about) {
  let found = [];
  try { found = await recordings(about); } catch { /* the video's own title still names it */ }
  const [best] = found;
  const rival = found.find((r) => !sameSong(best, r));
  if (best && best.score >= 0.88 && (!rival || best.score - rival.score >= 0.1)) return { ...best, sure: true };
  const { title, artist, sure } = splitTitle(about.title, about.channel);
  return { title: title || about.title, artist, album: "", seconds: 0, art: "", apple: "", sure };
}

/** Released recordings that could be the song in the video, best first. */
export async function recordings(about, phrase = searchPhrase(about.title)) {
  const ask = (term) =>
    getByCallback(`https://itunes.apple.com/search?media=music&entity=song&limit=25&country=${country}&term=${encodeURIComponent(term)}`);
  let found = (await ask(phrase)).results || [];
  if (!found.length && phrase.includes(" ")) found = (await ask(`${phrase} ${about.channel || ""}`.trim())).results || [];
  const seen = new Set();
  return found
    .filter((r) => r.trackName && r.artistName)
    .map((r) => ({
      title: r.trackName, artist: r.artistName, album: r.collectionName || "",
      seconds: Math.round((r.trackTimeMillis || 0) / 1000), art: r.artworkUrl100 || "", apple: r.trackViewUrl || "",
    }))
    .map((r) => ({ ...r, score: fit(about, r) }))
    .sort((a, b) => b.score - a.score)
    .filter((r) => {
      const id = `${r.title}|${r.artist}|${r.seconds}`.toLowerCase();
      return !seen.has(id) && seen.add(id);
    })
    .slice(0, 6);
}

const asLyrics = (r) => ({ id: r.id, title: r.trackName, artist: r.artistName, album: r.albumName || "", seconds: r.duration, text: r.plainLyrics || "" });

/** { best, exact, others }: exact only when title, artist, version and length all agree. */
export async function lyrics(song) {
  const isExact = (l) => sameSong(song, l) && sameVersion(song, l) && sameLength(song.seconds, l.seconds);
  const q = new URLSearchParams({ track_name: song.title, artist_name: song.artist || "" });
  if (song.artist && song.seconds) {
    const direct = await getJson(`https://lrclib.net/api/get?${q}&album_name=${encodeURIComponent(song.album || "")}&duration=${song.seconds}`);
    if (direct?.plainLyrics && isExact(asLyrics(direct))) return { best: asLyrics(direct), exact: true, others: [] };
  }
  const list = ((await getJson(`https://lrclib.net/api/search?${q}`)) || []).filter((r) => r.plainLyrics).map(asLyrics);
  const rank = (l) => (sameSong(song, l) ? 4 : 0) + (sameVersion(song, l) ? 2 : 0) + (sameLength(song.seconds, l.seconds) ? 1 : 0);
  const sorted = list.map((l) => ({ l, r: rank(l) })).sort((a, b) => b.r - a.r).map((x) => x.l);
  const best = sorted[0] || null;
  return { best, exact: !!best && isExact(best), others: sorted.slice(1, 8) };
}
export async function lyricsById(id) {
  const r = await getJson(`https://lrclib.net/api/get/${Number(id)}`);
  return r ? asLyrics(r) : null;
}

/** The same recording on Deezer as { link, preview }, or null. */
export async function deezer(song) {
  if (!song.artist || !song.seconds) return null;
  const q = `artist:"${song.artist.replace(/"/g, "")}" track:"${song.title.replace(/"/g, "")}"`;
  const d = await getByCallback(`https://api.deezer.com/search/track?output=jsonp&limit=15&q=${encodeURIComponent(q)}`);
  const hit = (d.data || []).find((t) => {
    const other = { title: t.title, artist: t.artist?.name, album: t.album?.title };
    return sameSong(song, other) && sameVersion(song, other) && sameLength(song.seconds, t.duration);
  });
  return hit ? { link: hit.link, preview: hit.preview || "" } : null;
}
/** Apple's 30-second clip of exactly the recording this song was matched to, or "". */
async function applePreview(song) {
  const id = song.links?.apple?.match(/[?&]i=(\d+)/)?.[1];
  if (!id) return "";
  const d = await getByCallback(`https://itunes.apple.com/lookup?id=${id}&country=${country}`);
  return d.results?.[0]?.previewUrl || "";
}

/** A clip as one channel at `rate` samples per second. */
async function decode(url, rate) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`clip answered ${res.status}`);
  const data = await res.arrayBuffer();
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const sound = await new Offline(1, rate, rate).decodeAudioData(data); // also converts to the rate
  const mono = new Float32Array(sound.length);
  for (let c = 0; c < sound.numberOfChannels; c++) sound.getChannelData(c).forEach((v, i) => (mono[i] += v / sound.numberOfChannels));
  return mono;
}
/** The 30-second clip of this song's recording, from Apple or else Deezer, as one channel at `rate`. null if there is none. */
export async function clip(song, rate) {
  for (const getUrl of [() => applePreview(song), async () => (await deezer(song))?.preview]) {
    try {
      const url = await getUrl();
      if (url) return await decode(url, rate);
    } catch (e) { console.warn(e); }
  }
  return null;
}

/** Listens to a clip and works out its key. The sound is only held in memory while that happens. */
async function hear(url) {
  const mono = await decode(url, RATE);
  return new Promise((resolve, reject) => {
    const worker = new Worker("keyworker.js", { type: "module" });
    const end = (fn, v) => { clearTimeout(timer); worker.terminate(); fn(v); };
    const timer = setTimeout(() => end(reject, new Error("took too long")), 30000);
    worker.onmessage = (ev) => end(resolve, ev.data);
    worker.onerror = () => end(reject, new Error("key finder failed"));
    worker.postMessage(mono, [mono.buffer]);
  });
}

/** Everything that says something about the song's key: what is heard in its clips, and what is published.
 *  Throws only if there was a source but none could be read. */
export async function keySources(song, apiKey) {
  const found = [];
  let asked = 0;
  let failed = 0;
  const attempt = async (work) => {
    try { const r = await work(); if (r !== undefined) asked++; return r; } catch (e) { console.warn(e); asked++; failed++; return null; }
  };
  const listen = async (from, getUrl) => {
    const url = await attempt(async () => (await getUrl()) || undefined);
    if (!url) return;
    asked--;
    const r = await attempt(() => hear(url));
    if (r) found.push({ from, key: r.key, clear: r.clear, minor: r.minor });
  };
  await Promise.all([
    listen("Heard in Apple’s clip", () => applePreview(song)),
    listen("Heard in Deezer’s clip", async () => (await deezer(song))?.preview),
    attempt(async () => {
      const k = await listedKey(song, apiKey);
      if (!k) return undefined;
      found.push({ from: "Published on GetSongBPM", published: true, key: k.key, clear: true, minor: k.minor, url: k.url });
      return k;
    }),
  ]);
  if (!found.length && failed && failed === asked) throw new Error("no key source could be read");
  return found;
}

/** The published key listed on GetSongBPM, or null. Needs the free API key in settings/lookup. */
export async function listedKey(song, apiKey) {
  if (!apiKey || !song.artist) return null;
  const lookup = encodeURIComponent(`song:${song.title.replace(/\s*[([].*$/, "")} artist:${song.artist}`);
  const d = await getJson(`https://api.getsong.co/search/?api_key=${encodeURIComponent(apiKey)}&type=both&limit=10&lookup=${lookup}`);
  const hit = (Array.isArray(d?.search) ? d.search : []).find((s) => sameSong(song, { title: s.title, artist: s.artist?.name }) && parseKey(s.key_of));
  return hit ? { key: parseKey(hit.key_of), minor: /m(in|inor)?$/.test(hit.key_of.trim()), url: hit.uri || "https://getsongbpm.com" } : null;
}

/* ---------- streaming services ---------- */
const term = (song) => encodeURIComponent(`${song.artist || ""} ${song.title}`.trim());
export const SERVICES = [
  { id: "spotify", name: "Spotify", hosts: ["open.spotify.com", "spotify.link"], search: (s) => `https://open.spotify.com/search/${term(s)}` },
  { id: "apple", name: "Apple Music", hosts: ["music.apple.com", "itunes.apple.com"], search: (s) => `https://music.apple.com/${country.toLowerCase()}/search?term=${term(s)}` },
  { id: "deezer", name: "Deezer", hosts: ["www.deezer.com", "deezer.com", "link.deezer.com"], search: (s) => `https://www.deezer.com/search/${term(s)}` },
  { id: "tidal", name: "Tidal", hosts: ["tidal.com", "listen.tidal.com", "www.tidal.com"], search: (s) => `https://tidal.com/search?q=${term(s)}` },
];
/** Which service a pasted link belongs to, or null if it isn't one of ours. */
export function serviceOf(link) {
  try {
    const u = new URL(String(link).trim());
    return u.protocol === "https:" ? SERVICES.find((s) => s.hosts.includes(u.hostname))?.id || null : null;
  } catch {
    return null;
  }
}
