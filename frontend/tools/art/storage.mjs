import { ease } from "./timing.mjs";
import {
  box,
  cyl,
  beam,
  pipe,
  grille,
  lamp,
  rail,
  glow,
  TAU,
  sin,
  aboveDeck,
  iron,
  steel,
  alloy,
  white,
  orange,
  gold,
  black,
  glass,
  cyan,
  warm,
  red,
} from "./kit.mjs";

const sides = [-1, 1];
const concrete = 0xa39c91;
const tangerine = 0xda560c;
const sand = 0xe7d5ab;

function container(x, y, z, color = orange) {
  box(x, y, z + 0.41, 0.96, 1.57, 0.82, color, 0.046);
  for (const sign of sides) {
    box(x + sign * 0.41, y - 0.79, z + 0.4, 0.084, 0.065, 0.85, sand);
    pipe(
      [x + sign * 0.1, y - 0.804, z + 0.1],
      [x + sign * 0.1, y - 0.804, z + 0.72],
      0.025,
      iron,
      6,
    );
    box(x, y - 0.79, z + 0.41 + sign * 0.37, 0.86, 0.08, 0.064, iron);
  }
  for (let j = -3; j <= 3; j++) {
    box(x + 0.47, y + j * 0.2, z + 0.41, 0.09, 0.073, 0.73, color);
    box(x, y + j * 0.2, z + 0.819, 0.81, 0.061, 0.047, color);
  }
  box(x - 0.25, y - 0.81, z + 0.56, 0.19, 0.04, 0.16, white);
}

// Two lifts serve the receiving and dispatch floors. The grab only
// traverses when the load is clear of the deck.
function gantry(y, span, top, t) {
  const tick = t * 64;
  const reach = Math.min(span / 2 - 1.04, 2.15);
  const offset = reach * (1 - 2 * ease(tick, 8, 24) + 2 * ease(tick, 40, 56));
  const deck = 0.39;
  const raised = ease(tick, 0, 8) - ease(tick, 24, 32) + ease(tick, 32, 40) - ease(tick, 56, 64);
  const height = deck + 0.94 + raised * Math.min(1.13, top - 2.05);
  for (const x of [-reach, reach]) {
    box(x, y, 0.337, 1.31, 1.92, 0.09, black, 0.08);
    for (const side of sides) {
      box(x + side * 0.604, y, 0.394, 0.078, 1.83, 0.084, gold);
      for (let j = 0; j < 4; j++)
        box(x + side * 0.604, y + 0.58 - j * 0.39, 0.44, 0.081, 0.14, 0.02, iron);
    }
  }
  if (tick <= 32) {
    container(offset, y, height - 0.94, tangerine);
  } else {
    aboveDeck(deck - 0.012, () => {
      container(-reach, y, deck - 0.91 * ease(tick, 37, 47), tangerine);
      container(reach, y, deck - 0.91 * (1 - ease(tick, 43, 53)), tangerine);
    });
  }
  for (const sign of sides) {
    const x = (sign * span) / 2;
    box(x, y, 0.67, 0.68, 0.84, 0.75, steel, 0.11);
    box(x, y, top / 2, 0.35, 0.58, top - 0.63, iron);
    box(x, y, top / 2, 0.41, 0.26, top - 0.57, tangerine);
    for (const v of sides) {
      box(x, y + v * 0.28, top / 2, 0.38, 0.12, top - 0.6, orange);
      beam(
        [x, y + v * 0.26, top - 1.14],
        [x - sign * 0.83, y + v * 0.26, top - 0.06],
        0.16,
        0.14,
        orange,
      );
    }
    box(x, y, top, 0.59, 0.91, 0.56, steel, 0.095);
    box(x, y, top + 0.17, 0.65, 0.92, 0.18, orange, 0.09);
    lamp(x, y, top + 0.37, 0.108, tick < 32 ? warm : red);
    box(x, y - 0.42, 0.88, 0.48, 0.05, 0.13, gold);
  }
  const segments = Math.ceil(span / 0.5);
  for (const side of sides) {
    const v = y + side * 0.31;
    for (let i = 0; i < segments; i++) {
      const x = (i / segments - 0.5) * span;
      const dz = i % 2 ? 0.22 : -0.22;
      beam([x, v, top + dz], [x + span / segments, v, top - dz], 0.084, 0.084, tangerine);
    }
    for (const dz of [-0.24, 0.24]) box(0, v, top + dz, span, 0.18, 0.14, orange);
    box(0, v, top + 0.34, span, 0.09, 0.079, steel);
    const x = offset + side * 0.32;
    pipe([x, y, top - 0.15], [x, y, height], 0.038, black, 6);
    pipe([x, y + 0.19, top - 0.15], [x, y + 0.19, height], 0.035, steel, 6);
  }
  box(offset, y, top + 0.48, 1.09, 1.14, 0.25, iron, 0.15);
  box(offset, y, top + 0.62, 0.94, 1.01, 0.28, gold, 0.09);
  grille(offset, y, top + 0.76, 0.66, 0.77);
  box(offset, y, top - 0.07, 0.86, 0.94, 0.47, steel, 0.07);
  box(offset, y - 0.49, top - 0.07, 0.56, 0.055, 0.15, glow(cyan));
  box(offset, y, height, 1.08, 1.54, 0.19, gold, 0.075);
}

