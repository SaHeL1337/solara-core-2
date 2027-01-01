// Sample the moving parts at 8 fps. Hold a pose at a stop without encoding
// dozens of identical frames or slowing down the machinery between stops.
function cycle(type) {
  switch (type) {
    case "STORAGE":
      return { frames: 64, holds: { 0: 1400, 32: 950, 40: 350 } };
    case "TRADING_HUB":
      return { frames: 64, holds: { 0: 1400, 23: 550, 31: 1400 } };
    default:
      return { frames: 24, holds: {} };
  }
}

export function ease(t, start, end) {
  const x = Math.min(1, Math.max(0, (t - start) / (end - start)));
  return x * x * (3 - 2 * x);
}

export function timing(type) {
  const { frames, holds } = cycle(type);
  return Array.from({ length: frames }, (_, i) => 125 + (holds[i] ?? 0));
}
