// Every notification a person can switch on or off, on each of their devices.
// The ids are also what the app sends to notify/worker.js, which leaves out what a device didn't choose.
export const ALERTS = [
  { id: "ready", main: true, name: "Every song has its singer’s key", hint: "With the full list of songs and keys" },
  { id: "late", main: true, name: "A finished set changes", hint: "A song is removed, a singer’s key changes, or the set is cleared" },
  { id: "songs", main: true, name: "Songs are added" },
  { id: "crowd", main: true, name: "Any change while 3 or more people are in the app", hint: "For example at a rehearsal" },
  { id: "keys", name: "A missing singer’s key is added" },
  { id: "rekeyed", name: "A singer’s key changes", hint: "Also before the set is finished" },
  { id: "original", name: "An original key is added or corrected", hint: "By a person. Keys the app finds by itself don’t count" },
  { id: "lyrics", name: "Missing lyrics are added" },
  { id: "removed", name: "A song is removed", hint: "Also before the set is finished" },
  { id: "order", name: "The song order changes" },
];
export const DEFAULTS = ALERTS.filter((a) => a.main).map((a) => a.id);
/** A stored choice, cleaned up. Nothing stored yet means the defaults; an empty list means everything is off. */
export const chosen = (stored) => (Array.isArray(stored) ? ALERTS.map((a) => a.id).filter((id) => stored.includes(id)) : [...DEFAULTS]);
