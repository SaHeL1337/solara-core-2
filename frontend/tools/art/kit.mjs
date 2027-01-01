// Model coordinates are right-handed, Z up. Emit a simple triangle stream for the offline renderer.
export const TAU = Math.PI * 2,
  { sin, cos } = Math;
export const iron = 0x304051,
  steel = 0x708193,
  alloy = 0xb3c3cf,
  white = 0xf3e7cc,
  orange = 0xf27121,
  gold = 0xffb429,
  black = 0x131e2a,
  glass = 0x11657b,
  cyan = 0x45faff,
  warm = 0xffcb53,
  red = 0xef3415,
  copper = 0xc86d3d;
export const glow = (c) => (c & 0xfffffe) | 0x1000000;
let apply = (p) => p;
let data = new Float32Array(2 ** 19),
  i = 0;
export function mesh(draw) {
  i = 0;
  draw();
  return Buffer.from(data.buffer, 0, i * 4);
}
export function group(x, y, z, rz, callback, rx = 0, ry = 0, scale = 1) {
  const parent = apply,
    u = cos(rz),
    v = sin(rz),
    a = cos(rx),
    b = sin(rx),
    e = cos(ry),
    f = sin(ry);
  apply = ([X, Y, Z]) => {
    X *= scale;
    Y *= scale;
    Z *= scale;
    const h = Y * a - Z * b,
      k = Y * b + Z * a,
      g = X * e + k * f;
    return parent([x + g * u - h * v, y + g * v + h * u, z + k * e - X * f]);
  };
  callback();
  apply = parent;
}
// Hide the portion of a cargo lift below its hatch. The deck surface
// covers the cut, so only the vertices above it remain visible.
export function aboveDeck(z, draw) {
  const parent = apply;
  apply = ([x, y, h]) => parent([x, y, Math.max(z, h)]);
  draw();
  apply = parent;
}
function face(a, b, d, c) {
  if (i + 10 > data.length) {
    const more = new Float32Array(data.length * 2);
    more.set(data);
    data = more;
  }
  data[i++] = a[0];
  data[i++] = a[1];
  data[i++] = a[2];
  data[i++] = b[0];
  data[i++] = b[1];
  data[i++] = b[2];
  data[i++] = d[0];
  data[i++] = d[1];
  data[i++] = d[2];
  data[i++] = c;
}
export function tri(a, b, d, c) {
  face(apply(a), apply(b), apply(d), c);
}
export function quad(a, b, d, e, c) {
  a = apply(a);
  b = apply(b);
  d = apply(d);
  e = apply(e);
  face(a, b, d, c);
  face(a, d, e, c);
}
function bridge(a, b, c, cap = true) {
  for (let j = 0; j < a.length; j++) {
    const k = (j + 1) % a.length;
    face(a[j], a[k], b[k], c);
    face(a[j], b[k], b[j], c);
    if (cap && j && k) {
      face(a[0], a[j], a[k], c);
      face(b[0], b[j], b[k], c);
    }
  }
}
export function box(x, y, z, w, d, h, c, cut = 0) {
  w /= 2;
  d /= 2;
  cut = Math.min(w, d, cut);
  const p = cut
    ? [
        [w, d - cut],
        [w - cut, d],
        [cut - w, d],
        [-w, d - cut],
        [-w, cut - d],
        [cut - w, -d],
        [w - cut, -d],
        [w, cut - d],
      ]
    : [
        [w, d],
        [-w, d],
        [-w, -d],
        [w, -d],
      ];
  const end = (k) => p.map(([u, v]) => apply([x + u, y + v, z + k]));
  bridge(end(-h / 2), end(h / 2), c);
}
const circle = (n, point) =>
  Array.from({ length: n }, (_, j) => point(cos((j * TAU) / n), sin((j * TAU) / n)));
