// Orthographic portraits in metres relative to each hull. +Y is aft, +Z is dorsal.
// The workshop captures one loop. Motors use integer tooth counts per loop.
import {
  TAU,
  sin,
  cos,
  box,
  cyl,
  orb,
  pipe,
  beam,
  tri,
  quad,
  group,
  grille,
  lamp,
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
  glow,
} from "./kit.mjs";

const sides = [-1, 1];
const enamel = 0xcac1ab;
const bronze = 0x965328;
const amber = 0xe89939;
const slate = 0x425262;
const ceramic = 0xe9dbc1;
const electric = 0x72e7ff;
const sun = 0xffc15a;
const pulse = (t) => 0.5 - 0.5 * cos(TAU * t);
const forward = (x, y, z, r, length, c, n = 16, rt = r) =>
  pipe([x, y, z], [x, y - length, z], r, c, n, rt);

// Lofted hull stations [longitudinal position, beam, height, keel offset,
// transverse offset, chamfer]. A flattened octagon leaves wide faces for armour.
function section([y, w, h, z = 0, x = 0, k = 0.22]) {
  const b = w / 2,
    a = b * (1 - 2 * k),
    f = h / 2,
    e = f * (1 - 2 * k);
  return [
    [-a, f],
    [a, f],
    [b, e],
    [b, -e],
    [a, -f],
    [-a, -f],
    [-b, -e],
    [-b, e],
  ].map(([dx, dz]) => [x + dx, y, z + dz]);
}
function hull(stations, c) {
  let prev;
  for (const station of stations) {
    const next = section(station);
    if (prev) {
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        quad(prev[i], prev[j], next[j], next[i], Array.isArray(c) ? c[i] : c);
      }
    } else
      for (let i = 2; i < 8; i++) tri(next[0], next[i - 1], next[i], Array.isArray(c) ? c[0] : c);
    prev = next;
  }
  for (let i = 2; i < 8; i++) tri(prev[0], prev[i - 1], prev[i], Array.isArray(c) ? c[0] : c);
}
function shell(y, len, x, z, w, h, c, k = 0.17) {
  hull(
    [
      [y - len / 2, w, h, z, x, k],
      [y + len / 2, w, h, z, x, k],
    ],
    c,
  );
}
function drum(x, y, z, r, len, c) {
  forward(x, y + len / 2, z, r, len, c);
}
function collar(x, y, z, r, len, c) {
  drum(x, y, z, r, len, c);
  drum(x, y - len * 0.38, z, r * 1.03, len * 0.12, alloy);
}
function beacon(x, y, z, t, c = red, r = 0.05) {
  lamp(x, y, z, r * (0.66 + 0.6 * pulse(t) ** 6), pulse(t) > 0.84 ? warm : c);
}
function mast(x, y, z, h, t) {
  cyl(x, y, z + h * 0.13, h * 0.085, h * 0.26, iron, 10, h * 0.05);
  cyl(x, y, z + h * 0.59, h * 0.028, h * 0.82, white, 8, h * 0.013);
  cyl(x, y, z + h * 0.6, h * 0.055, h * 0.08, copper, 8);
  beacon(x, y, z + h, t, red, h * 0.033);
}
function windows(x, y, z, n, pitch, width = 0.12) {
  for (let i = 0; i < n; i++) {
    box(
      x,
      y + pitch * (i - (n - 1) / 2),
      z,
      0.035,
      pitch * 0.68,
      width,
      i % 5 === 3 ? amber : glow(sun),
    );
  }
}

// Vectoring engines. The insulated white skin stops at a finned heat exchanger.
// The core and plume lengths breathe separately to keep clustered engines distinct.
function engine(x, y, z, r, t) {
  group(x, y, z, 0, () => {
    const band = (yy, rr, len, c) => drum(0, yy * r, 0, r * rr, r * len, c);
    band(-1.28, 1, 2.4, iron);
    band(-1.9, 1.13, 0.97, enamel);
    band(-1.22, 1.11, 0.22, orange);
    band(-0.75, 1.05, 0.48, steel);
    for (let i = 0; i < 12; i++)
      group(
        0,
        0,
        0,
        0,
        () => box(0, -0.63 * r, 1.01 * r, 0.18 * r, 0.85 * r, 0.15 * r, alloy),
        0,
        (TAU * i) / 12,
      );
    band(-0.18, 0.92, 0.16, glow(amber));
    forward(0, 0.35 * r, 0, 1.02 * r, 0.48 * r, iron, 20, 0.78 * r);
    band(0.32, 1.05, 0.13, steel);
    band(0.38, 0.84, 0.15, glow(amber));
    const flame = 2.31 + 0.8 * pulse(t * 2) + 0.27 * sin(TAU * 5 * t);
    forward(0, (flame + 0.4) * r, 0, 0.018 * r, flame * r, glow(0xff7322), 16, 0.56 * r);
    forward(
      0,
      (flame * 0.66 + 0.4) * r,
      0,
      0.036 * r,
      flame * 0.66 * r,
      glow(0xffb729),
      16,
      0.72 * r,
    );
    orb(0, 0.84 * r, 0, 0.61 * r, (0.68 + 0.17 * pulse(t * 3)) * r, 0.61 * r, glow(0xfff2ae), 12);
  });
}

function cockpit(x, y, z, r) {
  group(x, y, z, 0, () => {
    const canopy = (yy, w, h) => [yy * r, w * r, h * r, h * r * 0.3, 0, 0.3];
    hull(
      [
        canopy(-1.39, 0.49, 0.25),
        canopy(-0.55, 1.1, 0.94),
        canopy(0.5, 1.13, 1.11),
        canopy(1.05, 0.81, 0.56),
      ],
      iron,
    );
    const tint = [0xffbf55, 0xd88522, bronze, iron, iron, iron, bronze, 0xf6a33f];
    hull(
      [
        canopy(-1.28, 0.53, 0.42),
        canopy(-0.56, 1.14, 1.01),
        canopy(0.43, 1.16, 1.19),
        canopy(0.89, 0.94, 0.84),
      ],
      tint,
    );
    for (const [yy, w, h] of [
      [-0.49, 1.19, 1.07],
      [0.42, 1.21, 1.24],
    ]) {
      const rail = section(canopy(yy, w, h));
      for (const i of [6, 7, 0, 1, 2]) pipe(rail[i], rail[(i + 1) % 8], r * 0.034, steel, 6);
    }
    for (const sign of sides) {
      beam(
        [0.18 * r * sign, -1.28 * r, 0.27 * r],
        [0.56 * r * sign, -0.49 * r, 0.4 * r],
        0.064 * r,
        0.064 * r,
        alloy,
      );
    }
  });
}

