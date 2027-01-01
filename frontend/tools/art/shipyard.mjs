import {
  box,
  beam,
  pipe,
  glow,
  lamp,
  rail,
  grille,
  TAU,
  warm,
  black,
  iron,
  steel,
  alloy,
  white,
  orange,
  cyan,
  glass,
  sin,
  cos,
  orb,
} from "./kit.mjs";
import { cab, mast, drum, truss, frame, servo } from "./works.mjs";
export default function yard(s, t) {
  // Ship rests on a slipway between maintenance decks. Two trolleys travel on the rails.
  const d = 6.3 + s * 1.6,
    w = 2.28 + 0.59 * s,
    h = 2.85 + 0.65 * s;
  box(0, 0, 0.19, w * 2, d, 0.38, iron, 0.46);
  box(0, 0, 0.34, w * 2 - 0.08, d - 0.12, 0.15, steel, 0.42);
  box(0, -0.17, 0.43, w * 0.97, d - 0.41, 0.06, black);
  for (let j = 0; j < 20; j++)
    box(0, -d * 0.5 + 0.35 + ((d - 0.61) * j) / 20, 0.49, w * 0.88, 0.16, 0.12, steel);
  for (const m of [-1, 1]) {
    const X = (w - 0.65) * m;
    box(X, 0, 0.77, 1.34, d - 0.36, 1.19, iron, 0.27);
    box(X, 0, 1.36, 1.36, d - 0.48, 0.16, alloy, 0.24);
    for (let j = 0; j < 8; j++) {
      const y = -d / 2 + 0.92 + (j * (d - 1.6)) / 8;
      box(X, y, 1.47, 1.26, (d - 2) / 8, 0.16, j === 0 || j === 5 ? orange : white, 0.07);
      box(X + 0.63 * m, y, 0.87, 0.17, 0.22, 0.93, steel);
      box(X - 0.54 * m, y, 1.56, 0.057, 0.27, 0.06, glow(warm));
      if (j % 2 === 0) grille(X + 0.17 * m, y, 1.56, 0.71, 0.46);
    }
    for (let j = 0; j < 3; j++) box(X, -d * 0.5 + 0.16, 0.59 + j * 0.22, 0.83, 0.08, 0.096, alloy);
    pipe([m * w * 0.33, -d / 2, 0.61], [m * w * 0.33, d / 2, 0.61], 0.084, orange);
    rail(X + 0.45 * m, -d * 0.42, X + 0.45 * m, d * 0.29, 1.58);
    if (s >= 1) {
      const y = d * 0.14;
      frame([X, y, 1.53], [X, y, h - 0.52], 0.57, orange);
      frame([X, y, h - 0.52], [X * 0.74, y, h + 0.18], 0.62, white);
      servo(X, y - 0.23, h - 0.53, 0.31);
      box(X, y, 1.64, 0.87, 1.32, 0.37, steel, 0.11);
    }
    if (s >= 2)
      for (let j = 0; j < s; j++) {
        const y = d * 0.31 - j * 1.54;
        drum((w + 0.23) * m, y, 0.21, 0.53, 1.85, j === 1 ? orange : alloy, 16);
        pipe([X, y, 1.69], [(w + 0.23) * m, y, 2.14], 0.114, steel);
      }
    if (s === 3) {
      frame([X, d * 0.38, 1.49], [X, d * 0.38, h + 0.52], 0.74, white);
      truss(0, d * 0.38, h + 0.47, Math.abs(X) * 2, 0.41, 0.53, steel);
      box(X, d * 0.38, h + 0.56, 0.98, 0.98, 0.46, orange, 0.15);
      mast(X, d * 0.38, h + 0.91, t, 1.08);
    }
  }
  if (s >= 1) {
    truss(0, d * 0.14, h + 0.27, (w - 0.65) * 1.58, 0.48, 0.71);
    const x = cos(t * TAU) * (w - 1.27);
    box(x, d * 0.14, h + 0.37, 0.89, 0.97, 0.66, orange, 0.11);
    for (let i of [-1, 1])
      pipe([x + i * 0.16, d * 0.14, h + 0.12], [x + i * 0.16, d * 0.14, h - 0.73], 0.026, black);
    box(x, d * 0.14, h - 0.74, 0.58, 0.52, 0.21, steel, 0.043);
  }
  if (s >= 2) {
    box(0, d * 0.4, h * 0.39, w * 1.6, 1.75, h * 0.78, steel, 0.28);
    box(0, d * 0.4 - 0.91, h * 0.39, w * 0.92, 0.17, h * 0.74, black, 0.12);
    for (let j = 0; j < 6; j++)
      box(0, d * 0.4 - 1.04, h * 0.66 - j * 0.31, w * 0.81, 0.25, 0.13, iron);
    cab(0.24, d * 0.4, h * 0.78, 2.3, 1.73, 1.42);
    mast(-0.37, d * 0.42, h * 0.78 + 1.53, t);
  }
  // Hull under construction. Early docks are bare skeletons. Plating fills in from aft.
  const L = d * 0.74;
  const hull = (a) => Math.min(0.94, Math.max(0.13, a * 1.95)) * w * 0.345;
  for (let j = 0; j < 12; j++) {
    const a = j / 12,
      y = -d * 0.469 + a * L,
      r = hull(a);
    box(0, y, 1.11, r * 2, L * 0.046, 0.72, steel, 0.12);
    if (j >= (3 - s) * 3) {
      box(0, y, 1.19, r * 2 + 0.05, L * 0.076, 0.54, iron, 0.13);
      box(0, y, 1.49, r * 1.81, L * 0.077, 0.31, j === 9 ? orange : white, 0.125);
      for (const m of [-1, 1])
        box(m * r * 0.59, y, 1.69, 0.105, L * 0.08, 0.084, j % 3 === 0 ? orange : steel);
    }
  }
  box(0, -d * 0.1, 1.54, 0.26, L, 0.269, alloy);
  if (s >= 2)
    for (const m of [-1, 1]) {
      beam([m * 0.19, -d * 0.323, 1.63], [m * w * 0.266, d * 0.11, 1.77], 0.193, 0.17, orange);
      box(m * w * 0.235, d * 0.073, 1.8, 0.36, d * 0.198, 0.36, alloy, 0.11);
      grille(m * w * 0.235, d * 0.073, 1.99, 0.29, d * 0.136);
    }
  if (s > 0) {
    box(0, -d * 0.04, 1.77, 0.68, 2.1, 0.23, iron, 0.11);
    orb(0, -d * 0.076, 1.94, 0.39, 0.91, 0.29, glass, 12);
  }
  for (let i = 0; i <= (s > 1 ? 1 : 0); i++) {
    const m = i ? 1 : -1,
      y = -d * (0.102 + 0.227 * cos(TAU * t + i * 2.7)),
      x = hull((y + d * 0.469) / L) * m;
    const a = [m * (w - 0.61), y, 1.57],
      b = [m * (w - 1.12), y, 2.7],
      c = [x, y, 1.86];
    frame(a, b, 0.21);
    frame(b, c, 0.17);
    servo(...b, 0.17);
    lamp(x, y, 1.89, 0.145, (t * 24) % 3 === 0 ? warm : cyan);
    for (let j = 0; j < 5; j++) {
      const u = (t * 5 + j * 0.17) % 1;
      lamp(
        x + 0.51 * m * u,
        y + u * 0.44 * cos(j * 2.8),
        1.9 + 0.43 * sin(u * 3.14) - 0.19 * u,
        0.053 * (1 - u),
        warm,
      );
    }
  }
}
