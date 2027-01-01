// One UTC clock for the whole universe. The window is [22:00, 08:00).
const hour = 3600000;
const day = 24 * hour;
const dawn = 8 * hour;
const dusk = 22 * hour;

export function isNight(at: number) {
  const utcHour = new Date(at).getUTCHours();
  return utcHour >= 22 || utcHour < 8;
}

// Spend only active milliseconds. A tick exactly at dusk is due at dawn.
// Neutral colonies use ordinary elapsed time even during the night.
export function advanceSiege(from: number, elapsed: number, colonizing = false) {
  if (colonizing) return from + elapsed;
  let midnight = Math.floor(from / day) * day;
  if (from >= midnight + dusk) midnight += day;
  let at = Math.max(from, midnight + dawn) + elapsed;
  while (at >= midnight + dusk) {
    at += day - dusk + dawn;
    midnight += day;
  }
  return at;
}