// Orange-tipped workers carry a glazed, pressurized cab and locking cargo bins.
function cab(x, y, z, r, t) {
  group(x, y, z, 0, () => {
    hull(
      [
        [-1.28 * r, 1.14 * r, 0.82 * r, -0.06 * r],
        [-0.66 * r, 1.68 * r, 1.23 * r],
        [1.04 * r, 1.72 * r, 1.22 * r],
      ],
      white,
    );
    hull(
      [
        [-1.335 * r, 1.08 * r, 0.67 * r, 0.05 * r],
        [-1.14 * r, 1.27 * r, 0.93 * r, 0.08 * r],
      ],
      iron,
    );
    for (const s of sides) {
      box(s * 0.202 * r, -1.35 * r, 0.12 * r, 0.35 * r, 0.036 * r, 0.38 * r, glow(amber));
      box(s * 0.202 * r, -1.374 * r, 0.257 * r, 0.35 * r, 0.013 * r, 0.066 * r, glow(warm));
      box(s * 0.85 * r, -0.16 * r, 0.12 * r, 0.06 * r, 0.94 * r, 0.4 * r, iron);
      box(s * 0.89 * r, -0.19 * r, 0.12 * r, 0.025 * r, 0.73 * r, 0.23 * r, glow(sun));
      box(s * 0.885 * r, 0.57 * r, -0.02 * r, 0.07 * r, 0.18 * r, 0.72 * r, orange);
      lamp(s * 0.47 * r, -1.28 * r, -0.28 * r, 0.059 * r, warm);
    }
    box(0, 0.18 * r, 0.65 * r, 1.11 * r, 1.1 * r, 0.18 * r, steel, 0.17 * r);
    box(0, 0.18 * r, 0.76 * r, 0.95 * r, 0.87 * r, 0.11 * r, enamel, 0.16 * r);
    mast(0.35 * r, 0.45 * r, 0.8 * r, 0.98 * r, t);
    box(-0.23 * r, 0.1 * r, 0.92 * r, 0.36 * r, 0.33 * r, 0.26 * r, iron, 0.05 * r);
    forward(-0.23 * r, -0.04 * r, 0.93 * r, 0.11 * r, 0.18 * r, alloy, 8);
    lamp(-0.23 * r, -0.23 * r, 0.93 * r, 0.07 * r, cyan);
  });
}
function bin(x, y, z, w, d, h, c) {
  shell(y, d, x, z, w, h, iron);
  shell(y, d * 0.91, x, z, w * 1.045, h * 1.045, c);
  for (const s of sides) {
    shell(y + s * d * 0.31, d * 0.087, x, z, w * 1.09, h * 1.09, steel);
    box(x + s * w * 0.537, y, z, 0.046, d * 0.43, h * 0.39, enamel);
    box(x + s * w * 0.56, y, z, 0.026, d * 0.32, h * 0.27, slate);
    for (let i = 0; i < 3; i++) {
      box(
        x + s * w * 0.577,
        y + (i - 1) * d * 0.08,
        z,
        0.024,
        d * 0.041,
        h * 0.117,
        i ? alloy : gold,
      );
    }
  }
  box(x, y, z + h * 0.531, w * 0.53, d * 0.38, 0.055, alloy, 0.05);
  box(x, y, z + h * 0.566, w * 0.34, d * 0.16, 0.026, steel);
}
function ram(x, y, z, r) {
  // Hydraulic cylinders on maintenance arms, with exposed polished rams.
  forward(x, y, z, 0.16 * r, 0.95 * r, iron);
  drum(x, y - 0.82 * r, z, 0.17 * r, 0.12 * r, copper);
  forward(x, y - 0.87 * r, z, 0.097 * r, 0.61 * r, alloy);
  drum(x, y - 1.42 * r, z, 0.154 * r, 0.12 * r, iron);
}

// The two cutter heads rotate through an integer number of teeth per loop.
// Their trailing halves stay under a stationary shroud attached to the forks.
function cutter(x, y, z, r, t) {
  group(x, y, z, 0, () => {
    const axle = (radius, width, c) =>
      pipe([(-r * width) / 2, 0, 0], [(r * width) / 2, 0, 0], r * radius, c, 20);
    axle(0.91, 0.42, steel);
    axle(0.73, 0.5, iron);
    group(
      0,
      0,
      0,
      0,
      () => {
        for (let i = 0; i < 12; i++)
          group(
            0,
            0,
            0,
            0,
            () => {
              box(0, 0, r * 0.91, r * 0.52, r * 0.26, r * 0.29, enamel, 0.04 * r);
              box(0, -r * 0.09, r * 1.03, r * 0.53, r * 0.12, r * 0.17, gold);
              if (i % 2 === 0) box(0, 0, r * 0.54, r * 0.575, r * 0.12, r * 0.46, alloy);
            },
            (TAU * i) / 12,
          );
      },
      -t * TAU * 0.5,
    );
    axle(0.36, 0.69, bronze);
    axle(0.29, 0.76, orange);
    axle(0.16, 0.84, iron);
    for (let i = 0; i < 6; i++)
      group(
        0,
        0,
        0,
        0,
        () => {
          box(0, 0, r * 1.12, r * 0.72, r * 0.385, r * 0.17, orange, 0.03 * r);
          box(0, 0, r * 1.205, r * 0.31, r * 0.322, r * 0.024, i === 1 ? enamel : copper);
          for (const s of sides)
            box(s * r * 0.31, 0, r * 1.01, r * 0.11, r * 0.39, r * 0.32, orange);
        },
        -0.36 + i * 0.337,
      );
  });
}
function miner(t) {
  shell(1, 4.85, 0, 0, 3.54, 1.78, iron);
  cab(0, -1.19, 0.71, 1.12, t);
  for (const s of sides) {
    const x = 1.72 * s;
    bin(0.81 * s, 1.65, 1.35, 1.4, 2.38, 1.26, s > 0 ? white : orange);
    bin(1.91 * s, 1.69, 0.13, 0.86, 2.53, 1.49, enamel);
    engine(s * 1.12, 3.95, 0.01, 0.58, t + s * 0.08);
    box(x, -0.64, 0, 1.04, 1.81, 1.48, orange, 0.18);
    pipe([x, -0.83, 0], [x + s * 0.74, -0.83, 0], 0.57, iron, 16);
    pipe([x + s * 0.72, -0.83, 0], [x + s * 0.82, -0.83, 0], 0.42, orange, 16);
    pipe([x + s * 0.8, -0.83, 0], [x + s * 0.87, -0.83, 0], 0.23, alloy, 12);
    grille(x, -0.64, 0.75, 0.66, 0.85, steel);
    group(
      x,
      -0.85,
      0,
      0,
      () => {
        shell(-1.34, 2.7, 0, -0.19, 0.69, 0.79, steel);
        shell(-0.94, 1.74, 0, 0.04, 0.81, 0.71, orange);
        for (const side of sides) forward(0.36 * side, -0.67, -0.05, 0.085, 1.53, alloy, 8);
        ram(-0.31 * s, -0.6, 0.41, 0.92);
        shell(-2.01, 0.36, 0, -0.12, 0.92, 0.8, iron);
        shell(-2.21, 0.31, 0, -0.12, 0.99, 0.84, orange);
        box(0, -1.28, 0.42, 0.49, 0.15, 0.05, white);
        lamp(0.33 * s, -2.36, 0.16, 0.08, warm);
        cutter(0, -3.16, -0.48, 1.17, t);
      },
      0.083 + 0.093 * sin(TAU * t + s * 1.5),
    );
  }
}

