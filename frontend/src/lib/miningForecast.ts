import type { Planet } from "@/context/GameContext";

export type Field = {
  composition: string;
  rarity: number;
  available: number;
  initial: number;
  rate: number;
  miners: number;
  commanders: number;
  depletedAt: string | null;
  depletion: number | null;
  expiresAt: string | null;
  demand: { rate: number; room: number; start: number }[];
};
export const ores = ["titanium", "silicate", "isotope"] as const;
export type Site = Record<(typeof ores)[number], number> & { field: Field };
export type Model = { speed: number; rate: number; capacity: number };

export function forecast(
  site: Site,
  planet: Planet,
  model: Model,
  maximum: number,
  manual: number | null,
  distance: number,
) {
  const { field: f } = site;
  const now = Date.now(),
    travel = Math.ceil(distance / model.speed),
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
          (sum, d) => sum + Math.min(d.room, (Math.max(0, t - d.start) * d.rate) / 60000),
          0,
        ),
    );
  const room = Math.max(
    0,
    Math.min(
      ...ores.map((k) =>
        site[k] ? ((planet.storageCapacity - planet[k]) * f.available) / site[k] : Infinity,
      ),
    ),
  );
  // A partial last hold is useful when the entire forecast haul fits at home.
  const haul = available(end) || available(arrival) / 2;
  const ships = haul <= room ? Math.ceil(haul / model.capacity) : Math.floor(room / model.capacity);
  const recommended = Math.min(maximum, Math.max(1, ships));
  const count = Math.min(manual ?? recommended, maximum);
  const load = (t: number) => Math.max(0, (count * model.rate * (t - arrival)) / 60000);
  let lo = arrival,
    hi = count ? end : arrival;
  while (hi - lo > 1) {
    const mid = Math.floor((hi + lo) / 2);
    if (load(mid) < available(mid)) lo = mid;
    else hi = mid;
  }
  const cargo = Math.min(count * model.capacity, Math.round(load(hi)));
  const warning =
    expiry <= arrival
      ? f.rarity===5 ? "Belt disperses before arrival." : "Site disperses before arrival."
      : !available(arrival)
        ? "Likely depleted on arrival. Only shared debris may remain."
        : cargo > room
          ? "Storage may overflow. Excess ore is lost."
          : cargo < count * model.capacity
            ? "Expect a partial load at current demand."
            : "";
  return {
    travel,
    count,
    cargo,
    warning,
    recommended,
    late: expiry <= arrival,
    roundTrip: 2 * travel + Math.max(0, hi - arrival) / 1000,
  };
}
