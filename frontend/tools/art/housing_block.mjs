import {
  box,
  orb,
  pipe,
  group,
  grille,
  lamp,
  fan,
  stairs,
  glow,
  rail,
  TAU,
  sin,
  cos,
  iron,
  steel,
  alloy,
  orange,
  gold,
  black,
  glass,
  cyan,
  warm,
  red,
} from "./kit.mjs";

const limestone = 0xb9a892;
const plaster = 0xeadcbe;
const ochre = 0xba4820;
const sides = [-1, 1];

// Trees and herbs go on terraces where they can catch the light.
function garden(x, y, z, width, depth = 0.6) {
  box(x, y, z + 0.1, width, depth, 0.2, limestone, 0.095);
  box(x, y, z + 0.21, width - 0.09, depth - 0.09, 0.06, 0x544235, 0.06);
  const count = Math.ceil(width / 0.3);
  for (let i = 0; i < count; i++) {
    const d = 0.2 + 0.08 * sin(i * 5 + x * 2);
    orb(
      x + width * ((i + 0.5) / count - 0.5),
      y + 0.05 * cos(i * 3),
      z + 0.26,
      d,
      d,
      d * 1.42,
      [0x9ca634, 0x4f782a, 0x718445, 0x88952c][i % 4],
      6,
    );
  }
}

function door(x, y, z, width, t) {
  const opening = Math.max(0, Math.min(1, 2 * cos(TAU * t) - 0.68));
  box(x, y - 0.074, z + 0.45, width + 0.16, 0.2, 0.9, iron);
  box(x, y - 0.179, z + 0.4, width * 0.78, 0.02, 0.75, glow(0xffad39));
  for (const sign of sides) {
    const u = x + sign * (0.23 + 0.27 * opening) * width;
    box(u, y - 0.2, z + 0.39, width * 0.44, 0.04, 0.76, steel);
    box(u, y - 0.226, z + 0.52, width * 0.27, 0.02, 0.29, glow(warm));
    box(u, y - 0.236, z + 0.28, width * 0.24, 0.025, 0.046, alloy);
    box(x + sign * (0.5 * width + 0.08), y - 0.19, z + 0.44, 0.13, 0.34, 0.88, plaster);
  }
  box(x, y - 0.25, z + 0.88, width + 0.38, 0.62, 0.14, orange, 0.04);
  box(x, y - 0.33, z + 0.788, width * 0.69, 0.06, 0.05, glow(warm));
}

function cabinRow(x, y, z, width, row, phase, t) {
  const count = Math.max(2, Math.round(width / 0.38));
  const step = width / count;
  box(x, y, z, width + 0.08, 0.11, 0.59, iron);
  box(x, y - 0.032, z, width, 0.065, 0.37, black);
  for (let i = 0; i < count; i++) {
    const seed = i * 19 + row * 13 + phase * 7;
    const c = [warm, 0xffc448, 0xff9b29, 0xffe399, 0xffbe42][seed % 5];
    const lit = seed % 9 === 4 ? sin(TAU * t + phase) > -0.5 : seed % 8 > 1;
    box(
      x - width / 2 + step * (i + 0.5),
      y - 0.065,
      z,
      step - 0.05,
      0.03,
      0.25,
      lit ? glow(c) : glass,
    );
  }
  box(x, y - 0.06, z - 0.265, width + 0.06, 0.15, 0.065, steel);
}

