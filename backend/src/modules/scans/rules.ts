import { ships } from "../../config/balance";

export const modes = {
  QUICK: { seconds: 15, multiplier: 1, exposure: 0.06 },
  STANDARD: { seconds: 45, multiplier: 2, exposure: 0.25 },
  DEEP: { seconds: 120, multiplier: 3, exposure: 0.48 },
};
export type Mode = keyof typeof modes;
export function isMode(value: unknown): value is Mode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(modes, value);
}
export const levels = ["Intercepted", "Resources", "Buildings", "Military", "Deep intelligence"];
const bands = [
  { name: "Minimal", ceiling: 7, estimate: 5 },
  { name: "Low", ceiling: 14, estimate: 11 },
  { name: "Moderate", ceiling: 22, estimate: 18 },
  { name: "High", ceiling: 40, estimate: 30 },
  { name: "Extreme", ceiling: Infinity, estimate: 55 },
];
const fractions = [
  [0.5, 1],
  [0.2, 0.5],
  [0.1, 0.3],
  [0, 0.15],
  [0, 0.05],
];
export const defense = (count: number) => 5 + 2 * Math.sqrt(count);
export function assessment(count: number, mode: Mode, resistance: number) {
  const ratio = (count * modes[mode].multiplier) / resistance;
  const level = [0.25, 0.5, 1, 1.5].filter((n) => ratio >= n).length;
  const [lo, hi] = ratio >= 3 ? [0, 0] : fractions[level];
  const min = level === 0 ? Math.ceil(lo * count) : Math.floor(lo * count);
  const max = Math.ceil(hi * count);
  const detection = Math.min(
    0.98,
    modes[mode].exposure + Math.log2(count) * 0.045 + Math.min(0.34, (resistance - 5) * 0.009),
  );
  return { level, min, max, detection };
}
// Only a previous report can inform a preview. Never consult the target's current inventory.
export function forecast(count: number, mode: Mode, known?: string) {
  const band = bands.find((b) => b.name === known);
  const { level, min, max, detection } = assessment(count, mode, band?.estimate ?? 5);
  return {
    seconds: modes[mode].seconds,
    speed: ships.SCANNER.distancePerSecond,
    risk: detection < 0.3 ? "Low" : detection < 0.6 ? "Moderate" : "High",
    expected: band ? levels[level] : null,
    min: band ? min : null,
    max: band ? max : null,
  };
}
export function resolve(count: number, mode: Mode, stationed: number, random = Math.random) {
  const resistance = defense(stationed);
  const band = bands.find((b) => resistance <= b.ceiling)!;
  const { level, min, max, detection } = assessment(count, mode, resistance);
  const losses = min + Math.floor(random() * (max - min + 1));
  const detected = random() < detection;
  const identified =
    detected && random() < Math.min(0.94, 0.1 + (resistance - 5) * 0.018 + modes[mode].exposure * 0.45);
  // Aim for the next tier using the observed band, not the hidden garrison size.
  const retry =
    level < 4
      ? Math.max(
          count + 1,
          Math.ceil(count * 1.5),
          Math.ceil(([0.25, 0.5, 1, 1.5][level] * band.estimate) / modes[mode].multiplier),
        )
      : null;
  return {
    level,
    label: levels[level],
    losses,
    detected,
    identified,
    resistance: band.name,
    retry,
    mode,
    count,
  };
}
