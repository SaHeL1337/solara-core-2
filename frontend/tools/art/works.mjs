import {
  box,
  beam,
  pipe,
  cyl,
  group,
  glow,
  lamp,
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
} from "./kit.mjs";
// Shared prefabricated sections, designed around a half-unit service deck.
export function drum(x, y, z, r, h, c = white, n = 32) {
  cyl(x, y, z + h * 0.5, r, h, c, n);
  for (const side of [0, 1]) {
    const k = z + side * h;
    cyl(x, y, k, r * 1.08, 0.14, iron, n);
    cyl(x, y, k + 0.073, r * 1.03, 0.057, alloy, n);
  }
  cyl(x, y, z + h + 0.116, r * 0.78, 0.084, steel, n, r * 0.67);
}
export function cab(x, y, z, w = 2, d = 1.6, h = 1.36, c = white) {
  group(x, y, z, 0, () => {
    box(0, 0, h * 0.46, w, d, h * 0.92, c, 0.24);
    box(0, 0, 0.07, w + 0.16, d + 0.16, 0.19, iron, 0.2);
    box(0, 0, h * 0.63, w + 0.056, d + 0.056, h * 0.35, black, 0.22);
    box(0, 0, h * 0.63, w + 0.078, d + 0.078, h * 0.21, glass, 0.22);
    box(0, 0, h * 0.58, w + 0.09, d + 0.09, 0.053, glow(warm), 0.22);
    for (let i = 0; i < 4; i++)
      group(0, 0, h * 0.63, (i * TAU) / 4, () => {
        const l = i % 2 ? d : w;
        for (let j = 0; j <= 4; j++)
          box(
            (j / 4 - 0.5) * (l - 0.48),
            -(i % 2 ? w : d) * 0.5 - 0.055,
            0,
            0.056,
            0.053,
            h * 0.38,
            iron,
          );
      });
    box(0, 0, h * 0.91, w + 0.25, d + 0.25, 0.13, c, 0.2);
    box(0, 0, h, w * 0.85, d * 0.8, 0.15, steel, 0.16);
    grille(0, 0, h + 0.075, w * 0.58, d * 0.49);
    box(0.02, -d * 0.5 - 0.03, h * 0.24, w * 0.45, 0.09, 0.13, orange);
  });
}
export function mast(x, y, z, t, h = 1) {
  cyl(x, y, z + h * 0.18, 0.1, h * 0.36, iron, 8, 0.066);
  cyl(x, y, z + h * 0.66, 0.031, h * 0.68, alloy, 8);
  lamp(x, y, z + h, 0.058, t < 0.12 ? 0xff3e19 : warm);
}
export function frame(a, b, w, c = orange) {
  const [x, y, z] = a,
    [X, Y, Z] = b;
  beam(a, b, w, w, iron);
  for (const m of [-1, 1]) {
    beam([x, y + m * w * 0.47, z], [X, Y + m * w * 0.47, Z], w * 0.17, w * 1.03, c);
  }
  for (let j = 0; j <= 1; j++) {
    const u = j ? 0.9 : 0.1,
      v = j ? 1 : 0;
    beam(
      [x + (X - x) * u, y + (Y - y) * u, z + (Z - z) * u],
      [x + (X - x) * v, y + (Y - y) * v, z + (Z - z) * v],
      w * 1.15,
      w * 1.16,
      alloy,
    );
  }
}
export function truss(x, y, z, l, h, d, c = orange) {
  for (const sign of [-1, 1]) {
    const Y = y + (d / 2) * sign;
    for (const q of [-1, 1]) box(x, Y, z + (h / 2) * q, l + 0.07, 0.11, 0.14, c);
    const count = 2 * Math.ceil(l / (2 * h));
    for (let j = 0; j < count; j++) {
      let a = x - l / 2 + (l * j) / count,
        b = a + l / count,
        k = ((j % 2 ? 1 : -1) * h) / 2;
      beam([a, Y, z + k], [b, Y, z - k], 0.085, 0.087, alloy);
    }
  }
  box(x, y, z + h / 2, l, d, 0.1, iron);
}
export function base(r, h = 0.46, n = 24) {
  cyl(0, 0, h * 0.32, r, h * 0.64, iron, n, r - 0.12);
  cyl(0, 0, h * 0.7, r - 0.12, h * 0.43, steel, n);
  cyl(0, 0, h * 0.96, r - 0.15, 0.075, alloy, n);
  cyl(0, 0, h, r - 0.27, 0.047, iron, n);
  for (let j = 0; j < n; j++)
    group(0, 0, 0, (TAU * (j + 0.5)) / n, () => {
      box(r - 0.12, 0, h * 0.36, 0.35, (r * 4) / n, h * 0.72, j % 3 ? steel : orange, 0.06);
    });
}
export function crate(x, y, z, c = orange) {
  box(x, y, z + 0.23, 0.62, 0.52, 0.46, c, 0.04);
  for (const m of [-1, 1]) box(x + 0.22 * m, y, z + 0.23, 0.06, 0.55, 0.49, iron);
  box(x, y - 0.265, z + 0.28, 0.23, 0.023, 0.09, alloy);
}
export function servo(x, y, z, r, c = orange) {
  pipe([x, y + 0.2, z], [x, y - 0.2, z], r, iron, 16);
  pipe([x, y - 0.2, z], [x, y - 0.26, z], r * 0.8, c, 16);
  pipe([x, y - 0.26, z], [x, y - 0.29, z], r * 0.45, alloy, 12);
}
