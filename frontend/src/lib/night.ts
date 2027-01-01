// Match the universe-wide UTC boundaries used for scheduled impacts.
export function isNight(at: number) {
  const hour = new Date(at).getUTCHours();
  return hour >= 22 || hour < 8;
}

export function remaining(now: number) {
  const end = new Date(now);
  const hour = end.getUTCHours();
  end.setUTCHours(hour < 8 ? 8 : hour < 22 ? 22 : 32, 0, 0, 0);
  const minutes = Math.ceil((+end - now) / 60000);
  if (minutes === 1) return Math.ceil((+end - now) / 1000) + "s";
  return minutes < 60 ? minutes + "m" : Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
}
