import type { PlanetType } from "@/lib/planets";
import { randomStream, type Plot, type Point, type Route } from "./terrain";

// Local pigments for scraped earth, exposed rock, cliff faces, dust and foliage.
const surface = {
  BANDED: ["#b5774e", "#ffca85", "#6c3e30", "#e4a863", "#836a39"],
  VOLCANIC: ["#654738", "#bd8560", "#271f24", "#ae6c40", "#745033"],
  ICE: ["#7891a1", "#d7f0ff", "#3a5368", "#b9e0f9", "#315165"],
  VERDANT: ["#947746", "#dbc888", "#453927", "#dfb56c", "#507338"],
  OCEAN: ["#93835b", "#ffdd99", "#584739", "#ddc581", "#377154"],
  RINGED: ["#806077", "#deb3ad", "#47304a", "#d8a497", "#a34e77"],
};
const tau = Math.PI * 2;
type Ctx = CanvasRenderingContext2D;

function ellipse(c: Ctx, x: number, y: number, w: number, h: number, color: string, angle = 0) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, w, h, angle, 0, tau);
  c.fill();
}
function bloom(c: Ctx, x: number, y: number, w: number, h: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  g.addColorStop(1, color.slice(0, 7) + "00");
  c.fillStyle = g;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}
function stroke(c: Ctx, path: Path2D, color: string, w: number) {
  c.lineWidth = w;
  c.strokeStyle = color;
  c.stroke(path);
}
function chain(points: Point[], closed = false) {
  const path = new Path2D();
  points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
  if (closed) path.closePath();
  return path;
}
function polygon(c: Ctx, points: Point[], color: string) {
  c.fillStyle = color;
  c.fill(chain(points, true));
}
function line(c: Ctx, a: Point, b: Point, color: string, w = 1) {
  stroke(c, chain([a, b]), color, w);
}

// Poured slabs and small containers have a lit upper face and a recessed side.
function block(c: Ctx, x: number, y: number, w: number, h: number, paint: string) {
  ellipse(c, x + w * 0.7, y + h * 0.1, w * 0.97, w * 0.31, "#120e1699", 0.22);
  polygon(
    c,
    [
      [x, y],
      [x + w, y - 2],
      [x + w, y - h - 2],
      [x, y - h],
    ],
    "#27232a",
  );
  polygon(
    c,
    [
      [x, y],
      [x - w * 0.44, y - 2],
      [x - w * 0.44, y - h - 2],
      [x, y - h],
    ],
    paint,
  );
  polygon(
    c,
    [
      [x, y - h],
      [x - w * 0.44, y - h - 2],
      [x + w * 0.56, y - h - 4],
      [x + w, y - h - 2],
    ],
    paint,
  );
  line(c, [x - w * 0.44, y - h - 2], [x, y - h], "#ffecbb", 0.56);
  line(c, [x, y - h], [x + w, y - h - 2], "#e9bd7a", 0.46);
  for (let i = 1; i < w; i += 1.55)
    line(c, [x + i, y - h - (2 * i) / w], [x + i, y - (2 * i) / w], paint, 0.4);
}

function siteShape(p: Plot, rand: () => number): Point[] {
  const quarry = p.type === "TITANIUM_MINE" || p.type === "SILICATE_MINE";
  if (
    quarry ||
    p.type === "TRADING_HUB" ||
    p.type === "SHIELD_GENERATOR" ||
    p.type === "PLANETARY_DEFENSE"
  ) {
    const n = quarry ? 19 : 14;
    return Array.from({ length: n }, (_, i) => {
      const a = (i * tau) / n;
      const r = quarry ? 1 + rand() * 0.1 : 1;
      return [Math.cos(a) * 53 * r, Math.sin(a) * 19 * r - 9] as Point;
    });
  }
  if (p.type === "SHIPYARD")
    return [
      [-66, -6],
      [-29, -34],
      [35, -35],
      [57, -20],
      [58, -6],
      [13, 13],
      [-23, 13],
    ];
  if (p.type === "STORAGE")
    return [
      [-62, -14],
      [-29, -33],
      [29, -32],
      [58, -19],
      [57, 4],
      [31, 14],
      [-15, 11],
      [-56, 3],
    ];
  return [
    [-54, -20],
    [-37, -31],
    [17, -36],
    [50, -22],
    [54, -3],
    [31, 7],
    [1, 11],
    [-48, 3],
  ];
}

