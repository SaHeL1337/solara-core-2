import {
  box,
  pipe,
  cyl,
  ring,
  group,
  glow,
  lamp,
  grille,
  TAU,
  iron,
  steel,
  alloy,
  white,
  orange,
  sin,
  cos,
  arc,
  fan,
  stairs,
  orb,
} from "./kit.mjs";
import { cab, mast, drum, truss, base } from "./works.mjs";
function separator(x, y, r, h, t) {
  group(x, y, 0.51, 0, () => {
    drum(0, 0, 0, r, 0.78, steel);
    for (let j = 0; j < 12; j++)
      group(0, 0, 0, (j * TAU) / 12, () =>
        box(r, 0, 0.4, 0.14, 0.16, 0.56, j % 3 === 0 ? orange : iron),
      );
    cyl(0, 0, h * 0.5, r * 0.86, h, 0x0a644c, 40);
    for (let i = 0; i < 20; i++) {
      const a = i / 20;
      cyl(
        0,
        0,
        0.81 + a * (h - 0.81),
        r * 0.875,
        (h - 0.8) / 20,
        0x052a25 + 0x100 * Math.floor(122 * (1 - a) ** 1.64),
        40,
      );
    }
    for (let i = 0; i < 10; i++) {
      const a = TAU * (i * 0.382 + 0.021 * sin(t * TAU)),
        u = (i * 0.27 + t) % 1;
      lamp(
        r * 0.871 * cos(a),
        r * 0.871 * sin(a),
        0.97 + (h - 1.08) * u,
        0.026 + 0.052 * sin(u * 3.14),
        0x6fff85,
      );
    }
    for (let i = 0; i < 6; i++)
      group(0, 0, 0, (TAU * i) / 6 - 0.08, () => {
        cyl(r * 0.888, 0, h * 0.55, 0.061, h * 0.89, alloy, 8);
        if (i === 4) box(r * 0.88, 0.12, h * 0.61, 0.047, 0.059, h * 0.52, 0x5bb998);
      });
    for (const k of [0.78, h]) {
      cyl(0, 0, k, r * 1.07, 0.23, iron, 40);
      ring(0, 0, k + 0.106, r, 0.063, orange);
      ring(0, 0, k - 0.116, r, 0.039, alloy);
    }
    ring(0, 0, 0.97, r * 0.89, 0.052, glow(0x66ff71));
    cyl(0, 0, h + 0.25, r, 0.32, white, 32, 0.93 * r);
    orb(0, 0, h + 0.39, 0.92 * r, 0.92 * r, 0.45, alloy, 24);
    cyl(0, 0, h + 0.75, 0.32, 0.32, steel, 16);
    ring(0, 0, h + 0.88, 0.29, 0.058, orange, 20);
    pipe([0, 0, h + 0.91], [0, 0, h + 1.24], 0.158, iron);
    pipe([0, 0, h + 1.24], [0, 0.94, h + 1.24], 0.158, steel);
    pipe([0, 0.94, h + 1.24], [0, 0.94, 0.06], 0.158, steel);
    for (let j = 0; j < 3; j++) cyl(0, 0.94, h + 0.31 * j, 0.212, 0.12, orange, 12);
  });
}
export default function collector(s, t) {
  const r = 2.2 + 0.63 * s;
  base(r, 0.49, 32);
  if (s === 1) {
    for (const i of [-1, 1]) separator(1.09 * i, 0.41, 0.88, 3.54, t + 0.33 * i + 1);
  } else {
    separator(0, s === 0 ? 0.31 : 1.04, 1.08, 3.14 + s * 0.69, t);
    if (s >= 2)
      for (const m of [-1, 1]) {
        const X = (r - 1.24) * m;
        pipe([X, 0.49, 0.93], [m * 0.56, -r + 1.6, 0.93], 0.23, alloy);
        pipe([X, 0.49, 1.14], [m * 0.57, -r + 1.61, 1.14], 0.09, orange);
        separator(X, 0.49, 0.79, 3.13 + (s - 2) * 0.57, t + 0.25 * m + 1);
        pipe([0, 1.86, 3.66], [X, 1.47, 3.66], 0.18, alloy);
        if (s >= 3) {
          group(X * 0.81, 1.57, 0, 0, () => {
            drum(0, 0, 0.51, 0.44, 4.87, white, 16);
            for (let j = 0; j < 4; j++) cyl(0, 0, 1 + j * 0.94, 0.47, 0.18, orange, 16);
            mast(0, 0, 5.48, t, 0.98);
          });
          truss(X * 0.5, 1.23, 4.8, Math.abs(X) * 0.92, 0.36, 0.25);
        }
        if (s === 4) {
          separator(m * 1.95, -1.34, 0.66, 2.77, t + 0.41 * m + 1);
          drum(m * 3.53, -1.39, 0.49, 0.46, 1.74, orange, 16);
          pipe([X, 0.49, 1.2], [m * 3.53, -1.39, 1.2], 0.18, iron);
        }
      }
  }
  const y = -r + 1.33;
  if (s >= 2) {
    cab(0, y, 0.49, 2.01, 1.52, 1.45);
    fan(0.38, y, 2.14, 0.32, t);
    stairs(0, y - 1.86, 0.02, 0.94, 0.52, 1.03);
  } else {
    box(0, y - 0.12, 0.87, 1.68, 0.74, 0.72, white, 0.16);
    grille(0, y - 0.12, 1.24, 1.27, 0.48);
    box(0, y - 0.51, 0.89, 1.09, 0.046, 0.31, iron);
    for (let i = 0; i < 5; i++)
      box(
        i * 0.19 - 0.38,
        y - 0.54,
        0.89,
        0.1,
        0.041,
        0.19,
        i < 3 + sin(t * TAU) * 1.8 ? glow(0x63ff89) : steel,
      );
  }
  for (const m of [-1, 1]) {
    const a = m < 0 ? TAU * 0.53 : TAU * 0.8,
      b = m < 0 ? TAU * 0.7 : TAU * 0.97;
    for (let j = 0; j < 2; j++) arc(0, 0, 0.71, r - 0.26 - 0.29 * j, 0.12, j ? iron : alloy, a, b);
    for (let j = 0; j < 4; j++)
      group(0, 0, 0, a + (j * (b - a)) / 3, () => {
        box(r - 0.42, 0, 0.74, 0.79, 0.21, 0.38, orange, 0.045);
        box(r - 0.42, 0, 0.95, 0.62, 0.18, 0.07, iron);
      });
  }
}