function auger(t) {
  // A pair of continuous toothed flights wrap the conical core.
  const profile = (u) => 1.15 * (1 - u) + 0.06;
  forward(0, -2.02, 0, 1.28, 4.74, iron, 32, 0.03);
  for (const s of sides) {
    function vertex(u, edge) {
      const a = TAU * (u * 2.7 - t) + (s < 0 ? TAU * 0.5 : 0);
      const r = profile(u) * (edge ? 1.19 : 0.81);
      return [cos(a) * r, -2.01 - u * 4.68, sin(a) * r];
    }
    for (let i = 0; i < 84; i++) {
      const u = i / 84,
        v = (i + 1) / 84;
      const a = vertex(u, 0),
        b = vertex(v, 0),
        c = vertex(v, 1),
        d = vertex(u, 1);
      quad(a, b, c, d, steel);
      pipe(d, c, 0.111 * (1 - u * 0.77), i % 4 === 0 ? glow(amber) : alloy, 7);
      if (i % 4 === 0) {
        const tip = [d[0] * 1.07, d[1] - 0.19 * (1 - u), d[2] * 1.07];
        pipe(d, tip, 0.11 * (1 - u * 0.76), gold, 6, 0.059 * (1 - u * 0.7));
      }
    }
  }
  forward(0, -6.49, 0, 0.14, 0.45, glow(amber), 8, 0.008);
}
function excavator(t) {
  shell(1.78, 7.36, 0, 0, 4.63, 2.55, iron);
  for (let i = 0; i < 3; i++) {
    bin(0, 1.14 + i * 1.75, 1.75, 3.04, 1.69, 1.51, i === 1 ? enamel : orange);
    for (const s of sides) {
      bin(2.45 * s, 0.53 + i * 1.77, 0.04, 1.25, 1.69, 1.88, i === 0 ? orange : white);
      forward(1.76 * s, 5.25, 1.19, 0.15, 5.41, copper);
      forward(2.66 * s, 5.09, -0.87, 0.12, 4.81, alloy);
    }
  }
  for (const s of sides) {
    engine(1.19 * s, 6.11, 0.61, 0.8, t + s * 0.05);
    engine(2.39 * s, 5.77, -0.15, 0.49, t - s * 0.1);
    const x = s * 2.52;
    shell(-1.36, 1.69, x, 0, 1.24, 1.62, orange);
    grille(x, -1.36, 0.826, 0.76, 0.9, steel);
    pipe([x, -1.3, 0], [x + s * 0.74, -1.3, 0], 0.58, steel, 16);
    pipe([x, -1.3, 0], [x + s * 0.81, -1.3, 0], 0.34, copper, 16);
    group(x, -1.26, 0, s * (0.01 + 0.105 * sin(TAU * t)), () => {
      shell(-1.67, 2.49, 0, 0, 0.78, 0.96, steel);
      for (const i of sides) forward(0.28 * i, -0.41, 0.4, 0.12, 1.74, alloy);
      ram(0, -0.79, 0.52, 1);
      shell(-2.78, 1.67, 0, 0, 1.01, 1.18, orange);
      shell(-2.91, 0.16, 0, 0, 1.04, 1.21, bronze);
      for (const q of sides) {
        pipe([0.44 * q, -2.62, 0], [0.57 * q, -2.62, 0], 0.39, iron, 14);
        pipe([0.57 * q, -2.62, 0], [0.63 * q, -2.62, 0], 0.26, alloy, 14);
      }
      for (const side of sides) {
        beam([0, -3.34, 0.33 * side], [0, -4.21, 0.68 * side], 0.43, 0.34, steel);
        beam([0, -4.17, 0.67 * side], [-s * 0.29, -4.73, 0.41 * side], 0.41, 0.36, enamel);
      }
      lamp(0, -3.61, 0, 0.105, cyan);
    });
  }
  cab(0, -1.18, 1.61, 1.25, t);
  collar(0, -1.57, 0, 1.59, 1.27, steel);
  drum(0, -1.99, 0, 1.55, 0.18, orange);
  for (let i = 0; i < 12; i++)
    group(
      0,
      -2.22,
      0,
      0,
      () => {
        box(0, 0, 1.41, 0.37, 0.09, 0.19, i % 2 ? bronze : glow(sun));
      },
      0,
      (i * TAU) / 12,
    );
  auger(t);
}