function terrace(x, y, z, w, d, t, planted, index) {
  box(x, y, z, w + 0.09, d + 0.09, 0.13, plaster, 0.25);
  box(x, y, z + 0.054, w - 0.35, d - 0.35, 0.092, steel, 0.14);
  const n = Math.round(w / 0.65);
  for (let j = 0; j < n; j++)
    box(
      x + ((j + 0.5 - n / 2) * (w - 0.45)) / n,
      y,
      z + 0.097,
      (w - 0.45) / n - 0.032,
      d - 0.45,
      0.052,
      j % 3 ? limestone : 0x9b9589,
      0.04,
    );
  const u = x + w * 0.19;
  const v = y + 0.19 * d;
  for (let k = -1; k <= 1; k++) box(u + k * 0.22, v - 0.363, z + 0.25, 0.13, 0.034, 0.069, iron);
  for (const sign of sides) {
    const a = u - 0.31 + sign * 0.075;
    pipe([a, v - 0.21, z + 0.38], [a - 0.32, v - 0.21, z + 0.38], 0.04, alloy, 7);
    pipe([a - 0.32, v - 0.21, z + 0.38], [a - 0.32, v - 0.21, z + 0.1], 0.04, alloy, 7);
  }
  if (index % 2 === 0)
    rail(x - 0.38 * w, y + 0.43 * d, x + 0.38 * w, y + 0.43 * d, z + 0.07, 0.26, steel);
  box(x + w * 0.19, y + 0.19 * d, z + 0.27, 0.86, 0.72, 0.32, steel, 0.08);
  fan(x + w * 0.19, y + 0.19 * d, z + 0.44, 0.28, t);
  grille(x - 0.2 * w, y + 0.16 * d, z + 0.14, w * 0.29, 0.52);
  if (planted) garden(x, y - d * 0.24, z + 0.12, w - 0.63);
  else {
    box(x, y - d * 0.24, z + 0.14, w - 0.68, 0.55, 0.06, iron);
    for (let i = -1; i <= 1; i++)
      box(x + (i * (w - 0.76)) / 3, y - d * 0.24, z + 0.183, (w - 0.88) / 3, 0.42, 0.04, 0x356478);
  }
}

function lift(x, y, z, height, t) {
  const position = z + 0.55 + (height - 1.08) * (0.5 - 0.5 * cos(TAU * t));
  box(x, y, z + height / 2, 0.75, 0.24, height, iron);
  for (const sign of sides) {
    box(x + sign * 0.38, y - 0.11, z + height / 2, 0.1, 0.25, height, gold);
    pipe(
      [x + sign * 0.145, y - 0.145, z + 0.38],
      [x + sign * 0.145, y - 0.145, z + height],
      0.032,
      alloy,
      6,
    );
  }
  box(x, y - 0.14, position, 0.68, 0.41, 0.84, orange, 0.08);
  box(x, y - 0.2, position, 0.7, 0.36, 0.49, black, 0.07);
  box(x, y - 0.39, position, 0.48, 0.04, 0.31, glow(cyan));
  box(x, y, z + height, 0.94, 0.68, 0.26, plaster, 0.1);
}

function block(x, y, w, d, floors, index, t, hasLift = false) {
  const height = 0.46 + floors * 0.8;
  const z = 0.34;
  const top = z + height;
  const facade = y - d / 2;
  box(x, y, z + 0.09, w + 0.17, d + 0.17, 0.26, iron, 0.23);
  box(x, y, z + height / 2, w, d, height, limestone, 0.22);
  for (let i = 0; i < floors; i++) {
    const floor = z + 0.62 + i * 0.8;
    cabinRow(x - 0.09, facade, floor, w - 0.94, i, index, t);
    group(x + w / 2, y + 0.13, floor, TAU / 4, () => {
      cabinRow(0, 0, 0, d - 0.93, i, index + 3, t);
    });
  }
  for (const sign of sides) {
    const u = x + sign * (w / 2 - 0.29);
    const v = y + sign * (d / 2 - 0.26);
    box(u, facade, z + height / 2, 0.28, 0.41, height, plaster, 0.055);
    box(x + w / 2, v, z + height / 2, 0.29, 0.29, height, plaster, 0.06);
  }
  if (floors >= 3) {
    for (let i = 1; i < floors - 1; i += 3) {
      const floor = z + 0.25 + 0.8 * i;
      const x1 = x - w * 0.25;
      const x2 = x + w * 0.22;
      box(x, facade - 0.23, floor, w * 0.54, 0.54, 0.15, steel, 0.065);
      rail(x1, facade - 0.47, x2, facade - 0.47, floor + 0.06, 0.29, alloy);
      garden(x2 - 0.28, facade - 0.225, floor, 0.53, 0.41);
    }
    for (let i = 1; i < floors; i += 2)
      box(x + w * 0.5, y + d * 0.27, z + i * 0.8, 0.37, 0.54, 0.34, steel, 0.075);
  }
  // An enamel stripe wraps from the facade, over the parapet and onto the roof.
  const stripe = x + w / 2 - 0.46;
  box(stripe, facade - 0.11, z + height / 2, 0.36, 0.25, height, orange, 0.045);
  box(stripe, facade + 0.25, top + 0.02, 0.36, 0.98, 0.22, orange, 0.04);
  for (let i = 1; i < floors; i += 2)
    box(stripe, facade - 0.15, z + 0.19 + i * 0.8, 0.37, 0.18, 0.044, ochre);
  if (hasLift) lift(x + (index === 1 ? 1 : -1) * (w / 2 - 0.1), facade - 0.24, z, height, t);
  terrace(x, y, top, w, d, t, floors > 1 || index % 2 === 0, index);
  if (floors >= 5) {
    const u = x - w * 0.27;
    pipe([u, y, top + 0.12], [u, y, top + 1.06], 0.043, iron, 8, 0.025);
    lamp(u, y, top + 1.08, 0.064, red);
  }
}

