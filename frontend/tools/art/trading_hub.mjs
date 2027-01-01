import { ease } from "./timing.mjs";
import {
  aboveDeck,
  box,
  cyl,
  orb,
  arc,
  ring,
  pipe,
  group,
  quad,
  lamp,
  stairs,
  glow,
  TAU,
  sin,
  cos,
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
  copper,
} from "./kit.mjs";

const bronze = 0x985424;
const wall = 0xb8a181;
const deck = 0x666260;
const sides = [-1, 1];

// Each bay has two shop lights and one fabric awning, with a different roll of goods below.
function stall(angle, r, z, width, i) {
  group(0, 0, z, angle, () => {
    const y = -r;
    box(0, y - 0.26, 0.31, width, 0.66, 0.61, bronze, 0.069);
    box(0, y - 0.26, 0.62, width + 0.05, 0.71, 0.092, white);
    for (let j = -1; j <= 1; j++) {
      const w = width * 0.29;
      const h = 0.16 + 0.069 * cos(j * 3 + i);
      box(
        j * w,
        y - 0.31,
        0.66 + h / 2,
        w * 0.86,
        0.47,
        h,
        [orange, gold, steel, copper][(i + j + 1) % 4],
        0.03,
      );
    }
    for (let j = -2; j <= 2; j++) {
      box(j * width * 0.19, y - 0.601, 0.32, width * 0.16, 0.081, 0.41, i % 2 ? wall : copper);
      if (j % 2 === 0) box(j * width * 0.19, y - 0.651, 0.33, width * 0.11, 0.02, 0.21, bronze);
    }
    const edge = (j, sign) => {
      const u = j / 5;
      return [sign * width * (0.57 + u * 0.11), y + 0.04 - 0.86 * u, 1.59 - 0.39 * u ** 0.6];
    };
    for (let j = 0; j < 5; j++) {
      quad(edge(j, -1), edge(j, 1), edge(j + 1, 1), edge(j + 1, -1), i % 2 ? orange : 0xe85a11);
      for (const sign of sides) pipe(edge(j, sign), edge(j + 1, sign), 0.036, gold, 6);
    }
    box(0, y - 0.82, 1.15, width * 1.36, 0.061, 0.16, bronze);
    for (const sign of sides) {
      lamp(width * sign * 0.37, y - 0.71, 1.059, 0.059);
      pipe(
        [sign * width * 0.53, y - 0.59, 0.021],
        [sign * width * 0.53, y - 0.59, 1.23],
        0.043,
        bronze,
        7,
      );
    }
  });
}

function gallery(radius, z, height, count, shops) {
  const top = z + height;
  const step = TAU / count;
  cyl(0, 0, z + height / 2, radius, height, glass, 48);
  cyl(0, 0, z + 0.21, radius + 0.14, 0.41, wall, 48);
  cyl(0, 0, z + 0.36, radius + 0.18, 0.13, bronze, 48);
  cyl(0, 0, top - 0.14, radius + 0.21, 0.31, steel, 48, radius + 0.32);
  cyl(0, 0, top + 0.08, radius + 0.34, 0.33, white, 48, radius + 0.12);
  cyl(0, 0, top + 0.28, radius + 0.12, 0.11, bronze, 48);
  cyl(0, 0, top + 0.35, radius + 0.03, 0.06, deck, 48);
  for (let j = 0; j < count; j++) {
    const a = step * j;
    group(0, 0, z, a, () => {
      const y = -radius;
      const tiles = Math.max(2, Math.floor((radius * step) / 0.26));
      const w = (radius * step) / tiles;
      for (let k = 0; k < tiles; k++) {
        const d = ((k + 0.5 - tiles / 2) * step) / tiles;
        group(0, 0, 0, d, () => {
          box(
            0,
            y,
            height * 0.52,
            w * 0.86,
            0.044,
            height - 0.89,
            glow((k + j) % 3 ? 0xff8a15 : 0xffb835),
          );
          box(0, y - 0.029, height * 0.66, w, 0.038, 0.062, bronze);
        });
      }
      group(0, 0, 0, step / 2, () => {
        const prominent = j % 2 === 0;
        box(0, y - 0.094, height / 2, prominent ? 0.26 : 0.16, 0.29, height, wall, 0.032);
        box(0, y - 0.25, height / 2, 0.079, 0.042, height, bronze);
        box(
          0,
          y - 0.091,
          height + 0.074,
          prominent ? 0.38 : 0.092,
          0.61,
          0.42,
          prominent ? orange : bronze,
          0.041,
        );
      });
    });
    if (shops && j && (j <= 2 || j >= count - 2 || j === 3))
      stall(a, radius, z, Math.min(1.11, radius * step * 0.77), j);
  }
  ring(0, 0, top - 0.31, radius + 0.21, 0.051, gold, 48);
}