// Grade a ragged perimeter into the local ground. Grain and talus extend
// beyond the retaining walls so the disturbed soil never has a hard border.
function excavate(c: Ctx, plot: Plot, world: PlanetType) {
  const rand = randomStream(plot.type + world);
  const [soil, light, dark, dust] = surface[world];
  const mine = plot.type.endsWith("MINE");
  const radius = mine ? 81 : 73;
  bloom(c, 4, -7, radius + 24, 46, dark + "bf");
  for (let j = 0; j < 90; j++) {
    const a = rand() * tau,
      r = Math.sqrt(rand());
    const x = Math.cos(a) * r * (radius - 4),
      y = Math.sin(a) * r * 26 - 9;
    ellipse(
      c,
      x,
      y,
      6 + rand() * 16,
      2 + rand() * 5,
      (rand() > 0.63 ? dark : soil) + "60",
      rand() * 0.5 - 0.25,
    );
  }
  for (let i = 0; i < 690; i++) {
    const a = rand() * tau,
      r = 0.68 + rand() * 0.47;
    const x = Math.cos(a) * r * radius,
      y = Math.sin(a) * r * 28 - 9;
    const rock = rand() ** 5 * (mine ? 3.4 : 2.1) + 0.14;
    ellipse(c, x + rock * 0.54, y + 0.2, rock * 1.35, rock * 0.44, dark + "89", 0.22);
    ellipse(c, x, y, rock, rock * 0.51, rand() < 0.6 ? soil : dust + "86");
    if (rock > 1) line(c, [x - rock * 0.8, y], [x - rock * 0.3, y - rock * 0.44], light + "cf", 0.57);
  }
}

function terrace(c: Ctx, plot: Plot, world: PlanetType) {
  const rand = randomStream(plot.type + "slab");
  const [, light, dark] = surface[world];
  const mine = plot.type.endsWith("MINE");
  const deck = siteShape(plot, rand);
  const slab = chain(deck, true);
  const district = ["HOUSING_BLOCK", "GOVERNMENT_BUILDING", "TRADING_HUB"].includes(plot.type);
  c.save();
  c.translate(2, 3.1);
  stroke(c, slab, "#180e194f", 4.4);
  c.restore();
  if (mine) {
    for (let j = 3; j > 0; j--) {
      c.save();
      c.scale(1 + j * 0.077, 1 + j * 0.094);
      c.translate(0, -j * 0.5);
      stroke(c, slab, dark + "db", 4.3);
      stroke(c, slab, light + "85", 1.3);
      c.restore();
    }
  }
  deck.forEach(([x, y], i) => {
    const [u, v] = deck[(i + 1) % deck.length];
    if (u >= x) return;
    const h = mine ? 1.5 : district ? 1.3 : 2.6;
    polygon(
      c,
      [
        [x, y],
        [u, v],
        [u, v + h],
        [x, y + h],
      ],
      x > 0 ? "#302d32" : "#6c594b",
    );
    for (let j = 0; j < x - u; j += 5) {
      const py = y + ((v - y) * j) / (x - u);
      line(c, [x - j, py], [x - j, py + h], "#161a22", 1);
      line(c, [x - j + 0.8, py], [x - j + 0.8, py + h], light + "98", 0.65);
    }
  });
  c.fillStyle = district ? "#a18c72" : mine ? "#57493b" : "#69605a";
  c.fill(slab);
  c.save();
  c.clip(slab);
  for (let j = 0; j < 230; j++) {
    ellipse(
      c,
      rand() * 130 - 65,
      rand() * 53 - 36,
      rand() * 6,
      0.3 + rand() * 0.7,
      rand() < 0.6 ? "#120e1825" : "#fff7dd2b",
    );
  }
  for (let x = -90; x < 100; x += 13) {
    line(c, [x, -40], [x - 24, 16], "#15172584", 0.6);
    line(c, [x + 1, -40], [x - 23, 16], "#fcf1d357", 0.44);
  }
  for (let y = -40; y < 25; y += 6) line(c, [-65, y - 4], [65, y + 4], "#29282d87", 0.6);
  c.restore();
  stroke(c, slab, "#352e29", 1.75);
  stroke(c, slab, light + "b0", 0.64);
  c.setLineDash(mine ? [2, 3] : [5, 12]);
  stroke(c, slab, mine ? "#19171a" : "#efe3c1", 1);
  c.setLineDash([]);
  if (plot.type === "STORAGE" || plot.type === "SHIPYARD") {
    for (let i = -2; i <= 2; i++) line(c, [i * 6 + 19, 4], [i * 6 + 15, 9], "#efb645", 0.83);
  }
  if (!plot.level) {
    for (let i = 0; i < 5; i++) {
      block(c, -31 + i * 12, -6 - i * 0.65, 10, rand() * 8 + 4, "#9d9688");
      line(c, [-30 + i * 12, -4], [-30 + i * 12, -27], "#352937", 1.3);
    }
    line(c, [-31, -25], [18, -25], "#d28c36", 2);
    return;
  }
  bloom(c, 0, -8, 64, 20, "#17121aeb");
  bloom(c, 0, -6, 57, 15, "#110d15ef");
}

