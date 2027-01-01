import {
  box,
  beam,
  pipe,
  cyl,
  group,
  glow,
  grille,
  TAU,
  warm,
  black,
  iron,
  steel,
  alloy,
  white,
  orange,
  glass,
  sin,
} from "./kit.mjs";
import { mast, drum, base, servo } from "./works.mjs";
export const coverage = [0.71, 0.82, 0.899];
export default function battery(s, t) {
  const r = 2.61 + 0.77 * s,
    h = 1.43 + 0.58 * s;
  base(r, 0.54);
  cyl(0, 0, 0.54 + h * 0.42, r * 0.9, h * 0.82, iron, 32, r * 0.77);
  for (let j = 0; j < 12; j++)
    group(0, 0, 0, (TAU * j) / 12, () => {
      beam([r * 0.88, 0, 0.38], [r * 0.71, 0, h + 0.25], 0.82, 0.54, j % 3 ? steel : white);
      beam([r * 0.958, 0, 0.51], [r * 0.81, 0, h + 0.31], 0.32, 0.42, j % 3 ? iron : orange);
      box(r * 0.744, 0, h + 0.21, 0.36, 0.78, 0.26, steel, 0.052);
      if (s === 2 && j % 3 === 2) {
        box(r * 0.86, 0, 1.34, 0.88, 1.29, 1.41, iron, 0.21);
        for (let m of [-1, 0, 1])
          for (let n of [-1, 1]) {
            const z = 1.38 + m * 0.31;
            pipe([r * 0.86, n * 0.24, z], [r * 0.86 + 0.48, n * 0.24, z], 0.146, alloy, 8);
            pipe([r * 0.86 + 0.48, n * 0.24, z], [r * 0.86 + 0.54, n * 0.24, z], 0.104, orange, 8);
          }
      }
    });
  drum(0, 0, h + 0.01, r * 0.659, 0.58, steel);
  cyl(0, 0, h + 0.22, r * 0.677, 0.117, glow(warm), 48);
  for (let j = 0; j < 22; j++)
    group(0, 0, 0, (j * TAU) / 22, () => box(r * 0.681, 0, h + 0.27, 0.089, 0.1, 0.48, iron));
  // Limited traverse keeps the muzzle registered with the brief siege firing effect.
  group(0, 0, h + 0.71, 0.589 + 0.068 * sin(t * TAU), () => {
    const h2 = 1.06 + s * 0.21;
    cyl(0, 0, 0.18, r * 0.613, 0.32, iron, 32, r * 0.56);
    box(0.36, 0, h2 * 0.58, r * 0.83, 2.1 + s * 0.87, h2, iron, 0.33);
    for (let m of [-1, 1]) {
      const Y = m * (0.84 + s * 0.46);
      box(0.29, Y, h2 * 0.64, 2.23, 0.73, h2, white, 0.21);
      box(0.59, Y, h2 * 1.14, 1.31, 0.61, 0.12, orange, 0.047);
      grille(0.51, Y, h2 * 1.14 + 0.06, 0.74, 0.47);
      servo(-0.23, Y - 0.22, h2 * 0.72, 0.51);
      beam([-0.97, Y, 0.45], [0.07, Y, h2], 0.54, 0.59, steel);
    }
    for (let j = 0; j < s + 1; j++) {
      const y = (j - s / 2) * 0.94;
      group(
        -0.22,
        y,
        h2,
        0.0,
        () => {
          const l = 3.64 + s * 0.65;
          const segment = (a, b, u, v, c) => pipe([-a, 0, 0], [-b, 0, 0], u, c, 24, v);
          segment(-1.22, 0.81, 0.47, 0.461, iron);
          segment(0.8, 1.32, 0.458, 0.412, white);
          segment(1.31, l - 0.21, 0.362, 0.258, steel);
          for (let i = 0; i < 5; i++)
            segment(1.32 + i * 0.134, 1.39 + i * 0.134, 0.397, 0.397, iron);
          segment(2.05, 2.32, 0.361, 0.354, orange);
          segment(l - 0.79, l - 0.37, 0.32, 0.31, alloy);
          segment(l - 0.42, l - 0.23, 0.343, 0.337, orange);
          segment(l - 0.23, l, 0.321, 0.329, iron);
          segment(l, l + 0.033, 0.33, 0.33, alloy);
          segment(l + 0.033, l + 0.059, 0.23, 0.231, black);
        },
        0,
        0.44 + 0.014 * sin(t * TAU),
      );
    }
    if (s >= 1) {
      const x = r * 0.41;
      box(x, 0.02, 1.39, 1.12, 2.24, 2.07, steel, 0.24);
      grille(x, 0, 2.45, 0.78, 1.5);
      mast(x, 0.61, 2.5, t, 1.15);
      if (s === 2) {
        cyl(x, -0.38, 2.83, 0.12, 0.87, iron);
        group(x, -0.38, 3.33, t * TAU, () => {
          box(0, 0, 0, 1.39, 0.18, 0.81, white, 0.09);
          for (let j = 0; j < 5; j++) box(0.25 * j - 0.5, -0.106, 0, 0.18, 0.059, 0.61, glass);
        });
      }
    }
  });
}