function portico(r, z) {
  const y = -r;
  box(0, y - 0.11, z + 0.72, 1.46, 0.34, 1.42, iron);
  box(0, y - 0.31, z + 0.65, 1.11, 0.14, 1.28, glow(warm));
  box(0, y - 0.39, z + 0.65, 0.09, 0.09, 1.31, bronze);
  box(0, y - 0.41, z + 1.44, 1.88, 0.89, 0.21, white, 0.097);
  box(0, y - 0.86, z + 1.45, 1.28, 0.11, 0.14, bronze);
  box(0, y - 0.93, z + 1.45, 0.58, 0.048, 0.061, glow(warm));
  for (const sign of sides) {
    box(sign * 0.72, y - 0.43, z + 0.67, 0.21, 0.59, 1.34, white, 0.051);
    box(sign * 0.72, y - 0.75, z + 0.67, 0.102, 0.089, 1.27, gold);
  }
  stairs(0, y - 1.75, 0, 1.61, z, 0.94);
}

function mezzanine(r, z) {
  for (let j = -2; j <= 3; j++)
    group(0, 0, z, (j * TAU) / 6, () => {
      const y = -r;
      box(0, y - 0.24, 0.84, 0.17, 0.33, 1.68, bronze);
      box(0, y - 0.26, 0.22, 0.42, 0.56, 0.46, white, 0.064);
      box(0, y - 0.26, 1.51, 0.36, 0.56, 0.34, white, 0.061);
      for (const sign of sides) {
        const start = sign * 0.25 - 1.74;
        const end = sign * 0.25 - 1.38;
        arc(0, 0, 0.19, r + 0.68, 0.12, steel, start, end, 6);
        for (let i = 0; i < 5; i++) {
          const a = start + (i + 0.5) * 0.2 * (end - start);
          const h = 0.13 + 0.051 * cos(i * 3);
          orb(
            (r + 0.68) * cos(a),
            (r + 0.68) * sin(a),
            0.32,
            0.15,
            0.15,
            h,
            [0x969722, 0x658032, 0x726822][i % 3],
            6,
          );
        }
      }
    });
}

function dockingRing(r, z, t) {
  cyl(0, 0, z + 0.041, r, 0.1, iron, 48);
  cyl(0, 0, z + 0.089, r - 0.23, 0.044, deck, 48);
  ring(0, 0, z + 0.11, r - 0.18, 0.035, gold, 48);
  ring(0, 0, z + 0.12, r - 0.96, 0.041, alloy, 48);
  for (let j = 0; j < 18; j++) {
    const a = (TAU * j) / 18;
    group(0, 0, z + 0.13, a, () => {
      const lit = t < 0.36 || t > 0.48;
      box(0, -r + 0.091, 0, 0.27, 0.084, 0.052, glow(lit ? cyan : 0x34728a));
      box(0, -r + 0.65, 0, 0.12, 0.31, 0.039, white);
    });
  }
}

function transceiver(x, y, z, height) {
  cyl(x, y, z + height * 0.18, 0.29, height * 0.36, iron, 12, 0.23);
  cyl(x, y, z + height * 0.33, 0.21, height * 0.51, alloy, 12, 0.15);
  cyl(x, y, z + height * 0.56, 0.19, 0.17, bronze, 12);
  cyl(x, y, z + height * 0.77, 0.081, height * 0.45, iron, 8, 0.027);
  lamp(x, y, z + height, 0.079, red);
}

// A fresh pallet comes up through the roof hatch between flights.
// The next courier lands over it, latches on, then departs to the right.
// The path is perpendicular to the view axis. The ship recedes towards
// the horizon at each end of the route, inside the portrait boundary.
function pallet(z) {
  box(0, 0, z + 0.235, 0.65, 0.98, 0.47, orange, 0.055);
  for (const side of sides) {
    box(0, side * 0.36, z + 0.235, 0.684, 0.075, 0.49, iron);
    box(side * 0.33, 0, z + 0.25, 0.03, 0.31, 0.13, white);
  }
  box(0, 0, z + 0.485, 0.55, 0.73, 0.045, gold);
}
function landingPad(s, r, roof, t) {
  const tick = t * 64;
  const leaving = tick < 23;
  const approach = leaving ? ease(tick, 6, 23) : 1 - ease(tick, 31, 54);
  const ascent = leaving ? ease(tick, 0, 9) : 1 - ease(tick, 52, 64);
  const distance = (leaving ? 1 : -1) * [2.64, 3.54, 4.14, 4.49, 4.97][s] * approach;
  const deckHeight = roof + 0.19;
  const yaw = Math.atan2(7, 16);
  group(0, 0, deckHeight, yaw, () => {
    group(0, -r, 0, TAU / 4, () => {
      box(0, 0, 0, 1.12, 1.47, 0.11, iron, 0.11);
      box(0, 0, 0.058, 0.79, 1.11, 0.031, black);
      for (const m of sides) {
        box(m * 0.495, 0, 0.069, 0.071, 1.24, 0.048, gold);
        for (const k of sides)
          lamp(m * 0.46, k * 0.65, 0.077, 0.061, tick > 23 && tick < 31 ? warm : cyan);
      }
      if (!leaving) aboveDeck(0.068, () => pallet(0.085 - 0.58 * (1 - ease(tick, 23, 31))));
    });
    if (approach >= 1) return;
    const size = 1 - approach ** 1.65;
    const height = 0.085 + ascent * 0.81 + approach * (1.46 + 0.19 * r);
    group(
      distance,
      -r,
      height,
      TAU / 4,
      () => {
        if (leaving) pallet(0);
        box(0, 0, 0.555, 0.73, 1.11, 0.135, steel, 0.05);
        box(0, 0, 0.775, 0.81, 1.62, 0.39, white, 0.21);
        box(0, -0.52, 0.916, 0.71, 0.68, 0.296, black, 0.17);
        box(0, -0.66, 0.947, 0.58, 0.39, 0.197, glass, 0.09);
        box(0, 0.27, 0.94, 0.74, 0.76, 0.19, orange, 0.064);
        box(0, 0.27, 1.04, 0.29, 0.72, 0.046, white);
        for (const side of sides) {
          const x = side * 0.49;
          box(x, 0, 0.72, 0.27, 1.27, 0.29, iron, 0.077);
          box(x, 0, 0.26, 0.079, 0.087, 0.52, alloy);
          box(x, 0, 0.019, 0.107, 0.66, 0.064, iron);
          for (const v of sides) {
            cyl(x, v * 0.47, 0.767, 0.19, 0.24, alloy, 12);
            cyl(x, v * 0.47, 0.9, 0.14, 0.049, black, 12);
            cyl(x, v * 0.47, 0.59, 0.12, 0.176, glow(cyan), 12, 0.15);
            if (ascent > 0.05)
              cyl(
                x,
                v * 0.47,
                0.508 - 0.16 * ascent,
                0.02,
                0.32 * ascent,
                glow(0x44bde6),
                12,
                0.11,
              );
          }
        }
      },
      0,
      0,
      size,
    );
  });
}