// A gimballed parabolic reflector with individual ribs, three feed struts,
// and solar wings on independent tracking axles.
function scanner(t) {
  engine(0, 3.54, 0, 0.79, t);
  drum(0, 0.71, 0, 0.92, 3.22, iron);
  for (const yy of [-0.35, 0.86, 1.3]) collar(0, yy, 0, 0.98, 0.18, enamel);
  mast(-0.31, 0.86, 0.82, 1.93, t);
  orb(0.37, 0.74, 1.19, 0.25, 0.25, 0.25, white, 12);
  for (const s of sides) {
    pipe([s * 0.74, 0.54, 0], [s * 4.92, 0.54, 0], 0.13, alloy, 10);
    pipe([s * 1.14, 0.54, 0], [s * 1.51, 0.54, 0], 0.29, bronze, 12);
    group(
      s * 3.48,
      0.54,
      0,
      0,
      () => {
        box(0, 0, 0, 3.36, 2.1, 0.14, copper);
        box(0, 0, 0.08, 3.19, 1.94, 0.04, 0x243b62);
        for (let j = 0; j < 12; j++)
          for (let k = 0; k < 6; k++) {
            const col =
              j === Math.floor(t * 12) ? 0x516f90 : (j + 2 * k) % 5 === 0 ? 0x253868 : 0x193258;
            box((j - 5.5) * 0.264, (k - 2.5) * 0.318, 0.107, 0.253, 0.309, 0.021, col, 0.027);
          }
        for (let j = -1; j <= 1; j++) box(j * 6 * 0.264, 0, 0.113, 0.052, 1.97, 0.038, enamel);
        box(0, 0, 0.118, 3.25, 0.046, 0.039, enamel);
        beacon(s * 1.56, 0, 0.13, t + s * 0.08, s > 0 ? red : cyan, 0.066);
      },
      0.46 + 0.16 * sin(TAU * t),
    );
  }
  group(
    0,
    -0.8,
    0,
    0.052 + 0.16 * sin(TAU * t),
    () => {
      forward(0, 0.63, 0, 0.68, 0.94, steel, 24);
      const surface = (k, r, d = 0) => [
        cos((TAU * k) / 24) * r,
        -r * r * 0.141 + d,
        sin((TAU * k) / 24) * r,
      ];
      for (let k = 0; k < 24; k++) {
        for (let i = 0; i < 5; i++) {
          const u = 0.2 + i * 0.527,
            v = u + 0.527;
          quad(
            surface(k, u),
            surface(k, v),
            surface(k + 1, v),
            surface(k + 1, u),
            k % 3 ? white : ceramic,
          );
          if (k % 2 === 0) pipe(surface(k, u, -0.008), surface(k, v, -0.008), 0.017, bronze, 5);
          if (i > 1)
            pipe(
              surface(k, v, -0.01),
              surface(k + 1, v, -0.01),
              i === 4 ? 0.057 : 0.012,
              i === 4 ? copper : alloy,
              6,
            );
        }
        if (k % 8 === 0) pipe(surface(k, 1.43), [0, -2.16, 0], 0.061, iron, 8);
      }
      collar(0, -0.23, 0, 0.57, 0.45, steel);
      forward(0, -0.47, 0, 0.16, 2, bronze);
      collar(0, -2.23, 0, 0.34, 0.58, gold);
      forward(0, -2.46, 0, 0.3, 0.2, iron);
      lamp(0, -2.65, 0, 0.19 + 0.067 * sin(TAU * t * 3), cyan);
    },
    -0.22 + 0.09 * cos(TAU * t),
  );
}

// The rotating habitat is isolated from the freighter by a dark bearing.
// Sixfold symmetry closes the 60 degree rotation without an animation jump.
function habitat(t) {
  drum(0, 0.85, 0, 1.12, 1.54, steel);
  for (const y of [0.12, 1.59]) collar(0, y, 0, 1.16, 0.19, orange);
  group(
    0,
    0.85,
    0,
    0,
    () => {
      for (let i = 0; i < 6; i++)
        group(
          0,
          0,
          0,
          0,
          () => {
            box(0, 0, 2.28, 0.34, 0.47, 2.63, enamel);
            box(0, 0, 2.42, 0.39, 0.5, 0.18, steel);
            for (const sign of sides) {
              beam([sign * 0.14, -0.27, 2.6], [sign * 0.57, -0.27, 3.54], 0.079, 0.079, steel);
            }
            box(0, 0, 3.25, 0.58, 0.68, 0.4, iron, 0.07);
            for (let j = 0; j < 6; j++)
              group(
                0,
                0,
                0,
                0,
                () => {
                  shell(0, 1.43, 0, 3.92, 0.705, 0.99, iron);
                  for (const s of sides) {
                    shell(
                      s * 0.45,
                      0.68,
                      0,
                      3.92,
                      0.718,
                      1.13,
                      j === 0 ? orange : j % 2 ? white : enamel,
                    );
                    box(0, s * 0.715, 3.94, 0.49, 0.08, 0.56, j % 3 ? enamel : white);
                  }
                  box(0, 0, 4.427, 0.63, 0.17, 0.03, j === 0 ? steel : glow(sun));
                  box(0, -0.795, 4.141, 0.51, 0.027, 0.039, copper);
                  box(0, -0.794, 3.84, 0.49, 0.023, 0.163, iron);
                  for (const side of sides)
                    box(
                      side * 0.114,
                      -0.817,
                      3.84,
                      0.139,
                      0.023,
                      0.079,
                      glow(j === 0 ? cyan : sun),
                    );
                },
                0,
                ((j - 3) * TAU) / 36,
              );
          },
          0,
          (i * TAU) / 6,
        );
    },
    0,
    (t * TAU) / 6,
  );
}
function colony(t) {
  shell(-0.68, 10.94, 0, 0, 1.38, 1.64, iron);
  for (let i = 0; i < 3; i++) {
    const y = -0.82 - i * 1.45;
    shell(y, 1.34, 0, 0, 1.86, 1.91, i === 1 ? enamel : white);
    shell(y + 0.58, 0.19, 0, 0, 1.92, 1.99, i === 1 ? orange : steel);
    for (const s of sides) {
      box(0.93 * s, y, 0.13, 0.057, 1.04, 0.34, iron);
      windows(0.968 * s, y, 0.14, 4, 0.214, 0.15);
      box(0.958 * s, y, -0.35, 0.055, 0.86, 0.23, i === 2 ? orange : alloy);
    }
    grille(0, y, 0.965, 0.68, 0.62);
  }
  hull(
    [
      [-6.6, 0.89, 1.02, -0.26],
      [-5.47, 1.75, 1.82],
      [-4.36, 1.83, 1.86],
    ],
    white,
  );
  hull(
    [
      [-6.64, 0.88, 0.61, -0.1],
      [-6.14, 1.43, 0.97, 0.095],
    ],
    iron,
  );
  box(0, -6.65, -0.04, 0.61, 0.038, 0.29, glow(sun));
  for (const s of sides) {
    box(0.917 * s, -4.91, 0.099, 0.085, 0.89, 0.41, iron);
    windows(0.97 * s, -4.91, 0.109, 3, 0.239, 0.163);
    forward(0.55 * s, -4.31, -0.68, 0.083, 1.36, steel, 10);
  }
  box(0, -5.24, 0.99, 1.09, 1.32, 0.42, steel, 0.17);
  box(0, -5.37, 1.22, 0.91, 0.92, 0.19, enamel, 0.11);
  box(0, -5.92, 1.02, 0.71, 0.032, 0.12, glow(amber));
  mast(0.36, -4.88, 1.25, 1.02, t);
  for (const s of sides) {
    bin(s * 0.69, 3.03, 0.12, 1.21, 2.47, 1.66, white);
    engine(s * 0.68, 5.47, 0.36, 0.53, t + s * 0.15);
    engine(s * 0.47, 5.13, -0.54, 0.34, t + s * 0.11);
  }
  habitat(t);
}