// Service lights follow the same Béziers as the vehicles. Sample only when
// the settlement changes, and keep both station entrances clear.
function trackside(c: Ctx, route: Route) {
  const track = document.createElementNS("http://www.w3.org/2000/svg", "path");
  track.setAttribute("d", route.d);
  const length = track.getTotalLength();
  const pipeline = route.cargo === "isotope";
  const n = Math.floor((length - 42) / (pipeline ? 74 : 49));
  for (let i = 1; i <= n; i++) {
    const point = track.getPointAtLength(21 + ((length - 42) * i) / (n + 1));
    const x = point.x,
      y = point.y - (route.cargo ? 5 : 3.3);
    const h = route.cargo ? 9 : 5;
    ellipse(c, x + 3, y + 0.7, 5, 1.1, "#170e1b8c", 0.15);
    if (pipeline) {
      block(c, x - 4, y, 8, 5, "#926035");
      line(c, [x - 4, y - 2], [x + 4, y - 4], "#eeb768", 1);
      line(c, [x - 2, y - 7], [x + 2, y - 8], "#a4ffb2", 1.3);
    } else {
      line(c, [x - 1.6, y], [x + 1.6, y], "#2a2527", 1.6);
      line(c, [x, y], [x, y - h], "#352931", 1.6);
      line(c, [x - 0.6, y], [x - 0.6, y - h], "#d7ad74", 0.58);
      line(c, [x - 1, y - h], [x + 2, y - h], "#2b2229", 1.7);
      if (route.cargo) line(c, [x - 1.3, y - 3], [x + 1.3, y - 3], "#c57b43", 1.4);
      bloom(c, x + 1, y - h, 5.2, 4.2, "#ffab3ebf");
      ellipse(c, x + 1, y - h, 1, 0.62, "#fff4bf");
      bloom(c, x + 1, y + 1, 7, 3, "#ffbd553d");
    }
  }
}

function road(c: Ctx, route: Route) {
  const path = new Path2D(route.d);
  const freight = !!route.cargo;
  c.save();
  c.lineCap = "round";
  // The shoulders pick up the local soil and tracks worn by service vehicles.
  stroke(c, path, "#40231a24", freight ? 22 : 17);
  c.setLineDash([0.3, 1, 0.6, 3]);
  stroke(c, path, "#f7d99c44", freight ? 19 : 13);
  c.setLineDash([]);
  stroke(c, path, "#28141929", freight ? 16 : 13);
  stroke(c, path, "#bb8d6070", freight ? 13 : 10);
  stroke(c, path, "#322529ba", freight ? 9 : 7);
  stroke(c, path, "#c0a485", freight ? 8 : 6.2);
  stroke(c, path, "#645249", freight ? 6.6 : 5);
  if (!freight) {
    stroke(c, path, "#a38c71", 4.25);
    stroke(c, path, "#6e594b", 3.3);
    c.setLineDash([2, 5]);
    stroke(c, path, "#fcdd9ba8", 0.7);
  } else {
    // Load-bearing steel spine, visible sleepers and bright running rails.
    stroke(c, path, "#271e22", 6);
    c.setLineDash([1, 2.4]);
    stroke(c, path, "#ac9173", 5.2);
    c.setLineDash([]);
    stroke(c, path, "#453736", 3.8);
    stroke(c, path, "#c7b9a2", 2.5);
    stroke(c, path, "#302b2f", 1.56);
  }
  c.restore();
}