function bridge(x, y, z, length) {
  box(x, y, z, length, 0.96, 0.7, iron);
  box(x, y - 0.49, z, length, 0.04, 0.32, glow(warm));
  box(x, y, z + 0.33, length, 1.04, 0.12, plaster);
  box(x, y, z - 0.32, length, 1.04, 0.13, orange);
  for (let i = -2; i <= 2; i++) box(x + (i * length) / 5, y, z, 0.079, 1.08, 0.75, steel);
}

export default function model(s, t) {
  if (!s) {
    box(0, 0, 0.17, 5.18, 3.18, 0.34, steel, 0.27);
    block(0, 0, 4.82, 2.92, 1, 1, t);
    door(-0.15, -1.46, 0.34, 1, t);
    stairs(-0.15, -2.54, 0, 1.4, 0.34, 0.69);
    return;
  }
  const broad = s >= 3;
  const w = broad ? 9.45 : 7.89;
  const d = broad ? 7.22 : 5.88;
  const front = -d / 2;
  box(0, 0, 0.1, w, d, 0.2, iron, 0.62);
  box(0, 0, 0.25, w - 0.09, d - 0.09, 0.18, limestone, 0.55);
  for (let j = 0; j < 5; j++) {
    box(0, front + 0.37 + j * 0.61, 0.346, 1.72, 0.58, 0.016, plaster, 0.05);
    for (const sign of sides)
      box(sign * 0.91, front + 0.37 + j * 0.61, 0.36, 0.063, 0.44, 0.029, glow(warm));
  }
  const y = broad ? 1.63 : 1.24;
  if (s < 4) {
    block(0, y, w - 1.12, 2.76, [0, 1, 3, 4][s], 1, t, s === 3);
    door(0, y - 1.38, 0.34, 1.22, t);
  } else {
    const floors = [5, 7, 9][s - 4];
    block(-2.39, y, 3.75, 3.21, floors, 1, t, true);
    block(2.49, y, 3.15, 3.19, floors - 1, 2, t);
    bridge(0.16, y - 0.21, floors * 0.8 - 0.76, 2);
    if (s >= 5) bridge(0.14, y - 0.84, 2.25, 2);
    if (s === 6) {
      // The final penthouses step back behind the elevated walkway.
      block(0.15, 3.36, 2.58, 2.52, 10, 4, t);
      box(0.15, 3.36, 0.17, 2.76, 2.7, 0.34, steel, 0.33);
    }
    block(0.13, 0.48, 2.11, 2, 1, 5, t);
    door(0.13, -0.52, 0.34, 1.16, t);
  }
  const extent = broad ? 3.89 : 3.17;
  const wingWidth = broad ? 2.47 : 1.94;
  const wingX = extent - wingWidth / 2;
  block(-wingX, front + 1.76, wingWidth, broad ? 2.91 : 2.29, [0, 1, 2, 2, 2, 4, 5][s], 3, t);
  if (s >= 2)
    block(
      wingX,
      front + 1.97,
      wingWidth,
      broad ? 2.94 : 2.26,
      [0, 0, 1, 2, 3, 3, 5][s],
      4,
      t + 0.36,
      s >= 5,
    );
  else {
    garden(2.34, -0.83, 0.34, 1.74, 0.78);
    box(2.34, -1.74, 0.51, 1.36, 0.48, 0.31, iron, 0.06);
    box(2.34, -1.74, 0.69, 1.42, 0.51, 0.06, orange);
  }
  stairs(0, front - 0.8, 0, 1.82, 0.34, 0.83);
  for (const sign of sides) {
    const x = sign * 1.02;
    box(x, front - 0.18, 0.24, 0.16, 1.25, 0.47, plaster, 0.05);
    lamp(x, front, 0.52, 0.083);
    garden(sign * 1.32, front + 0.7, 0.34, 0.7, 0.76);
    garden(sign * (w / 2 - 0.98), front + 0.28, 0.34, 1.02, 0.5);
  }
}