// Wing panels are wedges cut from a spanwise loft. Leading edges, flap gaps
// and markings follow the sweep of the wing instead of floating above it.
function airfoil(s, u, v, c) {
  const edge = (x, f, z) => [
    x * s,
    -2.31 + x * 0.98 + f * (4.59 - x * 0.54),
    z * (0.238 - 0.029 * x),
  ];
  const p = (x, z) => [
    edge(x, 0, z * 0.34),
    edge(x, 0.14, z),
    edge(x, 0.76, z * 0.62),
    edge(x, 1, z * 0.18),
  ];
  for (const z of sides) {
    const a = p(u, z),
      b = p(v, z);
    for (let i = 0; i < 3; i++) quad(a[i], b[i], b[i + 1], a[i + 1], i === 0 ? enamel : c);
    for (const f of [0.14, 0.76])
      pipe(
        edge(u, f, z * (f === 0.14 ? 1 : 0.62)),
        edge(v, f, z * (f === 0.14 ? 1 : 0.62)),
        0.019,
        steel,
        5,
      );
  }
  for (const f of [0, 1]) quad(edge(u, f, 1), edge(v, f, 1), edge(v, f, -1), edge(u, f, -1), steel);
}
function fin(s, x, y, z, w, h, c) {
  const corner = (a, b, u) => [
    s * (x + 0.26 * b + u),
    y + (a - 0.5) * w + b * w * (0.64 - 0.38 * a),
    z + b * h,
  ];
  for (const side of sides) {
    const u = 0.074 * side;
    quad(corner(0, 0, u), corner(1, 0, u), corner(1, 1, u), corner(0, 1, u), c);
  }
  for (const i of [0, 1]) {
    quad(
      corner(0, i, -0.074),
      corner(0, i, 0.074),
      corner(1, i, 0.074),
      corner(1, i, -0.074),
      alloy,
    );
    quad(
      corner(i, 0, -0.074),
      corner(i, 0, 0.074),
      corner(i, 1, 0.074),
      corner(i, 1, -0.074),
      iron,
    );
  }
  beam(corner(0.21, 0.41, 0.074), corner(0.94, 0.41, 0.074), 0.06, 0.08, white);
}
function fighter(t) {
  hull(
    [
      [-4.91, 0.37, 0.31, -0.13],
      [-3.19, 1.37, 0.79],
      [-1.38, 2.07, 1.16],
      [0.27, 2.54, 1.22],
      [2.65, 2.22, 1.14],
    ],
    white,
  );
  hull(
    [
      [-5.46, 0.046, 0.084, -0.18],
      [-4.62, 0.65, 0.47, -0.104],
    ],
    orange,
  );
  hull(
    [
      [-3.56, 0.81, 0.62, 0.05],
      [-1.61, 1.66, 1.05, 0.17],
      [1.39, 1.45, 0.99, 0.28],
      [2.56, 0.7, 0.53, 0.42],
    ],
    steel,
  );
  cockpit(0, -1.59, 0.55, 1.16);
  shell(1.13, 2.11, 0, 0.71, 0.79, 0.42, white);
  grille(0, 1.16, 0.94, 0.46, 1.13);
  for (const s of sides) {
    const trim = [0.94, 2.14, 2.2, 3.12, 3.185, 3.54, 4.22];
    for (let i = 1; i < trim.length; i++)
      airfoil(s, trim[i - 1], trim[i], i === 6 ? orange : i % 2 ? white : steel);
    fin(s, 4.14, 2.8, -0.25, 2.12, 1.59, orange);
    // Independent trim surfaces hinge along the trailing edge.
    group(
      s * 2.83,
      3.55,
      -0.025,
      s * 0.41,
      () => {
        box(0, 0.134, 0, 1.84, 0.379, 0.111, steel, 0.033);
        box(0, 0.224, 0.059, 1.61, 0.14, 0.037, enamel);
        box(0.67 * s, 0.224, 0.083, 0.15, 0.122, 0.021, orange);
      },
      0.33 * sin(TAU * t + s * 0.94),
    );
    beacon(4.4 * s, 4.09, 1.34, t, s < 0 ? cyan : red, 0.066);
    engine(0.79 * s, 3.41, 0.03, 0.515, t + s * 0.071);
    hull(
      [
        [-1.44, 0.68, 0.79, 0.07, 1.21 * s],
        [-0.83, 0.99, 1.14, 0.1, 1.23 * s],
        [1.71, 0.81, 1.09, 0.07, 0.87 * s],
      ],
      enamel,
    );
    shell(-1.43, 0.15, 1.21 * s, 0.04, 0.62, 0.69, iron);
    for (let j = 0; j < 3; j++) box(1.21 * s, -1.52, -0.12 + j * 0.16, 0.47, 0.05, 0.05, steel);
    drum(2.42 * s, 0.49, -0.14, 0.17, 1.86, iron);
    forward(2.42 * s, -0.41, -0.14, 0.107, 0.56, alloy);
    drum(2.42 * s, -0.76, -0.14, 0.129, 0.19, iron);
    lamp(2.42 * s, -0.95, -0.14, 0.073, amber);
    beam([0.12 * s, -4.49, 0.121], [0.31 * s, -3.24, 0.386], 0.042, 0.029, steel);
    // Squadron marks follow the wing taper.
    for (let i = 0; i < 3; i++)
      box(2.7 * s, 1.26 + i * 0.18, 0.18 - i * 0.011, 0.41, 0.08, 0.026, i === 0 ? orange : steel);
    box(1.17 * s, 0.1, 0.699, 0.46, 0.23, 0.04, orange);
  }
}