function hangar(x, y, w, d, vaulted) {
  const eave = vaulted ? 2.92 : 2.59;
  const front = y - d / 2;
  const edge = w / 2 - 0.16;
  const center = vaulted ? edge - 0.73 : 0;
  box(x, y + d / 2 - 0.14, eave / 2 + 0.09, w, 0.29, eave - 0.31, iron);
  for (const sign of sides) {
    const u = x + sign * edge;
    box(u, y, (eave + 0.3) / 2, 0.29, d, eave - 0.3, steel);
    box(u, y, 0.58, 0.47, d + 0.14, 0.63, iron, 0.05);
    for (let i = 0; i < 12; i++)
      box(
        u + sign * 0.15,
        front + ((i + 0.5) * d) / 12,
        (eave + 0.36) / 2,
        0.093,
        0.098,
        eave - 0.36,
        alloy,
      );
    box(u + sign * 0.19, y, 2.05, 0.12, d * 0.76, 0.57, iron);
    box(u + sign * 0.27, y, 2.05, 0.061, d * 0.67, 0.24, glow(warm));
    for (let j = 0; j <= 4; j++) {
      const v = front + (d * j) / 4;
      box(u, v, eave / 2 + 0.13, 0.47, 0.26, eave - 0.1, j ? steel : white);
      box(u, v, 0.73, 0.58, 0.41, 0.83, j ? iron : orange, 0.041);
      box(u, v, 0.98, 0.59, 0.42, 0.083, gold, 0.05);
    }
    beam([u, y, eave], [x + sign * center, y, eave + 0.64], d, 0.18, concrete);
    for (let j = 0; j <= 8; j++) {
      const v = front + (j * d) / 8;
      beam(
        [u + sign * 0.21, v, eave - 0.11],
        [x + sign * center, v, eave + 0.68],
        j ? 0.12 : 0.33,
        j ? 0.18 : 0.41,
        j ? alloy : white,
      );
    }
  }
  if (vaulted) {
    box(x, y, eave + 0.65, 2 * center + 0.09, d, 0.22, concrete);
    for (let j = 0; j <= 8; j++)
      box(
        x,
        front + (j * d) / 8,
        eave + 0.73,
        2 * center + 0.19,
        j ? 0.12 : 0.33,
        j ? 0.18 : 0.41,
        j ? alloy : white,
      );
    for (const sign of sides) box(x + sign * 0.74, y, eave + 0.79, 0.14, d, 0.18, iron);
    for (let j = 0; j < 5; j++)
      box(
        x,
        front + 0.15,
        eave + 0.46 - j * 0.16,
        2 * center + 0.63,
        0.13,
        0.16,
        j % 2 ? iron : steel,
      );
  } else {
    box(x, y, eave + 0.69, 0.25, d + 0.1, 0.24, steel);
  }
  box(x, front - 0.06, eave + 0.7, 0.98, 0.33, 0.47, orange, 0.04);
  box(x, front + 0.16, eave - 0.39, 1.96, 0.33, 0.27, iron);
  box(x, front - 0.02, eave - 0.39, 1.27, 0.06, 0.13, glow(warm));
  container(x - 0.59, front + 1.05, 0.3);
  container(x + 0.54, front + 1.52, 0.3, gold);
  container(x + 0.54, front + 1.52, 1.15, tangerine);
}

function silo(x, y, h, t) {
  const r = 0.86;
  cyl(x, y, h / 2, r, h, white, 24);
  cyl(x, y, h + 0.34, r, 0.69, white, 24, 0.44);
  cyl(x, y, h + 0.73, 0.53, 0.16, steel, 20);
  cyl(x, y, h - 0.68, r + 0.017, 0.54, orange, 24);
  for (let j = 0; j <= 4; j++) cyl(x, y, (h * j) / 4, r + 0.035, 0.075, steel, 24);
  pipe([x + 0.43, y - 0.79, 0.4], [x + 0.43, y - 0.79, h], 0.064, iron, 7);
  box(x + 0.65, y - 0.64, h - 1.81, 0.14, 0.11, 1.35, iron);
  box(x + 0.68, y - 0.68, h - 1.81, 0.088, 0.069, 0.94, glow(cyan));
  pipe([x, y, h + 0.69], [x, y, h + 1.16], 0.14, steel, 12);
  lamp(x, y, h + 1.29, 0.081, sin(TAU * t) > 0 ? red : warm);
}