export default function model(s, t) {
  const radius = [1.73, 2.67, 3.34, 3.72, 4.3][s];
  const base = radius + 1.04;
  const z = s ? 0.44 : 0.29;
  cyl(0, 0, z * 0.37, base, z * 0.73, iron, 40);
  cyl(0, 0, z * 0.86, base, z * 0.29, wall, 40, base - 0.12);
  gallery(radius, z, 1.94, s ? 12 : 8, true);
  if (s > 0) portico(radius, z);
  else stall(0, radius, z, 1.24, 0);

  const first = z + 2.32;
  if (s < 2) {
    ring(0, 0, first, radius - 0.39, 0.053, gold, 38);
    cyl(0, 0, first + 0.031, radius - 0.82, 0.12, steel, 24);
    transceiver(-0.74, 0.77, first, s ? 1.63 : 1.14);
    if (s) {
      for (let j = 0; j < 8; j++)
        group(0, 0, first, (j * TAU) / 8, () => box(0, 1.99, 0.079, 0.31, 0.39, 0.073, gold));
      cyl(0, 0, first + 0.153, 1.38, 0.15, steel, 24, 1.21);
      transceiver(0.35, 0.96, first, 1.41);
    }
    landingPad(s, radius * 0.49, first + (s ? 0.065 : 0), t);
    return;
  }
  if (s === 2) {
    for (const sign of sides) {
      group(0, 0, first, sign * 2.45, () => {
        box(0, -2.35, 0.33, 1.31, 0.93, 0.61, orange, 0.14);
        box(0, -2.35, 0.66, 1.17, 0.72, 0.12, steel, 0.091);
        for (let i = -1; i <= 1; i++) box(i * 0.31, -2.35, 0.74, 0.2, 0.61, 0.051, white);
        lamp(0, -2.35, 0.82, 0.071, cyan);
      });
    }
  }
  const decks = s - 2;
  for (let j = 0; j < decks; j++) {
    const r = radius - (j + 1) * 0.98;
    const floor = first + j * 2.05;
    gallery(r, floor, 1.67, 12, false);
    mezzanine(r, floor);
  }
  const roof = first + 2.05 * decks;
  const apron = radius - decks * 0.98;
  dockingRing(apron, roof, t);
  cyl(0, 0, roof + 0.3, 1.08, 0.36, wall, 26, 0.94);
  cyl(0, 0, roof + 0.59, 0.88, 0.32, iron, 26);
  cyl(0, 0, roof + 0.64, 0.89, 0.1, glow(warm), 26);
  cyl(0, 0, roof + 0.82, 0.96, 0.19, white, 26, 0.72);
  for (const sign of sides) transceiver(sign * 0.73, 0.47, roof + 0.65, 1.43);
  for (const sign of sides) {
    group(sign * 0.61, -0.24, roof + 1.02, sign * 1.09, () => {
      pipe([0, 0, 0], [0, -0.29, 0.36], 0.081, iron, 8);
      pipe([0, -0.27, 0.33], [0, -0.49, 0.51], 0.13, white, 16, 0.41);
      pipe([0, -0.49, 0.51], [0, -0.52, 0.54], 0.34, bronze, 16);
      pipe([0, -0.51, 0.54], [0, -0.71, 0.72], 0.032, alloy, 7);
    });
  }
  transceiver(0, 0, roof + 0.92, 1.14 + s * 0.19);
  landingPad(s, apron - 0.65, roof, t);
}