function sentinel(t) {
  shell(0.92, 1.49, 0, 0, 5.19, 0.66, steel);
  hull(
    [
      [-2.2, 0.19, 0.28],
      [-1.24, 1.09, 0.78],
      [0.88, 1.61, 0.91],
      [2.06, 1.06, 0.76],
    ],
    white,
  );
  cockpit(0, -0.38, 0.29, 0.87);
  for (const s of sides) {
    const x = 1.84 * s;
    // Broad parallel rails give this interceptor a recognisable tuning-fork plan.
    shell(0.34, 6.42, x, 0.01, 0.89, 0.97, iron);
    engine(x, 3.95, 0.01, 0.641, t + s * 0.12);
    shell(2.42, 1.58, x, 0.05, 1.52, 1.58, enamel);
    shell(1.91, 0.13, x, 0.05, 1.55, 1.61, steel);
    box(x + 0.76 * s, 2.46, 0.06, 0.044, 0.88, 0.42, iron);
    windows(x + 0.789 * s, 2.46, 0.051, 3, 0.197, 0.11);
    fin(s, 1.84, 2.29, 0.81, 1.47, 1.21, orange);
    for (let i = 0; i < 4; i++) {
      const y = 1.11 - i * 0.96;
      shell(y, 0.91, x, 0, 1.28, 1.24, i === 3 ? orange : white);
      box(x, y, 0.651, 0.58, 0.79, 0.081, i === 2 ? iron : enamel);
      if (i === 1 || i === 2)
        for (let j = 0; j < 4; j++) {
          box(
            x,
            y + 0.27 - j * 0.18,
            0.701,
            0.37,
            0.083,
            0.045,
            pulse(t - j * 0.07) > 0.45 ? glow(cyan) : glass,
          );
        }
    }
    bin(x + 0.764 * s, -0.53, 0, 0.51, 1.94, 0.84, alloy);
    hull(
      [
        [-3.5, 0.87, 1.12, 0.01, x],
        [-2.19, 1.27, 1.17, 0.01, x],
      ],
      enamel,
    );
    grille(x, -2.82, 0.593, 0.46, 0.69, steel);
    box(x + 0.62 * s, -2.39, 0.06, 0.051, 0.23, 0.37, iron);
    for (const side of sides) {
      const z = side * 0.29;
      collar(x, -3.39, z, 0.251, 0.81, iron);
      const reach = 2.53 + 0.22 * sin(TAU * t * 2 + side * 1.54 + s * 0.44);
      forward(x, -3.72, z, 0.135, reach, steel);
      drum(x, -4.22, z, 0.151, 0.22, copper);
      collar(x, -3.61 - reach, z, 0.164, 0.34, alloy);
      forward(x, -3.77 - reach, z, 0.102, 0.049, black);
    }
    lamp(x + s * 0.36, -3.19, 0, 0.071, warm);
  }
}

// Capital ship fittings. The common rangefinder has a traversing antenna,
// lensed viewports, an aft mast, and a two-storey armoured bridge.
function bridge(x, y, z, r, t) {
  group(x, y, z, 0, () => {
    const deck = (zz, w, d, h, c) => box(0, 0, r * zz, r * w, r * d, r * h, c, 0.32 * r);
    deck(0.27, 2.38, 1.93, 0.64, steel);
    deck(0.57, 2.58, 2.19, 0.25, white);
    deck(0.85, 2.46, 2.04, 0.39, iron);
    deck(1.09, 2.64, 2.21, 0.17, enamel);
    deck(1.25, 1.65, 1.6, 0.28, steel);
    deck(1.46, 1.54, 1.24, 0.19, iron);
    deck(1.64, 1.72, 1.37, 0.19, white);
    for (const s of sides) {
      windows(s * 1.24 * r, 0, 0.86 * r, 6, 0.228 * r, 0.15 * r);
      for (let i = 0; i < 4; i++)
        box(
          s * (0.12 + i * 0.22) * r,
          -1.03 * r,
          0.87 * r,
          0.15 * r,
          0.04 * r,
          0.16 * r,
          glow(sun),
        );
      box(0.74 * r * s, -0.69 * r, 1.65 * r, 0.15 * r, 0.03 * r, 0.061 * r, orange);
      mast(0.68 * r * s, 0.47 * r, 1.72 * r, (s > 0 ? 1.31 : 0.87) * r, t + s * 0.08);
      box(0.92 * r * s, -0.25 * r, 1.25 * r, 0.24 * r, 0.91 * r, 0.16 * r, copper);
    }
    box(0, -0.64 * r, 1.46 * r, 0.88 * r, 0.08 * r, 0.089 * r, glow(sun));
    cyl(0, -0.17 * r, 2.08 * r, 0.078 * r, 0.77 * r, iron, 10);
    group(0, -0.17 * r, 2.35 * r, TAU * t, () => {
      box(0, 0, 0, 1.21 * r, 0.18 * r, 0.24 * r, steel, 0.047 * r);
      for (const s of sides) box(0, s * 0.094 * r, 0, 0.97 * r, 0.033 * r, 0.11 * r, enamel);
      lamp(0.61 * r, 0, 0, 0.053 * r, red);
    });
  });
}
function battery(x, y, z, r, t, a = 0) {
  group(x, y, z, a + 0.29 * sin(TAU * t), () => {
    cyl(0, 0, 0.14 * r, 0.91 * r, 0.28 * r, iron, 24, 0.82 * r);
    cyl(0, 0, 0.29 * r, 0.8 * r, 0.09 * r, copper, 24);
    hull(
      [
        [-0.69 * r, 0.96 * r, 0.62 * r, 0.62 * r],
        [-0.11 * r, 1.52 * r, 0.96 * r, 0.71 * r],
        [0.69 * r, 1.24 * r, 0.78 * r, 0.65 * r],
      ],
      white,
    );
    box(0, 0.29 * r, 1.17 * r, 0.53 * r, 0.56 * r, 0.054 * r, steel, 0.09 * r);
    box(0, 0.18 * r, 1.21 * r, 0.46 * r, 0.083 * r, 0.03 * r, amber);
    for (const side of sides) {
      const dx = 0.31 * r * side,
        dz = 0.62 * r;
      pipe([0.66 * r * side, 0, 0.71 * r], [0.78 * r * side, 0, 0.71 * r], 0.31 * r, steel, 12);
      collar(dx, -0.72 * r, dz, 0.206 * r, 0.76 * r, iron);
      forward(dx, -0.96 * r, dz, 0.128 * r, 1.55 * r, alloy, 12, 0.084 * r);
      drum(dx, -1.31 * r, dz, 0.142 * r, 0.124 * r, steel);
      collar(dx, -2.36 * r, dz, 0.132 * r, 0.38 * r, iron);
      forward(dx, -2.54 * r, dz, 0.084 * r, 0.06 * r, black, 10);
    }
  });
}
function casemate(x, y, z, w, d, h, c) {
  const s = Math.sign(x);
  shell(y, d, x, z, w, h, iron, 0.12);
  shell(y, d * 0.92, x, z, w + 0.14, h + 0.13, c, 0.14);
  shell(y + d * 0.38, d * 0.12, x, z, w + 0.2, h + 0.19, steel, 0.14);
  box(x + s * (w / 2 + 0.07), y, z, 0.055, d * 0.63, h * 0.38, iron);
  windows(x + s * (w / 2 + 0.1), y, z, 4, d * 0.14, h * 0.127);
  box(x, y, z + h * 0.5 + 0.086, w * 0.59, d * 0.59, 0.06, c === orange ? copper : enamel, 0.061);
  for (const a of sides)
    box(x + w * 0.24 * a, y - d * 0.21, z + h * 0.5 + 0.12, 0.047, 0.12, 0.021, iron);
}