function vegetation(c: Ctx, world: PlanetType, x: number, y: number, r: number) {
  const [soil, light, dark, , leaf] = surface[world];
  ellipse(c, x + r * 0.6, y + r * 0.24, r * 1.72, r * 0.6, "#12132075", 0.18);
  if (world === "VERDANT") {
    // Stepped boughs, sun on the left.
    line(c, [x, y], [x, y - r * 2], dark, 0.8);
    for (let j = 0; j < 3; j++) {
      const w = r * (1 - j * 0.21),
        v = y - (0.3 + j * 0.68) * r;
      polygon(
        c,
        [
          [x - w, v],
          [x, v - 1.6 * w],
          [x + w * 0.82, v],
          [x + 0.28 * w, v - 0.18 * w],
          [x, v + w * 0.2],
        ],
        "#162a23",
      );
      polygon(
        c,
        [
          [x - w, v],
          [x, v - 1.6 * w],
          [x - w * 0.1, v - w * 0.2],
        ],
        j === 2 ? "#98a74b" : leaf,
      );
    }
  } else if (world === "OCEAN") {
    const u = x + r * 0.26,
      v = y - r * 2;
    line(c, [x, y], [u, v], "#3e2e1b", r * 0.27);
    for (let j = 0; j < 7; j++) {
      const a = j * 2.4,
        dx = Math.cos(a) * r * 1.4,
        dy = Math.sin(a) * r * 0.9;
      const branch = new Path2D();
      branch.moveTo(u, v);
      branch.quadraticCurveTo(u + dx * 0.6, v + dy - r, u + dx, v + dy + r * 0.46);
      branch.quadraticCurveTo(u + dx * 0.52, v + dy - 0.26 * r, u, v);
      c.fillStyle = j % 3 === 0 ? "#334628" : dx < 0 ? "#98aa48" : leaf;
      c.fill(branch);
    }
  } else {
    const h = r * (world === "RINGED" ? 2.9 : 0.94);
    polygon(
      c,
      [
        [x - r, y],
        [x - r * 0.3, y - h],
        [x + r, y - r * 0.3],
        [x + r * 0.23, y + r * 0.43],
      ],
      dark,
    );
    polygon(
      c,
      [
        [x - r, y],
        [x - r * 0.3, y - h],
        [x + r * 0.23, y + r * 0.43],
      ],
      soil,
    );
    polygon(
      c,
      [
        [x - r, y],
        [x - r * 0.3, y - h],
        [x - r * 0.35, y - r * 0.2],
      ],
      light,
    );
    if (world === "ICE") ellipse(c, x - r * 0.3, y - r * 0.68, r * 0.84, r * 0.34, "#e1f2ff", -0.16);
  }
}

// Forest margins, drifts and spoil heaps spill beyond the walls. Leave the
// side facing the warehouse clear for the loading track.
function verge(c: Ctx, p: Plot, world: PlanetType, front: boolean) {
  const random = randomStream(world + p.type + "verge");
  const [soil, light, dark] = surface[world];
  const mine = p.type.endsWith("MINE");
  const side = p.type === "ISOTOPE_COLLECTOR" ? 1 : mine ? -1 : random() > 0.5 ? 1 : -1;
  const x = side * (mine ? 61 : 54);
  const y = front ? 4 : -18;
  const tree = world === "OCEAN" || world === "VERDANT";
  const count = mine ? 44 : front ? 9 : 17;
  const group = Array.from({ length: count }, () => {
    const offset = (random() - 0.5) * 2;
    return {
      u: x + offset * (front ? 13 : 23),
      v: y + random() * 11 - Math.abs(offset) * 6,
      r: (1 + random() ** 2 * (front ? 3.5 : 6.8)) * (1 - Math.abs(offset) * 0.6),
    };
  }).sort((a, b) => a.v - b.v);
  for (const { u, v, r } of group) {
    if (!mine || (tree && !front)) {
      vegetation(c, world, u, v, r);
      continue;
    }
    const crystal = p.type === "SILICATE_MINE" && random() < 0.29;
    const h = r * (crystal ? 2.4 : 0.95);
    ellipse(c, u + r * 0.6, v, r * 1.45, r * 0.69, "#1d122680", 0.16);
    polygon(
      c,
      [
        [u - r, v],
        [u - r * 0.23, v - h],
        [u + r * 0.68, v - h * 0.64],
        [u + r, v],
        [u, v + r * 0.38],
      ],
      crystal ? "#355462" : dark,
    );
    polygon(
      c,
      [
        [u - r, v],
        [u - r * 0.23, v - h],
        [u + r * 0.37, v - h * 0.56],
        [u, v + r * 0.38],
      ],
      crystal ? "#81c3c6" : soil,
    );
    line(c, [u - r, v], [u - r * 0.23, v - h], crystal ? "#c4f9ff" : light, 0.72);
  }
}

