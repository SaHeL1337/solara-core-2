import {
  box,
  beam,
  pipe,
  cyl,
  group,
  glow,
  lamp,
  rail,
  grille,
  TAU,
  warm,
  gold,
  copper,
  black,
  iron,
  steel,
  alloy,
  white,
  orange,
  cyan,
  sin,
  cos,
  fan,
  tri,
  quad,
} from "./kit.mjs";
import { cab, mast, drum, truss, frame, crate, servo } from "./works.mjs";
function crystal(x, y, z, r, h, lean) {
  // Six unequal shoulders and a second cleavage near the base. Darker
  // mineral inclusions at the foot leave the tips bright against the pit.
  const sides = [0x197e96, 0x78cad5, 0x219cac, 0x4ab7c5, 0x80e0e6, 0x3093ad];
  const caps = [0x7cedf1, 0xc0fbff, 0x42c8d5, 0x91e4eb, 0xd3ffff, 0x60cddd];
  const roots = [0x114559, 0x228798, 0x155970, 0x1d7083, 0x348b9a, 0x165876];
  const v = (j, k, w = 1) => {
    const a = (TAU * (j % 6)) / 6 + sin(x * 7 + y * 5) * 0.27;
    return [x + lean * h * k + r * w * cos(a), y + r * w * sin(a) + k * r * 0.18, z + h * k];
  };
  const tip = [x + lean * h + r * 0.19, y + r * 0.35, z + h];
  const shoulder = (j) => v(j, 0.74 + 0.086 * sin((j % 6) * 3.76 + x * 5), 0.86);
  const cut = (j) => v(j, 0.24 + 0.125 * cos((j % 6) * 2.34 + h), 1.04);
  for (let j = 0; j < 6; j++) {
    const m = (j + Math.floor(h * 12)) % 6;
    const a = shoulder(j),
      b = shoulder(j + 1),
      c = cut(j),
      d = cut(j + 1);
    quad(v(j, 0), v(j + 1, 0), d, c, roots[m]);
    tri(c, d, b, sides[m]);
    tri(c, b, a, sides[(m + 1) % 6]);
    tri(a, b, tip, caps[m]);
    if (h > 0.85) {
      beam(a, tip, 0.022, 0.021, caps[(m + 1) % 6]);
      if (j >= 3) beam(c, a, 0.021, 0.022, 0xd0ffff);
      if (m === 3 || m === 5) {
        const mid = a.map((value, i) => value * 0.38 + c[i] * 0.62);
        const edge = b.map((value, i) => value * 0.48 + d[i] * 0.52);
        beam(mid, edge, 0.014, 0.016, 0x9fe0dd);
      }
    }
  }
}

function tailings(r, s) {
  // Angular host rock, with veins breaking out along the ore seam.
  for (let j = 0; j < 62; j++) {
    const a = j * 2.39,
      b = 0.35 + (r - 1.26) * (((j * 79) % 83) / 83);
    const x = b * cos(a),
      y = 0.32 + 0.91 * b * sin(a);
    if (s >= 2 && y < -0.48 && Math.abs(x) < (s === 4 ? 1.64 : 0.68)) continue;
    const w = 0.155 + 0.067 * (j % 4);
    group(
      x,
      y,
      0.44,
      a,
      () => {
        cyl(0, 0, 0.03, w, 0.26 + w * 0.6, j % 3 ? iron : steel, 5, w * 0.61);
      },
      0.22 * cos(a),
      0.25 * sin(a),
    );
    if (j % 4 === 0)
      crystal(x, y, 0.49, 0.11 + 0.036 * (j % 3), 0.38 + 0.19 * sin(a), 0.56 * cos(a));
  }
  for (const m of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const x = m * ((s === 4 ? 1.68 : 0.77) + i * 0.135);
      crystal(
        x,
        -r * 0.31 + 0.14 * sin(i),
        0.51,
        0.123 + 0.04 * (i % 2),
        0.54 + 0.21 * (i % 3),
        m * 0.31,
      );
    }
  }
}