function battleship(t) {
  // A fast, deep, narrow hull. Each mount sits a deck higher than the one before.
  shell(0.18, 11.31, 0, 0, 3.04, 1.91, iron);
  hull(
    [
      [-7.87, 0.29, 1.19, -0.32],
      [-6.74, 2.21, 1.78, -0.056],
      [-5.46, 3.06, 2],
    ],
    enamel,
  );
  hull(
    [
      [-7.9, 0.26, 0.61, -0.3],
      [-6.71, 2.27, 0.86, -0.17],
      [-5.42, 3.19, 0.91],
    ],
    orange,
  );
  for (const s of sides) {
    beam([s * 0.14, -7.77, 0.35], [s * 0.52, -6.69, 0.891], 0.098, 0.088, steel);
    beam([s * 0.52, -6.69, 0.891], [s * 0.83, -5.43, 1.04], 0.091, 0.081, steel);
    beam([s * 0.933, -6.84, 0.014], [s * 1.429, -5.81, 0.18], 0.157, 0.148, iron);
    for (let i = 0; i < 4; i++) {
      lamp(s * (1.056 + i * 0.12), -6.72 + i * 0.24, 0.062 + i * 0.036, 0.061, warm);
    }
  }
  grille(0, -5.86, 0.989, 0.71, 0.64, steel);
  for (let i = 0; i < 3; i++) {
    const y = -4.82 + 2.17 * i;
    const z = 1.02 + i * 0.76;
    box(0, y + 1.29, z - 0.32, 2.87 - i * 0.26, 4.59, 0.67, white, 0.43);
    box(0, y + 1.21, z - 0.67, 2.92 - i * 0.26, 4.71, 0.14, steel, 0.39);
    battery(0, y, z, 0.91, t + i * 0.032, -0.18);
    for (const s of sides) {
      box((1.358 - i * 0.13) * s, y + 0.24, z - 0.26, 0.2, 1.23, 0.38, steel);
      windows((1.47 - i * 0.13) * s, y + 0.24, z - 0.29, 4, 0.245, 0.14);
    }
  }
  for (const s of sides) {
    for (let i = 0; i < 6; i++) {
      const y = -4.61 + i * 1.79;
      casemate(
        s * (i === 0 ? 1.44 : 1.76),
        y,
        0.02,
        0.72,
        1.77,
        1.64,
        i === 1 || i === 4 ? orange : enamel,
      );
    }
    for (let i = 0; i < 3; i++) {
      casemate(s * 1.45, 1.53 + i * 1.49, 1.21, 0.81, 1.47, 0.72, i === 1 ? orange : alloy);
    }
    forward(1.36 * s, 4.94, -0.77, 0.25, 9.96, steel, 10);
    engine(s * 1.08, 6.32, 0.08, 0.71, t + s * 0.09);
    engine(s * 0.72, 5.97, 1.16, 0.47, t + s * 0.15);
    grille(s * 0.61, 4.36, 1.73, 0.79, 1.18, steel);
  }
  shell(3.63, 3.62, 0, 1.19, 2.25, 1.08, steel);
  box(0, 2.16, 1.91, 2.91, 2.63, 0.93, enamel, 0.41);
  box(0, 0.847, 2.01, 1.93, 0.074, 0.29, steel, 0.033);
  for (let i = 0; i < 7; i++) box((i - 3) * 0.249, 0.796, 2.01, 0.172, 0.051, 0.121, glow(sun));
  bridge(0, 2.26, 2.36, 1.09, t);
}

// Each row projects farther forward near the centre, forming a curved blast wall.
// The bottom row is cut away over the flanks to expose short-range interceptors.
function bulwark(t) {
  shell(0.85, 7.44, 0, 0, 4.87, 2.96, iron);
  for (const s of sides) {
    for (let i = 0; i < 4; i++) {
      const theta = 0.19 + i * 0.34;
      const x = sin(theta) * s * 4.06;
      const y = -0.38 - cos(theta) * 4.06;
      const bottom = -2.43 + i * 0.34;
      group(x, y, 0, s * theta, () => {
        box(0, 0, (bottom + 1.78) / 2, 1.53, 1.09, 1.78 - bottom, iron, 0.16);
        box(0, -0.45, 1.05, 1.44, 0.54, 0.36, slate, 0.056);
        for (let j = 0; j < 3; j++) {
          const h = (1.03 - bottom) / 3;
          const z = bottom + (j + 0.5) * h;
          box(0, -0.57, z, 1.46, 0.53, h - 0.037, j === 0 && i > 1 ? steel : orange, 0.09);
          box(
            0,
            -0.835,
            z,
            1.29,
            0.046,
            h * 0.77,
            j === 0 && i > 1 ? slate : i % 2 ? 0xd66523 : 0xee7826,
            0.024,
          );
          for (const k of sides) box(k * 0.51, -0.873, z + h * 0.26, 0.087, 0.033, 0.075, bronze);
        }
        box(0, -0.17, 1.74, 1.58, 1.52, 0.42, enamel, 0.11);
        box(0, -0.86, 1.31, 1.39, 0.11, 0.41, iron);
        for (let j = 0; j < 5; j++)
          box(
            (j - 2) * 0.229,
            -0.937,
            1.31,
            0.167,
            0.046,
            0.139,
            pulse(t - i * 0.067 - j * 0.018) > 0.64 ? glow(electric) : glass,
          );
        box(0, -0.26, 1.96, 1.09, 0.77, 0.092, white, 0.09);
        box(0, -0.18, 2.02, 0.61, 0.27, 0.043, steel, 0.046);
        if (i % 2 === 0) {
          box(0, -0.865, bottom + 0.44, 1, 0.065, 0.37, iron);
          for (let j = 0; j < 4; j++)
            box((j - 1.5) * 0.212, -0.911, bottom + 0.44, 0.136, 0.047, 0.16, glow(sun));
        }
      });
    }
    for (let i = 0; i < 3; i++) {
      casemate(s * 2.85, 0.02 + i * 1.78, 0, 1.29, 1.69, 2.31, i === 1 ? orange : white);
      engine(s * (0.69 + i * 0.95), 4.98 - i * 0.36, 0, 0.74 - i * 0.13, t + s * 0.059 + i * 0.21);
    }
    battery(s * 1.91, -1.82, 1.81, 0.88, t + s * 0.15, s * 0.45);
    battery(s * 2.69, 0.67, 1.23, 0.71, t + s * 0.18, s * 0.95);
    mast(s * 1.42, 2.73, 2.05, 0.91, t);
  }
  box(0, -1.59, 1.15, 5.87, 3.19, 1, steel, 0.86);
  shell(0.38, 6.97, 0, 1.56, 2.89, 1.08, enamel);
  for (const s of sides) {
    box(1.76 * s, 2.17, 1.61, 0.71, 2.56, 0.81, steel, 0.11);
    grille(1.76 * s, 2.17, 2.03, 0.43, 1.86);
  }
  shell(-4.64, 1.23, 0, -0.27, 0.86, 4.66, steel);
  shell(-5.09, 0.66, 0, -0.21, 0.71, 4.39, white);
  box(0, -5.43, 0.97, 0.56, 0.11, 0.44, iron);
  lamp(0, -5.53, 0.97, 0.133, warm);
  for (let i = 0; i < 4; i++) box(0, -5.44, -1.86 + i * 0.48, 0.6, 0.087, 0.071, steel);
  grille(0, -2.3, 2.11, 1.09, 1.06);
  battery(0, -0.41, 2.11, 0.96, t);
  bridge(0, 2.01, 2.11, 1.03, t);
}

