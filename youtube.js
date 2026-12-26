// YouTube's own embedded player, used off screen to read a playlist or, as a last resort, a title.
// It needs no key. It is only loaded when one of those is asked for.
let api;
const load = () =>
  (api ||= new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => { api = null; reject(new Error("YouTube did not answer")); };
    document.head.append(s);
    setTimeout(() => { if (!window.YT?.Player) { api = null; reject(new Error("YouTube did not answer")); } }, 10000);
  }));

/** Opens a hidden player and waits until read(player) returns something. */
async function ask(options, read) {
  const YT = await load();
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  box.style.cssText = "position:fixed;left:-400px;top:0;width:200px;height:200px";
  const spot = document.createElement("div");
  box.append(spot);
  document.body.append(box);
  let player;
  let poll;
  try {
    return await new Promise((resolve) => {
      const end = Date.now() + 10000;
      player = new YT.Player(spot, { width: 200, height: 200, host: "https://www.youtube-nocookie.com", ...options });
      poll = setInterval(() => {
        let value = null;
        try { value = read(player); } catch { /* not ready yet */ }
        if (value || Date.now() > end) resolve(value || null);
      }, 150);
    });
  } finally {
    clearInterval(poll);
    try { player?.destroy(); } catch { /* already gone */ }
    box.remove();
  }
}
/** Video ids of a public or unlisted playlist, in order. YouTube hands over 200 at most. */
export const playlistVideos = async (list) =>
  (await ask({ playerVars: { listType: "playlist", list } }, (p) => { const ids = p.getPlaylist?.(); return ids?.length ? [...ids] : null; })) || [];
export const videoData = (id) =>
  ask({ videoId: id }, (p) => { const d = p.getVideoData?.(); return d?.title ? { title: d.title, channel: d.author || "" } : null; });
