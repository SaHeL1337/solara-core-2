import {
  box,
  beam,
  cyl,
  pipe,
  group,
  quad,
  lamp,
  glow,
  TAU,
  sin,
  iron,
  white,
  orange,
  gold,
  warm,
  red,
} from "./kit.mjs";

const stone = 0xc3b69e;
const bronze = 0xb97721;
const marble = 0xfff1d7;
const basalt = 0x454451;
const sides = [-1, 1];

// A shallow flight of broad steps, with stone parapets and inset lamps.
function promenade(width, y, height, run) {
  const count = Math.ceil(height / 0.145);
  for (let i = 0; i < count; i++) {
    const h = ((i + 1) * height) / count;
    const d = run * (1 - i / count);
    box(0, y - d / 2, h / 2, width, d, h, stone);
  }
  for (const sign of sides) {
    const x = (sign * width) / 2;
    beam([x, y - run, 0.16], [x, y, height + 0.16], 0.26, 0.35, marble);
    for (const i of [0, 0.97]) {
      const z = i * height;
      const v = y - run * (1 - i);
      box(x, v, z + 0.24, 0.35, 0.38, 0.47, white, 0.07);
      box(x, v, z + 0.47, 0.36, 0.39, 0.07, bronze, 0.06);
      lamp(x, v, z + 0.53, 0.1);
    }
  }
}

function arcade(x, y, z, width, depth, h, count) {
  box(x, y, z + h / 2, width - 0.2, depth - 0.32, h, basalt, 0.18);
  box(x, y, z + 0.12, width, depth, 0.24, stone, 0.24);
  const step = (width - 0.58) / count;
  const front = y - depth / 2;
  for (let i = 0; i <= count; i++) {
    const u = x + step * (i - count / 2);
    box(u, front + 0.08, z + h / 2, 0.17, 0.29, h * 0.96, white, 0.035);
    box(u, front + 0.06, z + h - 0.26, 0.23, 0.28, 0.16, bronze);
    if (i < count) {
      box(u + step / 2, front + 0.11, z + h * 0.48, 0.046, 0.056, h - 0.79, bronze);
      box(u + step / 2, front + 0.15, z + h * 0.48, step - 0.31, 0.045, h - 0.85, glow(0xff9827));
    }
  }
  for (const sign of sides) {
    const u = x + sign * (width / 2 - 0.1);
    for (let i = 0; i < 3; i++) {
      const v = y + ((i - 1) * (depth - 0.72)) / 3;
      box(u, v, z + h / 2, 0.15, 0.24, h, stone);
      box(u, v + 0.25, z + h / 2, 0.05, 0.16, h - 0.76, glow(warm));
    }
  }
  box(x, y, z + h - 0.15, width + 0.08, depth + 0.08, 0.14, bronze, 0.21);
  box(x, y, z + h, width + 0.18, depth + 0.18, 0.23, white, 0.25);
  box(x, y, z + h + 0.12, width - 0.22, depth - 0.22, 0.07, basalt, 0.18);
  const n = Math.round(width / 0.68);
  for (let j = 0; j < n; j++)
    box(
      x + ((j + 0.5 - n / 2) * (width - 0.31)) / n,
      y,
      z + h + 0.147,
      (width - 0.31) / n - 0.039,
      depth - 0.38,
      0.058,
      j % 3 ? 0xb0977e : 0xaa9985,
      0.06,
    );
  for (const sign of sides) {
    const u = x + sign * (width / 2 - 0.48);
    box(u, y, z + h + 0.2, 0.44, depth * 0.54, 0.13, basalt, 0.09);
    for (let j = -2; j <= 2; j++)
      box(u, y + j * 0.093 * depth, z + h + 0.27, 0.37, depth * 0.072, 0.038, bronze);
  }
}

