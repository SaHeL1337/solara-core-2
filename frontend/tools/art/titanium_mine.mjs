import {
  box,
  beam,
  pipe,
  cyl,
  ring,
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
  gold,
  orange,
  sin,
  cos,
  arc,
  fan,
  stairs,
} from "./kit.mjs";
import { cab, mast, drum, truss, frame, crate, servo } from "./works.mjs";

function auger(x, h, r, t) {
  const z = h - 0.53 + 0.21 * cos(t * TAU);
  cyl(x, 0, z * 0.5, 0.34 * r, z, black, 16);
  const turns = Math.ceil((h - 0.58) / 0.74);
  for (let i = 0; i < turns * 18; i++) {
    const a = (i / 18) * TAU + TAU * t,
      b = a + TAU / 18,
      u = z - (0.74 * i) / 18;
    if (u > 0.29)
      beam(
        [x + 0.35 * r * cos(a), 0.35 * r * sin(a), u],
        [x + 0.35 * r * cos(b), 0.35 * r * sin(b), u - 0.042],
        0.31 * r,
        0.135,
        alloy,
      );
  }
  cyl(x, 0, 0.39, 0.57 * r, 0.31, steel, 12, 0.42 * r);
  drum(x, 0, z - 0.2, 0.59 * r, 0.58, orange, 16);
  cyl(x, 0, z + 0.46, 0.43 * r, 0.42, steel, 16);
  for (let i = 0; i < 8; i++)
    group(x, 0, z + 0.09, (i * TAU) / 8, () => box(0.59 * r, 0, 0, 0.072, 0.16, 0.29, iron));
}
const kHeight = (s) => (0.44 + s * 0.19) * 0.36;
export default function mine(s, t) {
  const r = 2.36 + s * 0.49,
    H = 0.44 + s * 0.19,
    h = H + 3.46 + 0.33 * s;
  // Countersunk rock terraces ring the drill face. Lower the front lip to expose the machinery.
  cyl(0, 0, 0.11, r, 0.22, black, 40);
  for (let i = 0; i < 36; i++)
    group(0, 0, 0, (i * TAU) / 36, () => {
      const k = sin((i * TAU) / 36) < -0.53 ? 0.36 : 1;
      for (let j = 0; j <= s + 1; j++) {
        const w = r - 0.64 + j * 0.117 - 0.117 * (s + 1),
          height = k * H * (0.54 + (0.46 * j) / (s + 1));
        box(w, 0, height * 0.5, 0.22, w * 0.18, height, j % 2 ? iron : steel);
        box(w, 0, height, 0.23, w * 0.176, 0.05, alloy);
      }
      const z = k * H;
      box(r - 0.32, 0, z * 0.5, 0.7, r * 0.165, z, steel, 0.042);
      box(r - 0.32, 0, z, 0.73, r * 0.161, 0.135, i % 4 ? alloy : orange, 0.032);
      if (i % 3 === 0) {
        box(r + 0.018, 0, z * 0.4, 0.26, r * 0.09, z * 0.8, iron);
        box(r + 0.06, 0, z * 0.83, 0.14, 0.21, 0.067, glow(warm));
      }
      if (k === 1) {
        pipe([r - 0.32, 0, z], [r - 0.32, 0, z + 0.32], 0.024, gold, 6);
        arc(0, 0, z + 0.32, r - 0.32, 0.024, gold, -0.089, 0.089, 2);
      }
    });
  for (let i = 0; i < 18; i++)
    group(0, 0, 0, (i * TAU) / 18, () => {
      if (i > 9 && i < 17) {
        box(r - 0.42, 0, 0.05 + kHeight(s), 0.52, 0.88, 0.25, iron, 0.06);
        for (let j = 0; j < 3; j++)
          box(r - 0.43, -0.25 + 0.25 * j, 0.195 + kHeight(s), 0.41, 0.1, 0.036, orange);
      }
      if (i < 10) {
        box(r - 0.76, 0, H * 0.5, 0.34, 0.34, H, iron, 0.03);
        box(r - 0.86, 0, H, 0.17, 0.24, 0.14, glow(warm));
      }
    });
  for (let i = 0; i < 125; i++) {
    const a = i * 2.39,
      b = 0.21 + (r - 1.53) * (((i * 97) % 79) / 79);
    cyl(
      b * cos(a),
      b * sin(a),
      0.19,
      0.13 + 0.042 * (i % 4),
      0.15 + (i % 5) * 0.084,
      i % 4 ? steel : iron,
      5,
      0.075,
    );
  }
  const w = r - 0.24;
  for (const m of [-1, 1]) {
    const u = w * m;
    pipe([u, -0.28, H], [u * (s < 2 ? 0.58 : 0.76), -0.24, h], 0.094, iron);
    for (let j = 0; j < 3; j++)
      box(u, -0.76, H - 0.24 * j, 0.55, 0.13, 0.139, j === 0 ? orange : steel);
  }

  for (const m of [-1, 1]) {
    const X = w * m;
    box(X, 0, H * 0.59, 1.14, 1.61, H * 1.18, iron, 0.19);
    box(X, 0, H + 0.14, 1, 1.46, 0.24, orange, 0.15);
    if (s < 2) {
      for (const y of [-0.47, 0.47]) pipe([X, y, H], [X * 0.59, 0, h], 0.14, orange, 8);
      for (let i = 0; i < 4; i++)
        box(X * (1 - (0.41 * i) / 4), 0, H + ((h - H) * i) / 4, 0.34, 1 - i * 0.19, 0.093, alloy);
    } else {
      const u = X * 0.79;
      frame([X, 0, H], [X, 0, h - 1.3], 0.93, white);
      frame([X, 0, h - 1.32], [u, 0, h], 0.94, orange);
      box(X, -0.47, H + 0.92, 0.53, 0.17, 1.61, iron, 0.055);
      for (let i = 0; i < 6; i++) box(X, -0.565, H + 0.41 + 0.2 * i, 0.42, 0.07, 0.07, steel);
      servo(X, -0.35, h - 1.3, 0.39);
      beam([X, -1.7, 0.28], [X, -0.22, H + 1.6], 0.33, 0.36, alloy);
    }
  }
  const l = s < 2 ? w * 1.25 : w * 1.68;
  truss(0, 0, h + 0.19, l, 0.61, s < 2 ? 0.62 : 1, s === 4 ? white : orange);
  for (const m of [-1, 1]) {
    box(m * l * 0.46, 0, h + 0.16, 0.46, 1.05, 0.94, orange, 0.09);
    lamp(m * l * 0.46, -0.54, h + 0.25, 0.08);
  }
  if (s >= 2) {
    for (const x of [-1, 1]) {
      const X = w * x;
      drum(X * 0.85, -1.02, H, 0.36, 0.91, orange, 16);
      pipe([X * 0.85, -1.02, H + 0.92], [X, -0.42, h - 1.4], 0.074, iron);
    }
    for (let j = 0; j < 3; j++)
      pipe(
        [-l * 0.4, 0.26 * j - 0.25, h + 0.6],
        [l * 0.4, 0.26 * j - 0.25, h + 0.6],
        0.085,
        j === 0 ? orange : steel,
      );
  }
  for (const m of s >= 3 ? [-1, 1] : [0]) {
    const x = m * (s === 4 ? 1.32 : 0.98);
    auger(x, h, s === 0 ? 0.81 : 1.04, t);
    box(x, 0, h + 0.53, 1.15, 1.09, 0.34, iron, 0.095);
    fan(x, 0, h + 0.72, 0.37, t);
  }
  if (s >= 1) {
    cab(w, 0.65, H + 0.17, 1.63, 1.61, 1.38);
    mast(w + 0.43, 0.9, H + 1.68, t, 0.86);
    for (let i = 0; i < 2; i++) crate(-w + 0.4 * i, -1.26 - 0.6 * i, 0.14);
  }
  if (s >= 2) {
    for (const m of [-1, 1]) drum(-w + 0.32, 1.46 + m * 0.46, 0.2, 0.44, 1.57, white, 16);
    group(0, 0, 0, TAU / 3, () => arc(0, 0, H + 0.44, r - 0.12, 0.136, iron, -1.82, 0.78));
  }
  if (s >= 3) {
    box(0.42, 0.61, h + 0.51, 2.1, 1.56, 0.23, iron, 0.12);
    cab(0.42, 0.49, h + 0.53, 2, 1.46, 1.19, white);
    mast(0.97, 0.98, h + 1.85, t, 1.06);
    for (let i = 0; i < 2; i++)
      pipe([-w * 0.78, 0.23 + i * 0.3, h + 0.62], [-0.44, 0.23 + i * 0.3, h + 0.62], 0.106, steel);
  }
  if (s === 4) {
    group(3, -2.36, 0, -0.33, () => {
      for (let j = 0; j < 4; j++) box(0.8, -0.81 + 0.52 * j, 1.13, 0.14, 0.12, 1.31, iron);
      box(0, 0, 1.08, 1.52, 2.38, 2.16, iron, 0.23);
      box(0, 0, 1.2, 1.59, 2.42, 1.45, white, 0.24);
      box(0, -1.23, 0.89, 1.08, 0.1, 1.78, black);
      stairs(0, -2.58, 0.08, 0.91, 0.94, 1.28);
      box(0, -1.36, 1.92, 1.16, 0.22, 0.16, orange);
      grille(0, 0, 2.17, 1.11, 1.55);
    });
    for (let j = 0; j < 2; j++) drum(-w + 0.87 + j * 0.84, 2.31, 0.1, 0.4, 2.29, orange, 16);
  }
}
