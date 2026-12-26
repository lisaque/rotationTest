// Pure helpers: no network, no page. Covered by tests/music.test.mjs.

/* ---------- dates ---------- */
export const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const fromIso = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** The Sunday that closes the Monday-to-Sunday week containing d. A Sunday returns itself. */
export const sundayOf = (d) => addDays(d, (7 - d.getDay()) % 7);
/** Every Monday-to-Sunday week that holds a day of the month: arrays of 7 dates. */
export function monthWeeks(year, month) {
  const weeks = [];
  const end = sundayOf(new Date(year, month + 1, 0));
  for (let sun = sundayOf(new Date(year, month, 1)); sun <= end; sun = addDays(sun, 7))
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(sun, i - 6)));
  return weeks;
}

/* ---------- YouTube links ---------- */
export function youtubeId(input) {
  const text = String(input || "").trim();
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  let id = null;
  if (host === "youtu.be") id = url.pathname.split("/")[1];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const parts = url.pathname.split("/");
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else if (["shorts", "embed", "live", "v"].includes(parts[1])) id = parts[2];
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/* ---------- matching ---------- */
export const words = (s) =>
  String(s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

const NOISE =
  /\b(official|music|lyrics?|video|audio|visuali[sz]er|hd|hq|4k|1080p|with|on screen|full|song|subtitles?|letra|paroles|clip officiel|offizielles)\b/gi;

/** A search phrase from a video title: drops "(Official Video)" style noise, keeps the words that name the song. */
export function searchPhrase(title) {
  const cleaned = String(title || "")
    .replace(/[([{][^)\]}]*[)\]}]/g, (part) => (/(official|lyric|video|audio|visuali|\bhd\b|4k)/i.test(part) ? " " : part))
    .replace(/[|•·~_/\\"“”()[\]{}]+/g, " ")
    .replace(/\s[-–—:]\s/g, " ");
  const stripped = cleaned.replace(NOISE, " ").replace(/\s+/g, " ").trim();
  return stripped || cleaned.replace(/\s+/g, " ").trim();
}

const share = (need, have) => (need.length ? need.filter((w) => have.has(w)).length / need.length : 0);
const base = (s) => String(s || "").replace(/\s*[([].*$/, "").replace(/\s+-\s+.*$/, "") || String(s || "");
// Words that mean "a different recording", so they must agree with the video.
const VERSION = ["live", "acoustic", "instrumental", "karaoke", "remix", "cover", "tribute", "piano", "medley", "reprise", "backing", "originally"];

/** How well a catalogue song fits a video, 0 to 1. */
export function fit(video, song) {
  const have = new Set([...words(video.title), ...words(video.channel)]);
  const title = share(words(base(song.title)), have);
  const artists = String(song.artist || "").split(/,|&| feat\.? | ft\.? | x /i).map(words).filter((a) => a.length);
  const artist = Math.max(0, ...artists.map((a) => share(a, have)));
  let score = title * 0.6 + artist * 0.4;
  const inVideo = new Set(words(video.title));
  const inSong = new Set([...words(song.title), ...words(song.artist), ...words(song.album)]);
  for (const v of VERSION) if (inVideo.has(v) !== inSong.has(v)) score -= v === "live" ? 0.08 : 0.2;
  return Math.max(0, Math.min(1, score));
}

/** Same song by the same artist: used before anything is labelled an exact match. */
export function sameSong(a, b) {
  const ta = words(base(a.title)).join(" ");
  const tb = words(base(b.title)).join(" ");
  if (!ta || ta !== tb) return false;
  const aa = new Set(words(a.artist));
  const ab = words(b.artist);
  const shorter = Math.min(aa.size, ab.length);
  return shorter > 0 && ab.filter((w) => aa.has(w)).length >= shorter;
}
export const sameVersion = (a, b) => {
  const wa = new Set(words(`${a.title} ${a.album || ""}`));
  const wb = new Set(words(`${b.title} ${b.album || ""}`));
  return VERSION.every((v) => wa.has(v) === wb.has(v));
};
export const sameLength = (a, b, tolerance = 3) =>
  Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0 && Math.abs(a - b) <= tolerance;

/* ---------- keys ---------- */
const MAJOR = ["C", "D♭", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const MINOR = ["Cm", "C♯m", "Dm", "E♭m", "Em", "Fm", "F♯m", "Gm", "G♯m", "Am", "B♭m", "Bm"];
export const KEYS = [...MAJOR, ...MINOR];
const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "Abm", "G# minor", "F♯" → one spelling from KEYS, or null if it isn't a key. */
export function parseKey(text) {
  const m = String(text || "").trim().match(/^([A-Ga-g])\s*([#♯b♭]?)\s*(m|min|minor|maj|major)?$/i);
  if (!m) return null;
  const minor = m[3] === "m" || /^min/i.test(m[3] || "");
  const pitch = (STEP[m[1].toUpperCase()] + (/[#♯]/.test(m[2]) ? 1 : /[b♭]/.test(m[2]) ? -1 : 0) + 12) % 12;
  return (minor ? MINOR : MAJOR)[pitch];
}
const pitchOf = (key) => KEYS.indexOf(key) % 12;
export const isMinor = (key) => KEYS.indexOf(key) >= 12;

/** Shortest move in semitones from one key to another (-5 to 6); null if one is major and one minor. */
export function shift(from, to) {
  if (!KEYS.includes(from) || !KEYS.includes(to) || isMinor(from) !== isMinor(to)) return null;
  const up = (pitchOf(to) - pitchOf(from) + 12) % 12;
  return up > 6 ? up - 12 : up;
}
export function shiftText(from, to) {
  const n = shift(from, to);
  if (n === null) return "";
  if (n === 0) return "same key";
  return `${Math.abs(n)} semitone${Math.abs(n) === 1 ? "" : "s"} ${n > 0 ? "up" : "down"}`;
}
/** Three frequencies of the key's home chord, for checking by ear. */
export function homeChord(key) {
  const root = 48 + pitchOf(key);
  return [root, root + (isMinor(key) ? 3 : 4), root + 7, root + 12].map((n) => 440 * 2 ** ((n - 69) / 12));
}

/* ---------- text out ---------- */
export const fileName = (song) =>
  `${song.title}${song.artist ? ` - ${song.artist}` : ""}`.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) + ".txt";
export const lyricsFile = (song, text) => `${song.title}\n${song.artist || ""}\n\n${text.trim()}\n`;

export function setAsText(dateLabel, rows) {
  const lines = rows.map((r, i) => {
    const keys = [r.singerKey && `${r.singer || "Singer"} in ${r.singerKey}`, r.originalKey && `original ${r.originalKey}`].filter(Boolean).join(", ");
    return `${i + 1}. ${r.title}${r.artist ? ` (${r.artist})` : ""}\n${keys || "Key not set yet"}\nhttps://youtu.be/${r.videoId}`;
  });
  return `Songs for ${dateLabel}\n\n${lines.join("\n\n")}`;
}

/* ---------- several videos at once ---------- */
/** Every video linked in a piece of text, in order, without repeats. */
export const videoIds = (text) =>
  [...new Set((String(text || "").match(/(?:https?:\/\/)?(?:[\w-]+\.)*youtu(?:be\.com|\.be)\/[^\s<>"')\]]+/gi) || []).map(youtubeId).filter(Boolean))];
/** The playlist a link points at, or null. Automatic mixes aren't real playlists. */
export function playlistId(input) {
  try {
    const u = new URL(/^https?:\/\//i.test(String(input).trim()) ? String(input).trim() : `https://${String(input).trim()}`);
    if (!/^((www|m|music)\.)?youtube\.com$|^youtu\.be$/i.test(u.hostname)) return null;
    const id = u.searchParams.get("list");
    return id && /^(?!RD)[\w-]{10,64}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}
/** Title and artist as far as the video's title and channel say. sure: the channel confirms who the artist is. */
export function splitTitle(raw, channel = "") {
  const tidy = (s) =>
    s.replace(/[([{][^)\]}]*[)\]}]/g, (p) => (/(official|lyric|video|audio|visuali|\bhd\b|4k)/i.test(p) ? " " : p))
      .replace(/\b(official (music |lyrics? )?(video|audio)|(with )?lyrics?( video)?|music video)\b/gi, " ")
      .replace(/^[\s"“”|–—-]+|[\s"“”|–—-]+$/g, "").replace(/\s+/g, " ");
  const name = String(channel).replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "").trim();
  const parts = String(raw || "").split(/\s+[-–—|]\s+|\s*\|\s*/).map(tidy).filter(Boolean);
  if (parts.length < 2) return { title: parts[0] || "", artist: name, sure: false };
  const own = words(name).join("");
  const at = own ? parts.findIndex((p) => { const w = words(p).join(""); return w && (own.includes(w) || w.includes(own)); }) : -1;
  if (at < 0) return { title: parts[0], artist: parts[1], sure: false };
  return { title: parts.find((_, i) => i !== at), artist: parts[at], sure: true };
}