function grove(x, y, z, length) {
  box(x, y, z + 0.11, length, 0.86, 0.22, marble, 0.17);
  box(x, y, z + 0.22, length - 0.12, 0.7, 0.09, 0x566e24, 0.14);
  const n = Math.round(length / 0.51);
  for (let j = 0; j < n; j++) {
    const u = x + ((j + 0.5 - n / 2) * (length - 0.1)) / n;
    const h = 0.7 + 0.21 * sin(j * 4 + x);
    cyl(u, y, z + 0.26 + h / 2, 0.22, h, 0x395b2c, 7, 0.03);
    cyl(u, y, z + 0.36, 0.12, 0.2, 0x53763b, 7, 0.22);
  }
}

function tower(x, y, z, width, h) {
  const w = width;
  const front = y - w * 0.5;
  box(x, y, z + h * 0.4, w, w, h * 0.8, stone, w * 0.22);
  box(x, y, z + h * 0.475, w * 0.72, w * 0.81, h * 0.95, marble, w * 0.14);
  box(x, y, z + h * 0.5, w * 0.43, w * 0.64, h, bronze, w * 0.08);
  // A single continuous gold lightwell behind a graduated stone frame.
  box(x, front - 0.025, z + h * 0.46, w * 0.4, 0.25, h * 0.92, bronze);
  box(x, front - 0.16, z + h * 0.45, w * 0.14, 0.04, h * 0.88, glow(0xff9421));
  const n = Math.round(h / 0.33);
  for (let j = 0; j < n; j++)
    box(x, front - 0.19, z + ((j + 0.5) * 0.86 * h) / n, w * 0.19, 0.04, 0.036, bronze);
  for (const sign of sides) {
    const a = x + sign * w * 0.23;
    const b = x + sign * w * 0.41;
    const k = x + sign * w * 0.5;
    box(a, front, z + h * 0.44, w * 0.11, 0.41, h * 0.88, white);
    beam([a, front, z + h * 0.86], [a, y - w * 0.19, z + h * 0.95], w * 0.11, 0.22, white);
    box(b, front + w * 0.18, z + h * 0.36, w * 0.13, w * 0.41, h * 0.72, marble);
    box(b, front + w * 0.06, z + h * 0.31, w * 0.06, w * 0.23, h * 0.62, bronze);
    box(k, y, z + h * 0.41, w * 0.055, w * 0.22, h * 0.82, bronze);
    box(k + sign * 0.03, y, z + h * 0.39, w * 0.04, w * 0.09, h * 0.78, glow(warm));
  }
  cyl(x, y, z + h + 0.22, 0.089, 0.56, gold, 8, 0.019);
}

// Two ceremonial pennants rippling in the same gusts.
function banner(x, y, z, h, t) {
  const width = 0.5;
  box(x, y, z + h + 0.1, width + 0.15, 0.16, 0.11, bronze);
  const edge = (i, j) => {
    const u = i * 0.5;
    const v = j / 5;
    return [
      x + (u - 0.5) * width + v * 0.049 * sin(TAU * (v - t)),
      y - v * (0.13 + 0.115 * sin(TAU * (1.2 * v - t) + u)),
      z + h + 0.1 - v * (h - (i === 1 ? 0.23 : 0)),
    ];
  };
  for (let j = 0; j < 5; j++) {
    for (let i = 0; i < 2; i++)
      quad(edge(i, j), edge(i + 1, j), edge(i + 1, j + 1), edge(i, j + 1), j === 1 ? gold : orange);
  }
}

function aerial(x, y, z, t) {
  cyl(x, y, z + 0.14, 0.32, 0.28, basalt, 12, 0.2);
  cyl(x, y, z + 0.32, 0.21, 0.23, gold, 12);
  group(x, y, z + 0.57, t * TAU, () => {
    pipe([0, 0.12, -0.07], [0, -0.09, 0.09], 0.13, white, 20, 0.43);
    pipe([0, -0.1, 0.095], [0, -0.12, 0.11], 0.37, bronze, 20);
    pipe([0, 0, 0], [0, -0.33, 0.29], 0.036, iron, 8);
    lamp(0, -0.33, 0.29, 0.066);
  });
}

