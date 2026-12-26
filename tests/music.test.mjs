import test from "node:test";
import assert from "node:assert/strict";
import * as m from "../music.js";

test("a week belongs to the Sunday that ends it", () => {
  assert.equal(m.iso(m.sundayOf(new Date(2026, 11, 26))), "2026-12-27"); // Saturday
  assert.equal(m.iso(m.sundayOf(new Date(2026, 11, 27))), "2026-12-27"); // Sunday itself
  assert.equal(m.iso(m.sundayOf(new Date(2026, 11, 28))), "2027-01-03"); // Monday, over new year
});
test("month view holds every day of the month, Monday first", () => {
  for (const [y, mo] of [[2026, 10], [2026, 11], [2027, 1], [2027, 2], [2027, 9], [2028, 1]]) { // includes both clock changes and a leap year
    const w = m.monthWeeks(y, mo);
    assert.ok(w.every((x) => x.length === 7 && x[0].getDay() === 1 && x[6].getDay() === 0));
    const days = w.flat().filter((d) => d.getMonth() === mo).map((d) => d.getDate());
    assert.deepEqual(days, Array.from({ length: new Date(y, mo + 1, 0).getDate() }, (_, i) => i + 1));
  }
  assert.equal(m.iso(m.monthWeeks(2026, 11).at(-1)[3]), "2026-12-31"); // New Year's Eve is in December's view
});
test("YouTube links in every common form", () => {
  const id = "dQw4w9WgXcQ";
  for (const u of [`https://www.youtube.com/watch?v=${id}&t=30s`, `https://youtu.be/${id}?si=abc`, `m.youtube.com/watch?list=x&v=${id}`,
    `https://music.youtube.com/watch?v=${id}`, `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/live/${id}?feature=share`])
    assert.equal(m.youtubeId(u), id, u);
  for (const u of ["", "hello", "https://vimeo.com/123", "https://youtube.com/watch?v=short", `https://evil.com/watch?v=${id}`, `https://youtube.com.evil.com/watch?v=${id}`])
    assert.equal(m.youtubeId(u), null, u);
});
test("search phrase drops video noise and keeps the song", () => {
  assert.equal(m.searchPhrase("SINACH - WAY MAKER (Official Music Video)"), "SINACH WAY MAKER");
  assert.equal(m.searchPhrase("Goodness of God (Live) | Bethel Music [Lyrics]"), "Goodness of God Live Bethel");
  assert.equal(m.searchPhrase("Official Video"), "Official Video");
});
test("the right artist and version rank first", () => {
  const video = { title: "Way Maker - Sinach (Official Video)", channel: "SinachVEVO" };
  const right = m.fit(video, { title: "Way Maker", artist: "Sinach", album: "Way Maker" });
  assert.ok(right > 0.95);
  assert.ok(right > m.fit(video, { title: "Way Maker", artist: "Leeland", album: "Better Word" }) + 0.3);
  assert.ok(right > m.fit(video, { title: "Way Maker (Karaoke Version)", artist: "Sinach Tribute", album: "" }) + 0.3);
  const live = { title: "Goodness of God (Live) - Bethel Music", channel: "Bethel Music" };
  assert.ok(m.fit(live, { title: "Goodness of God (Live)", artist: "Bethel Music" }) > m.fit(live, { title: "Goodness of God", artist: "Bethel Music" }));
});
test("exact means same song, artist, version and length", () => {
  const a = { title: "Way Maker (Live)", artist: "Sinach" };
  assert.ok(m.sameSong(a, { title: "Way Maker", artist: "Sinach feat. Someone" }));
  assert.ok(!m.sameSong(a, { title: "Way Maker", artist: "Leeland" }));
  assert.ok(!m.sameSong({ title: "Holy", artist: "X" }, { title: "Holy Forever", artist: "X" }));
  assert.ok(!m.sameVersion(a, { title: "Way Maker" }));
  assert.ok(m.sameLength(300, 302.4) && !m.sameLength(300, 320) && !m.sameLength(300, undefined));
});
test("every key is named by its 1", () => {
  assert.equal(m.parseKey("Am"), "C"); assert.equal(m.parseKey("E minor"), "G"); assert.equal(m.parseKey("G#m"), "B"); assert.equal(m.parseKey("Abm"), "B");
  assert.equal(m.parseKey("Bbm"), "D♭"); assert.equal(m.parseKey("Gb"), "F♯"); assert.equal(m.parseKey("Cb"), "B"); assert.equal(m.parseKey("A♭ major"), "A♭");
  for (const x of ["", "H", "unknown", null, "12"]) assert.equal(m.parseKey(x), null);
  for (const k of m.KEYS) assert.equal(m.parseKey(m.sixOf(k)), k);
});
test("transposition takes the short way round, and steps wrap", () => {
  assert.equal(m.shift("E", "G"), 3); assert.equal(m.shift("G", "E"), -3); assert.equal(m.shift("B", "C"), 1); assert.equal(m.shift("C", "F♯"), 6);
  assert.equal(m.shiftText("A", "A♭"), "1 semitone down"); assert.equal(m.shiftText("D", "D"), "same key"); assert.equal(m.shift("", "C"), null);
  assert.equal(m.moved("B", 1), "C"); assert.equal(m.moved("C", -1), "B");
});
test("the 1 chord of C is C, E and G", () => {
  const [c, e, g] = m.homeChord("C");
  assert.ok(Math.abs(c - 130.81) < 0.01 && Math.abs(e - 164.81) < 0.01 && Math.abs(g - 196) < 0.01);
});
test("a key is only set when the sources support it", () => {
  assert.deepEqual(m.settle([{ key: "G", clear: false }, { key: "G", clear: true, published: true }]), { key: "G", state: "agreed" });
  assert.equal(m.settle([{ key: "G", clear: true }, { key: "G", clear: true }]).state, "listed"); // two clips of one recording
  assert.deepEqual(m.settle([{ key: "G", clear: true }]), { key: "G", state: "listed" });
  for (const s of [[], [{ key: "G", clear: false }], [{ key: "G", clear: true }, { key: "D", clear: true }]]) assert.equal(m.settle(s).key, null);
});
test("file names are safe and text exports are complete", () => {
  assert.equal(m.fileName({ title: "Who/What?", artist: "A:B" }), "Who What - A B.txt");
  assert.equal(m.lyricsFile({ title: "T", artist: "A" }, " line \n"), "T\nA\n\nline\n");
  const t = m.setAsText("Sunday 27 December", [{ title: "T", artist: "A", videoId: "dQw4w9WgXcQ", originalKey: "E", singer: "Ada", singerKey: "G" }, { title: "U", videoId: "x" }]);
  assert.match(t, /1\. T \(A\)\nAda in G, original E\nhttps:\/\/youtu\.be\/dQw4w9WgXcQ/); assert.match(t, /2\. U\nKey not set yet/);
});
test("several links in one paste", () => {
  assert.deepEqual(m.videoIds("a https://youtu.be/aaaaaaaaaaa?si=1 b\nwww.youtube.com/watch?v=bbbbbbbbbbb&list=PL1, https://youtu.be/aaaaaaaaaaa vimeo.com/1"), ["aaaaaaaaaaa", "bbbbbbbbbbb"]);
  assert.deepEqual(m.videoIds("nothing"), []);
});
test("playlist links, but not automatic mixes", () => {
  assert.equal(m.playlistId("https://www.youtube.com/playlist?list=PLabcdef12345&si=x"), "PLabcdef12345");
  assert.equal(m.playlistId("https://www.youtube.com/watch?v=aaaaaaaaaaa&list=RDaaaaaaaaaaa"), null);
  assert.equal(m.playlistId("https://evil.com/playlist?list=PLabcdef12345"), null);
});
test("title and artist in either order, confirmed by the channel", () => {
  assert.deepEqual(m.splitTitle("Way Maker - Sinach (Official Video)", "SinachVEVO"), { title: "Way Maker", artist: "Sinach", sure: true });
  assert.deepEqual(m.splitTitle("SINACH | Way Maker [Lyrics]", "Sinach"), { title: "Way Maker", artist: "SINACH", sure: true });
  assert.deepEqual(m.splitTitle("Goodness of God (Live)", "Bethel Music - Topic"), { title: "Goodness of God (Live)", artist: "Bethel Music", sure: false });
  assert.equal(m.splitTitle("One Thing - Another Thing", "Some Uploader").sure, false);
  assert.deepEqual(m.splitTitle("", ""), { title: "", artist: "", sure: false });
});
test("songs sung most often, counted once per day", () => {
  const e = (videoId, date) => ({ videoId, date });
  const list = [e("a", "2026-10-04"), e("a", "2026-11-01"), e("a", "2026-11-01"), e("b", "2026-12-06"), e("b", "2026-12-13"),
    e("c", "2026-12-20"), e("a", "2026-06-07"), e("d", "2027-01-03")];
  const got = m.mostSung(list, "2026-09-27", "2026-12-26");
  assert.deepEqual(got.map((r) => [r.videoId, r.times, r.last]), [["b", 2, "2026-12-13"], ["a", 2, "2026-11-01"], ["c", 1, "2026-12-20"]]);
  assert.deepEqual(got[1].dates, ["2026-10-04", "2026-11-01"]);
  assert.deepEqual(m.mostSung([], "2026-01-01", "2026-12-31"), []);
});
test("a confirmed key carries over to another video of the same song", () => {
  const songs = [
    { videoId: "aaaaaaaaaaa", title: "Way Maker", artist: "Sinach", originalKey: "E", keyState: "checked" },
    { videoId: "bbbbbbbbbbb", title: "Way Maker (Live)", artist: "Sinach", originalKey: "D", keyState: "checked" },
    { videoId: "ccccccccccc", title: "Goodness of God", artist: "Bethel Music", originalKey: "A♭", keyState: "listed" },
  ];
  assert.equal(m.knownKey(songs, { title: "Way Maker", artist: "Sinach" }, "zzzzzzzzzzz")?.originalKey, "E");
  assert.equal(m.knownKey(songs, { title: "Way Maker (Live)", artist: "Sinach" }, "zzzzzzzzzzz")?.originalKey, "D");
  assert.equal(m.knownKey(songs, { title: "Goodness of God", artist: "Bethel Music" }, "zzzzzzzzzzz"), null, "only checked keys");
  assert.equal(m.knownKey(songs, { title: "Way Maker", artist: "Sinach" }, "aaaaaaaaaaa"), null, "not from itself");
  assert.equal(m.knownKey(songs, { title: "Way Maker", artist: "Someone Else" }, "zzzzzzzzzzz"), null);
});
