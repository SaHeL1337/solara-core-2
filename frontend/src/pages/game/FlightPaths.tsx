import { useEffect, useState } from "react";
import { CircleMarker, Polyline } from "react-leaflet";

type Point = { x: number; y: number };
export type Movement = {
  id: string;
  missionType: string;
  originId: string;
  targetId: string;
  origin: Point | null;
  target: Point | null;
  targetX: number | null;
  targetY: number | null;
  status: string;
  cargoLimit?: number;
  miningRate?: number;
  recovery?: boolean;
  departedAt?: string;
  resources?: { type: string; amount: number }[];
  ships?: { type: string; count: number }[];
  scanSeconds?: number;
  startTime: string;
  arrivalTime: string;
  returnArrivalTime?: string;
};

function route(m: Movement, now: number) {
  const a = m.origin;
  const b = m.target ?? (m.targetX != null && m.targetY != null ? { x: m.targetX, y: m.targetY } : null);
  if (!a || !b || m.status === "HOLDING" || m.status === "OPERATING") return null;
  const returning = m.status === "RETURNING";
  const start = Date.parse(returning ? (m.departedAt ?? m.arrivalTime) : m.startTime);
  const end = returning
    ? Date.parse(m.returnArrivalTime ?? "")
    : Date.parse(m.arrivalTime) - (m.scanSeconds ?? 0) * 1000;
  if (!(end > start)) return null;
  const progress = Math.max(0, Math.min(1, (now - start) / (end - start)));
  return (
    <FlightPath
      key={m.id}
      origin={a}
      target={b}
      returning={returning}
      progress={returning ? 1 - progress : progress}
    />
  );
}

// A preview follows exactly the route the moving marker will travel.
export function FlightPath({
  origin: a,
  target: b,
  progress,
  hostile = false,
  returning = false,
}: {
  origin: Point;
  target: Point;
  progress?: number;
  hostile?: boolean;
  returning?: boolean;
}) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const point = (t: number): [number, number] => {
    const bend = 0.4 * t * (1 - t);
    return [a.y + dy * t + dx * bend, a.x + dx * t - dy * bend];
  };
  const color = hostile ? "#ff577d" : returning ? "#6de3ca" : "#ffb479";
  return (
    <Polyline
      positions={Array.from({ length: 25 }, (_, i) => point(i / 24))}
      interactive={false}
      pathOptions={{ color, weight: hostile ? 2.5 : 1.6, dashArray: "2 6", opacity: 0.85 }}
    >
      {progress !== undefined && (
        <CircleMarker
          center={point(progress)}
          radius={4}
          interactive={false}
          pathOptions={{ color, weight: 2, fillColor: "#fff7da", fillOpacity: 1 }}
        />
      )}
    </Polyline>
  );
}

export function FlightPaths({ movements }: { movements: Movement[] }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!movements.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [movements.length]);
  return <>{movements.map((m) => route(m, now))}</>;
}