function arm(m, x, y, h, t) {
  group(x, y, 0, 0, () => {
    drum(0, 0, 0.26, 0.56, 1.08, steel, 16);
    // Keep the forearm rigid. At the bottom of its stroke the chisel
    // meets the tip of a dedicated vein beneath the hydraulic head.
    const pitch = -0.15 + 0.275 * cos(TAU * t);
    const reach = 1.46;
    const veinX = m * (0.38 + reach * cos(-0.425));
    const veinHeight = h + reach * sin(-0.425) - 1.11 - 0.47;
    const radius = 0.37;
    const lean = -m * 0.121;
    crystal(
      veinX - lean * veinHeight - radius * 0.19,
      -radius * 0.35,
      0.49,
      radius,
      veinHeight,
      lean,
    );
    const a = [0, 0, 1.5],
      b = [0.38 * m, 0, h],
      d = [m * (0.38 + reach * cos(pitch)), 0, h + reach * sin(pitch)];
    frame(a, b, 0.42);
    frame(b, d, 0.36);
    // Paired hydraulic rams and a hose that flexes with the hammer.
    for (const side of [-1, 1]) {
      const foot = [m * 0.24, side * 0.17, 1.52];
      const wrist = [m * 1.12, side * 0.17, (b[2] + d[2]) * 0.5 - 0.09];
      const joint = foot.map((value, i) => value * 0.43 + wrist[i] * 0.57);
      pipe(foot, joint, 0.106, iron, 10);
      pipe(joint, wrist, 0.067, alloy, 10);
      pipe(joint, [joint[0] + m * 0.052, joint[1], joint[2] + 0.073], 0.116, gold, 10);
    }
    const hose = (u) => [
      m * (0.4 + 1.4 * u),
      -0.13,
      h + 0.22 + 0.26 * sin(Math.PI * u) + (d[2] - h) * u,
    ];
    for (let i = 0; i < 9; i++) pipe(hose(i / 9), hose((i + 1) / 9), 0.056, iron, 8);
    box(0, -0.55, 1.02, 0.37, 0.11, 0.21, black, 0.03);
    box(0, -0.614, 1.02, 0.29, 0.035, 0.092, glow(warm));
    pipe([0, -0.235, 1.53], [b[0], -0.235, b[2]], 0.052, steel, 8);
    for (const p of [a, b, d]) servo(...p, 0.29);
    const [X, Y, Z] = d;
    pipe([X, Y, Z - 0.09], [X, Y, Z - 0.66], 0.18, iron, 8, 0.127);
    pipe([X, Y, Z - 0.64], [X, Y, Z - 1.11], 0.12, alloy, 8, 0.02);
    cyl(X, Y, Z - 0.58, 0.19, 0.16, orange, 12);
    if (cos(TAU * t) < -0.77) {
      lamp(X, Y, Z - 1.08, 0.12, cyan);
      const phase = ((t + 0.61) % 1) * 4.45;
      for (let j = 0; j < 5; j++) {
        const a = (TAU * j) / 5;
        lamp(
          X + cos(a) * phase * 0.46,
          Y + sin(a) * phase * 0.46,
          Z - 1.06 + 0.29 * sin(phase * Math.PI),
          0.039,
          cyan,
        );
      }
    }
  });
}
function conveyor(x, start, end, t) {
  const run = end - start;
  group(x, start, 0.34, 0, () => {
    box(0, run / 2, 0, 1.33, run, 0.52, iron, 0.07);
    for (const m of [-1, 1]) {
      box(0.63 * m, run / 2, 0.27, 0.11, run, 0.17, orange);
      for (let i = 0; i < run; i++) box(0.68 * m, i + 0.17, 0, 0.08, 0.23, 0.47, alloy);
    }
    // The breaker hood hides the belt return and feeds the next load.
    box(0, run, 0.55, 1.51, 0.44, 0.98, iron, 0.12);
    box(0, run, 1.06, 1.56, 0.52, 0.14, orange, 0.078);
    for (const m of [-1, 1]) {
      box(m * 0.626, run - 0.215, 0.658, 0.179, 0.15, 0.78, alloy, 0.041);
      box(m * 0.626, run - 0.295, 0.932, 0.12, 0.034, 0.105, glow(warm));
    }
    for (let i = 0; i < 12; i++) {
      const y = (run * ((i + 12 - 3 * t) % 12)) / 12;
      box(0, y, 0.27, 1.12, run / 14, 0.063, steel);
      if (i % 3 === 0) {
        crystal(0.07, y, 0.3, 0.184, 0.38, -0.23);
        crystal(-0.25, y, 0.3, 0.155, 0.295, -0.32);
        crystal(0.32, y, 0.3, 0.113, 0.24, 0.14);
      }
    }
    for (const m of [-1, 1]) {
      box(0.64 * m, 0, 0.46, 0.17, 0.42, 0.81, steel, 0.045);
      box(0.64 * m, -0.23, 0.57, 0.119, 0.054, 0.43, orange);
      pipe([0.725 * m, 0.12, 0.17], [0.725 * m, run, 0.17], 0.068, alloy, 8);
    }
    box(0, 0, 0.49, 1.56, 0.31, 0.52, black, 0.07);
    box(0, 0, 0.866, 1.54, 0.35, 0.24, white, 0.05);
    box(0, -0.16, 0.65, 0.79, 0.07, 0.07, glow(warm));
    for (let i = -2; i <= 2; i++) box(i * 0.19, -0.17, 0.368, 0.12, 0.075, 0.22, steel);
  });
}
export default function mine(s, t) {
  const r = 2.47 + s * 0.47,
    h = 2.74 + s * 0.63;
  box(0, 0.39, 0.18, r * 2, r * 1.43, 0.36, iron, 0.76);
  box(0, 0.39, 0.34, r * 2 - 0.18, r * 1.43 - 0.13, 0.15, steel, 0.71);
  tailings(r, s);
  for (let i = 0; i < 7 + s * 2; i++) {
    const a = i * 2.39,
      b = 0.53 + (r - 2.1) * (i % 5) * 0.24;
    crystal(
      b * cos(a),
      0.19 + 0.78 * b * sin(a),
      0.47,
      0.38 + 0.072 * (i % 3),
      1.01 + 0.44 * (i % 4) + 0.125 * s,
      0.22 * cos(a) + 0.11,
    );
  }
  crystal(-0.23, 0.21, 0.53, 0.74, 2.88 + s * 0.4, 0.26);
  for (let m of [-1, 1]) {
    box(m * (r - 0.38), 0.22, 0.5, 0.92, r * 1.42, 0.97, white, 0.21);
    box(m * (r - 0.38), 0.22, 0.91, 0.98, r * 1.33, 0.16, iron, 0.11);
    rail(m * (r - 0.42), -0.64 * r + 0.32, m * (r - 0.42), r * 0.56, 0.99);
    const Y = 0.22 - r * 0.71;
    box(m * (r - 0.38), Y, 0.48, 0.52, 0.085, 0.73, iron, 0.06);
    for (let j = 0; j < 4; j++)
      box(m * (r - 0.38), Y - 0.062, 0.26 + j * 0.122, 0.41, 0.06, 0.053, steel);
    box(m * (r - 0.38), Y - 0.046, 0.84, 0.48, 0.11, 0.08, glow(warm));
    for (let j = 0; j < 3; j++)
      box(m * (r + 0.084), Y + 0.38 + j * 0.53, 0.46, 0.075, 0.12, 0.87, j === 0 ? orange : steel);
    pipe([m * (r + 0.09), Y + 0.09, 0.69], [m * (r + 0.09), r * 0.78, 0.69], 0.065, copper);
    for (let j = 0; j < 3; j++) {
      const y = Y + 0.46 + j * 0.41;
      box(m * (r - 0.35), y, 1.03, 0.55, 0.31, 0.098, steel, 0.042);
      box(m * (r - 0.35), y, 1.096, 0.44, 0.17, 0.05, iron);
    }
    if (m === -1 || s >= 2) arm(-m, m * (r - 0.33), -0.13 * r, h, t + m * 0.21);
    else {
      crate(r - 0.34, -0.29, 1.01);
      crate(r - 0.34, 0.33, 1.01);
    }
    if (s < 2) {
      box(m * 0.81, -r * 0.62 + 0.4, 0.34, 1.58, 0.72, 0.68, iron, 0.12);
      box(m * 0.81, -r * 0.62 + 0.4, 0.69, 1.5, 0.65, 0.14, alloy, 0.09);
      for (let j = 0; j < 4; j++)
        box(
          m * (0.32 + 0.31 * j),
          -r * 0.62 + 0.018,
          0.38,
          0.15,
          0.092,
          0.38,
          j === 0 ? orange : steel,
        );
      rail(m * 0.14, -r * 0.62 + 0.084, m * 1.41, -r * 0.62 + 0.084, 0.756, 0.27);
      crate(m * 0.83, -r * 0.62 + 0.34, 0.77);
    }
  }
  if (s >= 1) {
    cab(r - 1.2, r * 0.57, 1, 1.89, 1.4, 1.78);
    mast(r - 0.75, r * 0.63, 2.95, t);
    if (s < 3) drum(0.32, r * 0.58, 0.56, 0.58, 1.39, orange, 16);
  }
  if (s >= 2) {
    for (const i of s === 4 ? [-1, 1] : [0]) conveyor(i * 0.98, -r * 0.96, -0.54, t);
    for (let m of [-1, 1]) {
      const X = m * (r - 0.96);
      drum(X, -r * 0.53, 0.39, 0.52, 0.78, white, 16);
      fan(X, -r * 0.53, 1.32, 0.37, t);
    }
  }
  if (s >= 3) {
    for (const m of [-1, 1]) {
      const X = m * (r - 0.71);
      frame([X, r * 0.57, h - 0.47], [X * 0.74, r * 0.57, h + 0.36], 0.63, white);
      box(X, r * 0.57, h * 0.53, 1.17, 1.35, h, iron, 0.24);
      for (let j = 0; j < 4; j++)
        box(X, r * 0.57, 1.69 + j * 0.82, 1.21, 1.42, 0.19, j % 2 ? steel : orange, 0.22);
    }
    truss(0, r * 0.57, h - 0.01, (r - 0.71) * 2, 0.66, 1.14);
    rail(0.74 - r, r * 0.57 - 0.53, r - 0.74, r * 0.57 - 0.53, h + 0.39, 0.31);
    for (const m of [-1, 1]) {
      const X = m * (r - 0.71);
      box(X, r * 0.57 - 0.701, h * 0.57, 0.57, 0.127, h * 0.61, iron);
      for (let j = 0; j < 8; j++)
        box(X, r * 0.57 - 0.78, 1.49 + j * 0.33, 0.415, 0.105, 0.094, j === 7 ? glow(warm) : alloy);
      grille(X, r * 0.57, h * 1.031, 0.8, 0.68);
      for (let j = 0; j < 2; j++) {
        const Y = r * 0.57 - 0.29 * j;
        pipe([X, Y, h + 0.16], [X, Y, h + 0.65], 0.125, steel);
        pipe([X, Y, h + 0.65], [0.54, Y, h + 0.65], 0.125, j ? alloy : copper);
      }
    }
    cab(0.87, r * 0.55, h + 0.4, 2.55, 1.62, 1.12);
    mast(1.48, r * 0.6, h + 1.6, t, 1.11);
  }
  if (s === 4) {
    for (let i = 0; i < 2; i++) {
      const x = -1.42 + i * 0.89;
      drum(x, r * 0.6, 0.43, 0.42, h + 0.19, white, 16);
      pipe([x, r * 0.6, h + 0.69], [x, r * 0.6, h + 1.26], 0.21, steel);
      pipe([x, r * 0.6, h + 1.26], [0, r * 0.6, h + 1.26], 0.19, steel);
    }
    box(0, -2.16, 0.83, 0.44, 2.16, 1.26, orange, 0.13);
    grille(0, -2.1, 1.48, 0.3, 1.56);
  }
}
