export type ShipOrder = {
  id: string;
  shipType: string;
  name?: string;
  quantity: number;
  completedCount: number;
  durationSec: number;
  pausedAt?:string|null;
  startedAt: string | null;
  status: "PENDING" | "BUILDING" | "COMPLETED";
};

// The worker advances startedAt by exactly one ship duration for every
// completion. Reconstruct the fixed order timeline across these updates.
export function orderProgress(order: ShipOrder, now: number) {
  if(order.pausedAt)now=Date.parse(order.pausedAt);
  const unit = order.durationSec * 1000;
  const total = unit * order.quantity;
  const start = order.startedAt ? Date.parse(order.startedAt) : now;
  const elapsed = Math.min(total, unit * order.completedCount + Math.max(0, now - start));
  return {
    percent: total > 0 ? (elapsed / total) * 100 : 0,
    secondsLeft: Math.ceil((total - elapsed) / 1000),
    nextFinish: start + unit,
    finish: start + unit * (order.quantity - order.completedCount),
  };
}

export type Departure = { id: string; type: string };

// Ship inventory also changes on fleet arrivals, combat and transfers. Compare
// per-order counts instead, including the last ship of a completed order.
export function finishedShips(previous: ShipOrder[], snapshot: ShipOrder[]) {
  const launches: Departure[] = [];
  const counts = new Map(snapshot.map((row) => [row.id, row.completedCount]));
  for (const order of previous) {
    const completed = counts.get(order.id) ?? 0;
    for (let count = order.completedCount + 1; count <= completed; count++) {
      launches.push({ id: order.id + "-" + count, type: order.shipType });
    }
  }
  return launches;
}