function dreadnought(t) {
  const stations = [
    [-8.37, 0.21, 0.37, -0.31],
    [-5.07, 4.49, 1.57, -0.19],
    [-1.27, 6.47, 2],
    [3.93, 6.38, 2.31],
    [5.49, 3.93, 2.07],
  ];
  hull(stations, [enamel, alloy, iron, steel, iron, steel, iron, alloy]);
  hull(
    [
      [-8.41, 0.2, 0.39, -0.31],
      [-7.16, 1.89, 0.91, -0.28],
    ],
    iron,
  );
  for (const side of sides) {
    hull(
      [
        [-7.08, 0.21, 0.43, -0.11, side * 0.69],
        [-5.44, 0.41, 0.69, -0.04, side * 1.58],
        [-4.3, 0.51, 0.73, -0.03, side * 2.12],
      ],
      orange,
    );
    hull(
      [
        [-6.49, 0.47, 0.69, -0.23, 1.09 * side],
        [-4.96, 1.16, 1.41, -0.09, 1.81 * side],
        [-3.61, 1.08, 1.83, -0.06, 2.21 * side],
      ],
      enamel,
    );
    beam([1.51 * side, -6.12, -0.15], [2.43 * side, -4.56, -0.11], 0.27, 0.31, iron);
    for (let i = 0; i < 6; i++)
      lamp(side * (1.59 + i * 0.146), -6.13 + i * 0.249, -0.113, 0.072, warm);
    beam([0.78 * side, -7.11, 0.16], [1.68 * side, -5.25, 0.62], 0.126, 0.151, orange);
    for (let i = 0; i < 5; i++) {
      const y = -3.43 + i * 1.83;
      const x = side * (i === 0 ? 2.19 : 3.01);
      casemate(x, y, -0.04, i === 0 ? 0.81 : 1.37, 1.79, 1.86, i === 3 ? orange : enamel);
      shell(y, 1.74, x * 0.86, 0.96, 1.09, 0.47, i === 1 ? orange : white);
      if (i === 2 || i === 4) grille(x * 0.86, y, 1.2, 0.56, 1.19);
    }
    engine(1.31 * side, 6.02, 0, 0.98, t + side * 0.17);
    engine(2.56 * side, 5.41, 0.28, 0.59, t - side * 0.15);
    engine(0.71 * side, 5.84, 1.31, 0.53, t - side * 0.11);
    battery(2.53 * side, 2.45, 1.25, 0.68, t + side * 0.16, side * 0.49);
  }
  hull(
    [
      [-6.87, 1.42, 0.51, 0.29],
      [-3.61, 2.61, 0.71, 0.67],
      [-1.48, 3.54, 0.71, 1.04],
      [4.51, 3.13, 0.91, 1.17],
    ],
    iron,
  );
  for (let i = 0; i < 10; i++) {
    const z = 0.573 + i * 0.077;
    const y = -6.66 + i * 0.42;
    for (const s of sides) {
      box(
        s * (0.31 + i * 0.023),
        y,
        z,
        0.43 + i * 0.049,
        0.26,
        0.067,
        pulse(t + i * 0.053) > 0.36 ? glow(sun) : bronze,
      );
      box(s * (0.83 + i * 0.059), y, z, 0.087, 0.42, 0.091, alloy);
    }
  }
  for (let j = -1; j <= 1; j++) {
    const x = j * 1.11;
    const z = 1.47 + (j === 0 ? 0.37 : 0);
    group(x, 0.42, z, 0, () => {
      shell(1.43, 3.67, 0, 0, 1.11, 1.29, enamel);
      for (let i = 0; i < 3; i++)
        shell(0.46 + i * 0.94, 0.29, 0, 0, 1.14, 1.36, i === 1 ? orange : steel);
      collar(0, -0.28, 0, 0.529, 1.05, iron);
      forward(0, -0.79, 0, 0.466, 3.45, steel, 20, 0.36);
      for (let i = 0; i < 5; i++) {
        const y = -0.97 - i * 0.58;
        drum(0, y, 0, 0.479 - i * 0.018, 0.13, i === 0 ? orange : alloy);
        drum(
          0,
          y - 0.18,
          0,
          0.472 - i * 0.016,
          0.12,
          pulse(t - 0.046 * i + j * 0.029) > 0.72 ? glow(electric) : iron,
        );
      }
      collar(0, -4.29, 0, 0.437, 0.79, iron);
      drum(0, -4.61, 0, 0.46, 0.15, copper);
      drum(0, -4.69, 0, 0.37, 0.06, black);
      drum(0, -4.73, 0, 0.256, 0.04, pulse(t - 0.29 + j * 0.029) > 0.9 ? glow(cyan) : slate);
    });
  }
  shell(3.22, 2.18, 0, 1.74, 3.36, 1.41, steel);
  bridge(0, 3.44, 2.45, 1.08, t);
}

const hulls = {
  MINER: miner,
  EXCAVATOR: excavator,
  SCANNER: scanner,
  COLONY_SHIP: colony,
  FIGHTER: fighter,
  SENTINEL: sentinel,
  BATTLESHIP: battleship,
  BULWARK: bulwark,
  DREADNOUGHT: dreadnought,
};
export function ship(type, t) {
  if (!hulls[type]) throw Error("Missing ship portrait " + type);
  hulls[type](t);
}
