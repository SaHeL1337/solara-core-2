import {
  box,
  beam,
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
  gold,
  orange,
  cyan,
  glass,
  cos,
} from "./kit.mjs";
import { drum, base } from "./works.mjs";
export default function generator(s, t) {
  const r = 2.7 + 0.66 * s,
    h = 3.24 + s * 1.03,
    n = s < 3 ? 6 : 8;
  base(r, 0.56, 36);
  for (let i = 0; i < 2; i++) {
    const R = r - 0.37 - 0.27 * i;
    ring(0, 0, 0.72, R, 0.135, steel);
    ring(0, 0, 0.84, R, 0.046, i ? orange : glow(0x10abbc));
  }
  // Armoured bus bars carry a light wave out to the perimeter capacitors.
  for (let j = 0; j < n; j++)
    group(0, 0, 0.58, ((j + 0.22) * TAU) / n, () => {
      box(r * 0.5, 0, 0.27, r * 0.84, 0.79, 0.53, iron, 0.15);
      for (let m of [-1, 1]) box(r * 0.53, m * 0.35, 0.46, r * 0.78, 0.13, 0.26, alloy, 0.041);
      for (let k = 0; k < 8; k++) {
        const u = (k + 0.5) / 8;
        box(
          r * (0.18 + 0.65 * u),
          0,
          0.55,
          r * 0.074,
          0.31,
          0.06,
          (t * 2 + 1 - u) % 1 < 0.37 ? glow(cyan) : glass,
        );
      }
      const X = r - 0.39;
      box(X, 0, 0.28, 0.96, 0.99, 0.67, white, 0.16);
      box(X + 0.45, 0, 0.21, 0.096, 0.47, 0.42, orange);
      for (let m of [-1, 1]) box(X, m * 0.421, 0.57, 0.53, 0.133, 0.27, steel);
      if (!s) grille(X, 0, 0.62, 0.56, 0.64);
      if (s) {
        drum(X, 0, 0.61, 0.41, 0.62, steel, 16);
        cyl(X, 0, 1.16, 0.43, 0.09, glow(cyan), 16);
        if (s >= 2 && (j % 2 || s === 3)) {
          const top = 2.14 + 0.69 * (s - 2);
          cyl(X, 0, (1.27 + top) / 2, 0.29, top - 1.27, iron, 16, 0.21);
          for (let i = 0; i < 4; i++)
            group(X, 0, 0, (i * TAU) / 4, () => {
              beam([0.34, 0, 1.22], [0.21, 0, top], 0.123, 0.133, orange);
            });
          cyl(X, 0, top, 0.26, 0.29, alloy, 16, 0.16);
          lamp(X, 0, top + 0.18, 0.135, cyan);
        }
      }
    });
  drum(0, 0, 0.6, r * 0.465, 0.76, white);
  cyl(0, 0, 1.41, r * 0.48, 0.18, orange, 40);
  for (let j = 0; j < 12; j++)
    group(0, 0, 0, (TAU * j) / 12, () => {
      box(r * 0.45, 0, 1.04, 0.34, 0.31, 0.68, iron, 0.08);
      box(r * 0.5, 0, 0.99, 0.13, 0.137, 0.42, glow(cyan));
    });
  cyl(0, 0, 1.79, r * 0.41, 0.69, steel, 32, r * 0.21);
  for (let j = 0; j < 8; j++)
    group(0, 0, 0, (j * TAU) / 8, () => {
      beam([r * 0.388, 0, 1.56], [r * 0.207, 0, 2.14], 0.21, 0.17, j % 2 ? white : iron);
    });
  cyl(0, 0, (h + 2.02) / 2, 0.52, h - 2, iron, 24, 0.24);
  for (let i = 0; i < 6; i++)
    group(0, 0, 0, (i * TAU) / 6, () => {
      beam([0.53, 0, 1.92], [0.23, 0, h], 0.136, 0.16, i % 2 ? gold : alloy);
    });
  for (let i = 0; i < s + 1; i++) {
    const z = 2.4 + i * 0.92,
      R = r * 0.36 - i * 0.122,
      u = (2 * t + 1 - i / (s + 2)) % 1;
    ring(0, 0, z, R, 0.101, iron);
    ring(0, 0, z + 0.057, R + 0.052, 0.055, glow(u < 0.5 ? cyan : 0x1199aa));
    for (let j = 0; j < 4; j++)
      group(0, 0, z, (j * TAU) / 4 + t * TAU * 0.5, () => {
        box(R * 0.56, 0, 0, R * 0.86, 0.13, 0.12, steel);
        box(R, 0, 0, 0.26, 0.23, 0.27, orange, 0.047);
      });
  }
  cyl(0, 0, h, 0.28, 0.46, alloy, 16, 0.157);
  lamp(0, 0, h + 0.25, 0.153 + 0.057 * cos(t * TAU * 2), cyan);
}