function dispatchCabin(x, y, h) {
  box(x, y, h / 2, 1.34, 1.45, h, concrete, 0.21);
  box(x, y, h - 0.88, 1.62, 1.61, 0.27, iron, 0.12);
  box(x, y, h - 0.44, 1.53, 1.56, 0.62, glass, 0.17);
  for (let j = -1; j <= 1; j++)
    box(x + j * 0.38, y - 0.79, h - 0.43, 0.29, 0.047, 0.34, glow(warm));
  box(x, y, h - 0.09, 1.72, 1.68, 0.17, white, 0.14);
  grille(x, y, h + 0.02, 0.91, 0.92);
  for (const sign of sides) {
    box(x + sign * 0.67, y, h * 0.46, 0.12, 0.44, h * 0.7, steel);
    box(x + sign * 0.74, y, h * 0.46, 0.051, 0.21, h * 0.7, tangerine);
  }
  for (let j = 0; j < 5; j++) box(x + 0.714, y, 0.77 + j * 0.47, 0.14, 0.79, 0.14, iron);
  box(x + 0.77, y + 0.35, h * 0.37, 0.08, 0.11, h * 0.6, gold);
  box(x + 0.77, y - 0.35, h * 0.37, 0.08, 0.11, h * 0.6, gold);
  pipe([x + 0.52, y + 0.38, h], [x + 0.52, y + 0.38, h + 1.09], 0.051, steel, 6);
  lamp(x + 0.52, y + 0.38, h + 1.13, 0.086, red);
}

export default function model(s, t) {
  const width = [5.89, 6.63, 7.79, 8.82, 11.59][s];
  const depth = [5.14, 6.61, 7.63, 8.21, 8.59][s];
  const front = -depth / 2;
  box(0, 0, 0.12, width, depth, 0.24, iron, 0.43);
  box(0, 0, 0.26, width - 0.09, depth - 0.08, 0.078, concrete, 0.41);
  for (const sign of sides) {
    box(sign * 1.11, front + 1.62, 0.313, 0.059, 3.17, 0.025, gold);
    for (let i = 0; i < 5; i++)
      box(sign * (0.15 + i * 0.18), front + 0.17, 0.313, 0.077, 0.27, 0.023, white);
  }

  for (const sign of sides) {
    for (let j = 0; j < 6; j++) {
      const x = sign * (width * 0.42 - j * 0.13);
      box(x, front + 0.29, 0.313, 0.13, 0.19, 0.022, j % 2 ? black : gold);
    }
    const x = sign * (width / 2 - 0.52);
    for (let j = 0; j < 3; j++) {
      const z = front + 1.73 + j * 0.32;
      box(x, z, 0.314, 0.61, 0.19, 0.023, steel);
    }
    box(sign * (width / 2 - 0.18), 0.27, 0.314, 0.061, depth - 1.87, 0.029, gold);
  }
  if (s === 0) {
    for (let i = -1; i < 2; i++) container(i * 1.19, 1.18, 0.3, i ? orange : steel);
    container(-1.19, 1.18, 1.16, tangerine);
    container(0, 1.18, 1.16, gold);
    rail(-2.39, 2.24, 2.39, 2.24, 0.32);
    gantry(-1.01, width - 1.24, 3.22, t);
    return;
  }
  const terminal = s === 4;
  const y = front + 4.04;
  if (terminal) {
    for (const sign of sides) hangar(sign * 2.18, y, 4.03, 3.65, true);
    dispatchCabin(-4.81, 1.59, 4.52);
    for (let i = 0; i < 2; i++) container(4.96, 0.67, 0.32 + i * 0.86);
  } else {
    hangar(s >= 2 ? -0.98 : 0, y, s >= 2 ? 4.64 : 4.16, 3.71, s >= 2);
    if (s >= 2) {
      dispatchCabin(2.42, 0.89, 4.2);
      if (s === 2) {
        container(2.47, 2.71, 0.31, tangerine);
        rail(-2.44, 3.17, 1.29, 3.17, 0.32);
      }
      container(2.39, -0.92, 0.31);
      if (s === 3) container(2.39, -0.92, 1.16, steel);
    }
  }
  if (s >= 3) {
    const count = terminal ? 5 : 3;
    const h = terminal ? 5.93 : 5.47;
    const v = depth / 2 - 1.07;
    for (let j = 0; j < count; j++) silo((j + 0.5 - count / 2) * 1.96, v, h, t + 0.2 * j);
    if (!terminal) {
      container(3.43, 2.94, 0.32, steel);
      container(3.43, 2.94, 1.16, tangerine);
    }
    const end = (count - 1) * 0.98;
    pipe([-end, v, h + 1.13], [end, v, h + 1.13], 0.132, steel, 10);
    for (let j = 0; j < count - 1; j++)
      pipe(
        [-end + j * 1.96 + 0.76, v, h + 1.13],
        [-end + j * 1.96 + 1.14, v, h + 1.13],
        0.166,
        gold,
        10,
      );
  }
  gantry(front + 1.04, width - 1.14, [0, 3.76, 4.31, 4.6, 4.86][s], t);
}
