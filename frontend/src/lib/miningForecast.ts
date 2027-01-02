import type { Planet } from "@/context/GameContext";

export type Field = {
  composition: string;
  rarity: number;
  available: number;
  initial: number;
  rate: number;
  fleets: number;
  contested: boolean;
  committed: boolean;
  miners: number;
  commanders: number;
  depletedAt: string | null;
  depletion: number | null;
  expiresAt: string | null;
  demand: { rate: number; room: number; start: number; carry: number }[];
};
export const ores = ["titanium", "silicate", "isotope"] as const;
export type Site = Record<(typeof ores)[number], number> & { field: Field };
export type Model = { speed: number; rate: number; capacity: number };

export function miningDeadline(expiresAt: string | null, depletion: number | null, arrival: number) {
  if (expiresAt && arrival >= Date.parse(expiresAt)) return "Too late · Expires before arrival";
  if (depletion != null && arrival >= depletion) return "Too late · Depleted before arrival";
  return "";
}

export function forecast(
  site: Site,
  planet: Planet,
  model: Model,
  maximum: number,
  manual: number | null,
  distance: number,
  now = Date.now(),
) {
  const { field: f } = site;
  const travel = Math.ceil(distance / model.speed),
    arrival = now + travel * 1000;
  const expiry = f.expiresAt ? Date.parse(f.expiresAt) : Infinity;
  // Search whole milliseconds. With a fractional upper bound (e.g. 29 ore/min)
  // the rounded midpoint can equal lo forever, even when hi - lo exceeds 1.
  const fillMs = Math.ceil((60000 * model.capacity) / model.rate);
  const end = Math.min(expiry, arrival + fillMs);
  const available = (t: number) =>
    Math.max(
      0,
      f.available -
        f.demand.reduce(
          (sum, d) => sum + Math.min(
            d.room, Math.max(0, Math.floor(((t - d.start) * d.rate + d.carry) / 60000)),
          ),
          0,
        ),
    );
  const room = Math.max(
    0,
    Math.min(
      ...ores.map((k) =>
        site[k]
          ? ((planet.storageCapacity - (planet.marketRoom?.[k] ?? 0) - planet[k]) * f.available) /
            site[k]
          : Infinity,
      ),
    ),
  );
  // Count what a ship can actually extract before a hard deadline. If other
  // fleets could exhaust the field during a run, aim for a share, not zero.
  const deadline = miningDeadline(f.expiresAt, f.depletion, arrival);
  const onArrival = deadline ? 0 : available(arrival);
  const lateReason = deadline || (!onArrival ? "Too late · Depleted before arrival" : "");
  const yieldPerShip = Math.min(
    model.capacity,
    Math.max(0, ((end - arrival) * model.rate) / 60000),
  );
  const haul = Math.min(onArrival, Math.max(available(end), onArrival / 2));
  const needed = yieldPerShip ? Math.ceil(haul / yieldPerShip) : 0;
  const storageLimit = haul > room && yieldPerShip ? Math.floor(room / yieldPerShip) : needed;
  const recommended = lateReason ? 0 : Math.min(maximum, Math.max(1, Math.min(needed, storageLimit)));
  const count = Math.min(manual ?? recommended, maximum);
  // Salvage boosts are rounded once for the combined fleet.
  const rate = Math.round(count * model.rate);
  const load = (t: number) => Math.max(0, (rate * (t - arrival)) / 60000);
  let lo = arrival,
    hi = count
      ? Math.min(expiry, arrival + Math.ceil((count * model.capacity * 60000) / rate))
      : arrival;
  while (hi - lo > 1) {
    const mid = Math.floor((hi + lo) / 2);
    if (load(mid) < available(mid)) lo = mid;
    else hi = mid;
  }
  const cargo = Math.min(onArrival, count * model.capacity, Math.max(0, Math.round(load(hi))));
  const left = Math.max(0, Math.round(available(hi)) - cargo);
  const warning = cargo > room ? "Storage may overflow. Excess ore is lost." : "";
  const speedOnly =
    f.committed && !f.contested && !f.expiresAt && !lateReason && !warning &&
    f.demand.reduce((sum, d) => sum + d.room, 0) >= f.available;
  return {
    speedOnly,
    travel,
    count,
    cargo,
    warning,
    recommended,
    needed,
    left,
    onArrival,
    storageLimited: storageLimit < needed && storageLimit < maximum,
    late: !!lateReason,
    lateReason,
    roundTrip: 2 * travel + Math.max(0, hi - arrival) / 1000,
  };
}