export function cyl(x, y, z, r, h, c, n = 32, rt = r) {
  const end = (k, R) => circle(n, (u, v) => apply([x + R * u, y + R * v, z + k]));
  bridge(end(-h / 2, r), end(h / 2, rt), c);
}
export function orb(x, y, z, rx, ry, rz, c, n = 16) {
  let last;
  for (let j = 0; j <= n / 2; j++) {
    const a = (j * TAU) / n - TAU / 4;
    const next = circle(n, (u, v) =>
      apply([x + rx * u * cos(a), y + ry * v * cos(a), z + rz * sin(a)]),
    );
    if (last) bridge(last, next, c, false);
    last = next;
  }
}
function axis(a, b) {
  let x = b[0] - a[0],
    y = b[1] - a[1],
    z = b[2] - a[2];
  const l = Math.hypot(x, y, z) || 1,
    h = Math.hypot(x, y),
    u = h ? -y / h : 1,
    v = h ? x / h : 0;
  return ([X, Y, Z], s, t) =>
    apply([
      X + s * u - (t * v * z) / l,
      Y + s * v + (t * u * z) / l,
      Z + (t * (x * v - y * u)) / l,
    ]);
}
export function pipe(a, b, r, c, n = 10, rt = r) {
  const p = axis(a, b);
  bridge(
    circle(n, (u, v) => p(a, r * u, r * v)),
    circle(n, (u, v) => p(b, rt * u, rt * v)),
    c,
  );
}
export function beam(a, b, w, d, c) {
  const p = axis(a, b);
  w /= 2;
  d /= 2;
  const end = (m) => [p(m, w, d), p(m, -w, d), p(m, -w, -d), p(m, w, -d)];
  bridge(end(a), end(b), c);
}
export function arc(x, y, z, r, tube, c, start, end, n = 24) {
  let last;
  for (let j = 0; j <= n; j++) {
    const a = start + ((end - start) * j) / n;
    const next = circle(8, (u, v) =>
      apply([x + (r + u * tube) * cos(a), y + (r + u * tube) * sin(a), z + v * tube]),
    );
    if (last) bridge(last, next, c, false);
    last = next;
  }
}
export const ring = (x, y, z, r, tube, c, n = 40) => arc(x, y, z, r, tube, c, 0, TAU, n);
export function rail(x, y, X, Y, z, h = 0.38, c = gold) {
  const n = Math.ceil(Math.hypot(X - x, Y - y) / 0.74);
  for (let j = 0; j <= n; j++) {
    const u = x + ((X - x) * j) / n,
      v = y + ((Y - y) * j) / n;
    pipe([u, v, z], [u, v, z + h], 0.023, c, 6);
  }
  for (const k of [0.48, 1]) pipe([x, y, z + h * k], [X, Y, z + h * k], 0.023, c, 6);
}
export function grille(x, y, z, w, d, c = iron) {
  box(x, y, z + 0.018, w, d, 0.04, black);
  const n = Math.max(3, Math.floor(d / 0.12));
  for (let j = 0; j < n; j++)
    box(x, y - d / 2 + ((j + 0.5) * d) / n, z + 0.064, w * 0.94, (d * 0.5) / n, 0.06, c);
}
export const lamp = (x, y, z, r, c = warm) => orb(x, y, z, r, r, r, glow(c), 8);
export function fan(x, y, z, r, t) {
  cyl(x, y, z + 0.035, r, 0.08, black, 24);
  ring(x, y, z + 0.094, r, 0.055, alloy, 24);
  for (let j = 0; j < 7; j++)
    group(
      x,
      y,
      z + 0.107,
      (t * 2 + j / 7) * TAU,
      () => box(r * 0.53, 0, 0, r * 0.76, r * 0.2, 0.04, steel),
      0.26,
    );
  cyl(x, y, z + 0.13, r * 0.26, 0.12, iron, 12);
}
export function panel(x, y, z, w, d, h, c, cut = 0.12) {
  const band = Math.min(h * 0.2, 0.13);
  box(x, y, z, w, d, h, c, cut);
  box(x, y, z - h / 2 + band * 0.5, w + 0.06, d + 0.06, band, iron, cut);
  box(x, y, z + h / 2 - band * 0.45, w + 0.055, d + 0.055, band, steel, cut);
  box(x, y, z + h / 2, w * 0.87, d * 0.87, 0.058, c, cut);
  for (const u of [-1, 1])
    for (const v of [-1, 1])
      box(
        x + u * (w * 0.5 - 0.07 - cut * 0.5),
        y + v * (d * 0.5 - 0.015),
        z,
        0.09,
        0.07,
        h * 0.84,
        alloy,
      );
}
export function stairs(x, y, z, w, rise, run) {
  const n = Math.ceil(rise / 0.14);
  for (let j = 0; j < n; j++)
    box(
      x,
      y + ((j + 0.5) * run) / n,
      z + ((j + 0.5) * rise) / n,
      w,
      run / n + 0.02,
      rise / n,
      alloy,
    );
  for (const k of [-1, 1]) {
    const X = x + (k * w) / 2;
    beam([X, y, z], [X, y + run, z + rise], 0.085, 0.15, iron);
    pipe([X, y, z + 0.41], [X, y + run, z + rise + 0.41], 0.027, gold);
    for (const i of [0, 0.5, 1])
      pipe([X, y + run * i, z + rise * i], [X, y + run * i, z + rise * i + 0.41], 0.024, gold);
  }
}