function furnish(c: Ctx, p: Plot, world: PlanetType, front: boolean) {
  const rand = randomStream(p.type + front);
  const [, light, dark] = surface[world];
  const city =
    p.type === "HOUSING_BLOCK" || p.type === "GOVERNMENT_BUILDING" || p.type === "TRADING_HUB";
  const mine = p.type.endsWith("MINE");
  verge(c, p, world, front);
  for (const sign of [-1, 1]) {
    const edge = sign * 54;
    if (front) {
      // The foreground lip overlaps the building's base and hides the sprite edge.
      for (let i = 0; i < (mine ? 38 : 14); i++) {
        const x = sign * (23 + rand() * 37);
        const y = 10 - Math.abs(x) * 0.16 + rand() * 6;
        vegetation(c, world, x, y, (0.25 + rand() ** 3) * (city ? 3.9 : mine ? 3.1 : 1.55));
      }
      if (!city && p.type !== "SHIELD_GENERATOR" && p.type !== "PLANETARY_DEFENSE") {
        for (let i = 0; i < Math.min(p.stage, 3); i++)
          block(c, sign * (33 + i * 7), 6 - i * 2, 6, 3 + rand() * 3, i === 0 ? "#e49846" : "#bab2a0");
      }
      // Short runs of curb and marker lamps. Leave a break facing the road.
      const y = mine ? 9 : 11;
      line(c, [sign * 13, y], [sign * 31, y - 3], dark, 2.25);
      line(c, [sign * 13, y - 1], [sign * 31, y - 4], light, 0.85);
      const x = sign * 24;
      line(c, [x, y - 2], [x, y - 6], "#252331", 1);
      bloom(c, x, y - 6, 5, 4, "#ff9b3089");
      ellipse(c, x, y - 6, 1, 0.75, "#fff5b4");
    } else {
      for (let i = 0; i < (city ? 9 : 4); i++) {
        vegetation(c, world, edge + sign * (rand() * 16 - 6), -27 + rand() * 16, 1.3 + rand() * 4);
      }
      if (p.stage >= 2 && (sign === 1 || city || mine)) {
        const x = edge - sign * 4;
        const y = -14;
        block(c, x - 4, y, 10, 5, "#cdba98");
        block(c, x + 4, y - 4, 9, 7, "#777278");
        if (city) {
          for (let j = 0; j < 3; j++) {
            const h = 7 + rand() * 12,
              u = x + j * 6 - 7,
              v = y - 8;
            block(c, u, v, 6, h, "#9e8770");
            for (let k = 4; k < h; k += 3) line(c, [u + 1, v - k], [u + 4, v - k - 1], "#fcaf41", 0.8);
          }
        } else {
          line(c, [x, y - 4], [x, y - 24], "#282934", 1.6);
          line(c, [x - 0.6, y - 4], [x - 0.6, y - 25], "#d4c3a7", 0.7);
          line(c, [x - 4, y - 20], [x + 4, y - 20], "#433b38", 1.6);
          ellipse(c, x, y - 25, 0.94, 0.8, "#ff713a");
        }
      }
    }
  }
}

// Static layers are repainted only when the colony changes. The transport and
// weather layers can run independently without repainting terrain each frame.
export function paintSite(
  canvas: HTMLCanvasElement,
  plots: Plot[],
  roads: Route[],
  world: PlanetType,
  front: boolean,
) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const c = context;
  const scale = canvas.width / 800;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.clearRect(0, 0, 800, 300);
  c.lineJoin = "round";
  function atSite(plot: Plot, paint: () => void) {
    c.save();
    c.translate(plot.x, plot.y);
    c.scale(plot.size / 100, plot.size / 100);
    paint();
    c.restore();
  }
  if (!front) {
    for (const p of plots) atSite(p, () => excavate(c, p, world));
    for (const r of roads) road(c, r);
    for (const r of roads) trackside(c, r);
    for (const p of plots) atSite(p, () => terrace(c, p, world));
  }
  for (const p of plots) atSite(p, () => furnish(c, p, world, front));
}
