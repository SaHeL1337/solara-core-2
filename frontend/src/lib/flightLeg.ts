type Schedule = {
  status: string;
  startTime: string;
  arrivalTime: string;
  scanSeconds?: number;
  expeditionSeconds?: number;
  returnArrivalTime?: string;
  departedAt?: string;
};
// Work at the target (scanning, mining or holding a siege) isn't travel time.
export function flightLeg(f: Schedule, now: number) {
  const returning = f.status === "RETURNING";
  if (!returning && f.status !== "EN_ROUTE") return null;
  const launch = Date.parse(f.startTime);
  const arrive = Date.parse(f.arrivalTime);
  const travel = arrive - launch - ((f.scanSeconds ?? 0) + (f.expeditionSeconds ?? 0)) * 1000;
  const end = returning ? Date.parse(f.returnArrivalTime ?? "") : launch + travel;
  // Miners record departure. Rift recalls rewrite arrival to the turn-around
  // time. Other fleets can spend hours on station before the return leg.
  const start = returning
    ? f.departedAt
      ? Date.parse(f.departedAt)
      : Math.max(arrive, end - travel)
    : launch;
  if (!(end > start)) return null;
  return {
    returning,
    start,
    end,
    progress: Math.max(0, Math.min(1, (now - start) / (end - start))),
  };
}
