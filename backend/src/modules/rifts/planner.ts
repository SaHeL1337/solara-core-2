import { prisma } from "../../lib/prisma";
import { clock, profile, simulate, totals, units, type Context, type Counts } from "./operation";
import { distance, life, prizes, spec, strength } from "./rules";

const proposal = "~proposed";
export function forecast(c: Context, id: string, ly: number, now: number, ships: Counts) {
  const rows = units(ships);
  const flight = Math.ceil(ly / Math.min(...rows.map((s) => spec(s.type).distancePerSecond)));
  const arrival = now + flight * 1000;
  const future = simulate({
    ...c,
    fleets: [
      ...c.fleets,
      { id: proposal, userId: id, arrivalTime: new Date(arrival), ships: rows },
    ],
  });
  const after = future.fleets.find((f) => f.id === proposal)!;
  const late = arrival >= (future.closed ?? clock(c.rift) + life);
  let cost = 0,
    crew = 0;
  const losses: Counts = {};
  for (const s of after.ships) {
    const lost = ships[s.type] - s.count;
    const price = spec(s.type).cost;
    if (lost) losses[s.type] = lost;
    cost += lost * (price.titanium + price.silicate + price.isotope);
    crew += price.population * ships[s.type];
  }
  const pool = profile(c.rift.signature, future.level).pool;
  const reward =
    future.closed && !late
      ? (prizes(future.entries, pool, c.rift.signature < 0).find((e) => e.userId === id)?.reward ??
        0)
      : 0;
  const encounters = future.fights.filter(
    (f) => f.report.at >= arrival && f.fleetIds.includes(proposal),
  );
  return {
    ships,
    flight,
    late,
    losses,
    cost,
    crew,
    reward,
    pool,
    destroyed: !strength(after.ships),
    seconds: future.closed && !late ? Math.ceil((future.closed - now) / 1000) : null,
    battles: encounters.length,
    first: encounters[0]?.report ?? null,
  };
}

// Search a bounded set of formations, independent of empire size. Try both
// specialists on their own, a mixed escort, fast assault and a full relief fleet.
export function suggest(c: Context, id: string, ly: number, now: number, available: Counts) {
  const options = units(available).filter((s) => spec(s.type)?.offense > 0);
  let best: ReturnType<typeof forecast> | null = null;
  let score = Infinity;
  const seen = new Set<string>();
  const attack = ["FIGHTER", "BATTLESHIP"];
  const guard = ["SENTINEL", "BULWARK", "DREADNOUGHT"];
  const cap = options.reduce((n, s) => n + s.count * spec(s.type).cost.population, 0);
  const patterns = [
    ...options.map((s) => [s.type]),
    attack,
    guard,
    [...attack, ...guard],
    ["FIGHTER", "SENTINEL", "SENTINEL", "SENTINEL"],
  ];
  for (const types of patterns) {
    const choices = types.flatMap((type) => options.filter((s) => s.type === type));
    if (!choices.length) continue;
    for (let budget = 1; ; budget = Math.ceil(budget * 1.6)) {
      const sample: Counts = {};
      for (const row of choices) {
        const n =
          budget >= cap
            ? row.count
            : Math.min(
                row.count,
                Math.round(budget / choices.length / spec(row.type).cost.population),
              );
        if (n > 0) sample[row.type] = Math.min(row.count, (sample[row.type] ?? 0) + n);
      }
      const key = JSON.stringify(sample);
      if (Object.keys(sample).length && !seen.has(key)) {
        seen.add(key);
        const plan = forecast(c, id, ly, now, sample);
        if (!plan.late && plan.seconds && !plan.destroyed && plan.reward) {
          // Price casualties in materials and avoid tying up hundreds of
          // extra crew to save a minute on the operation.
          const rank = plan.cost / 150 + plan.crew * 0.13 + plan.seconds / 900 - plan.reward * 0.2;
          if (rank < score) {
            best = plan;
            score = rank;
          }
        }
      }
      if (budget >= cap) break;
    }
  }
  return best;
}

export async function planOrder(id: string, userId: string, planetId: string, requested?: Counts) {
  const [rift, world] = await Promise.all([
    prisma.wormhole.findUnique({
      where: { id },
      include: { spaceObject: { select: { x: true, y: true } } },
    }),
    prisma.planet.findFirst({
      where: { id: planetId, ownerId: userId },
      include: { spaceObject: { select: { x: true, y: true } }, ships: true },
    }),
  ]);
  if (!world || !rift || rift.isClosed) return null;
  const home = totals(world.ships);
  if (
    requested &&
    (!Object.keys(requested).length ||
      Object.entries(requested).some(
        ([type, n]) =>
          !spec(type)?.offense || !Number.isSafeInteger(n) || n <= 0 || n > (home[type] ?? 0),
      ))
  )
    return null;
  const [entries, fleets] = await Promise.all([
    prisma.riftContribution.findMany({ where: { wormholeId: id } }),
    prisma.fleetMovement.findMany({
      where: { targetId: id, status: { in: ["HOLDING", "EN_ROUTE"] } },
      include: { ships: true },
    }),
  ]);
  const ctx = { rift, entries, fleets };
  const ly = distance(world.spaceObject, rift.spaceObject);
  const now = Date.now();
  const plan = requested
    ? forecast(ctx, userId, ly, now, requested)
    : suggest(ctx, userId, ly, now, home);
  if (plan) return { plan };
  const all = totals(units(home).filter((s) => spec(s.type)?.offense > 0));
  if (!Object.keys(all).length) return { plan: null, reason: "No warships at home." };
  const fallback = forecast(ctx, userId, ly, now, all);
  const reason = fallback.late
    ? "Too late for this formation. Try a faster fleet."
    : fallback.destroyed
      ? "Even all available warships would be lost. Wait for escorts."
      : fallback.seconds
        ? "No Flux expected for this fleet."
        : "More support needed before the rift fades.";
  return { plan: null, reason };
}