function capitol(s, t) {
  const width = [5.36, 7.01, 8.86, 9.5, 10.1][s];
  const depth = [3.58, 4.1, 5.48, 5.9, 6.29][s];
  const height = [0.42, 0.64, 0.98, 1.24, 1.51][s];
  const front = -depth / 2;
  const run = height * 1.68;
  box(0, 0, 0.15, width, depth, 0.3, basalt, 0.53);
  box(0, 0, height / 2 + 0.1, width - 0.14, depth - 0.14, height - 0.17, stone, 0.48);
  box(0, 0, height, width + 0.09, depth + 0.07, 0.17, white, 0.46);
  for (const sign of sides) {
    const count = 2 + s * 2;
    for (let j = 0; j < count; j++) {
      const x = sign * (1.51 + ((j + 0.5) * (width / 2 - 2.12)) / count);
      box(x, front + 0.071, height * 0.55, 0.24, 0.065, height * 0.42, basalt);
      box(x, front + 0.025, height * 0.55, 0.13, 0.051, height * 0.31, glow(warm));
    }
  }
  promenade(s > 1 ? 2.67 : 2.04, front + 0.13, height + 0.08, run + 0.12);

  const hall = width - (s > 1 ? 1.45 : 0.91);
  arcade(0, front + 2.04, height, hall, 2.56, 1.48, 2 * s + 6);
  box(0, front + 0.77, height + 0.9, 1.99, 0.94, 1.78, marble, 0.11);
  box(0, front + 0.31, height + 0.75, 1.36, 0.14, 1.26, basalt);
  box(0, front + 0.22, height + 0.71, 0.99, 0.08, 1.22, glow(warm));
  for (const sign of sides) box(sign * 0.53, front + 0.12, height + 0.7, 0.12, 0.16, 1.24, bronze);
  box(0, front + 0.15, height + 0.7, 0.079, 0.1, 1.24, bronze);
  box(0, front + 0.13, height + 1.4, 1.52, 0.44, 0.12, gold, 0.043);

  for (const sign of sides) {
    banner(sign * 1.13, front + 0.39, height + 0.52, 1.31, t);
    grove(sign * (width * 0.25 + 0.58), front + 0.44, height + 0.075, width / 2 - 1.65);
    if (s >= 1) arcade(sign * (width / 2 - 1.23), depth / 2 - 1.54, height, 2.26, 2.57, 2.23, 3);
    if (s >= 2) grove(sign * (hall / 2 - 1.06), front + 1.43, height + 1.62, 1.61);
    if (s >= 3)
      tower(sign * (width / 2 - 1.3), depth / 2 - 1.51, height + 1.83, 1.51, s === 4 ? 3.12 : 1.93);
    if (s === 4) {
      tower(sign * 1.83, 0.71, height + 2.92, 1.45, 3.74);
      box(sign * (width / 2 - 0.86), front + 0.34, height * 0.53, 0.44, 0.81, height, marble, 0.09);
    }
  }
  if (s === 1) {
    for (const sign of sides) grove(sign * 2.45, 0.84, height + 2.38, 1.53);
  }
  if (s >= 2) arcade(0, 0.57, height + 1.44, 5.21, 2.85, 1.74, 7);
  const z = height + (s >= 2 ? 3.19 : 1.46);
  const h = [0.97, 1.47, 1.76, 3.48, 5.39][s];
  tower(0, s < 2 ? 0.24 : 0.33, z, s < 2 ? 1.61 : 2.29, h);
  lamp(0, s < 2 ? 0.24 : 0.33, z + h + 0.53, 0.065, red);
  aerial(s < 2 ? 1.55 : 1.79, front + 1.31, height + 1.62, t);
}

export default function model(s, t) {
  group(0, 0, 0, 0.21, () => capitol(s, t));
}
