import { randomUUID } from "node:crypto";

// All synchronized wings share both timestamps. Keep the submitted order in
// their text primary keys so retries and restarts need no in-memory state.
export function waveIds(count: number, synchronized: boolean) {
  const campaign = synchronized && count > 1 ? randomUUID() : null;
  const digits = String(count).length;
  return Array.from({ length: count }, (_, i) =>
    campaign ? `${campaign}.${String(i + 1).padStart(digits, "0")}.${count}` : randomUUID(),
  );
}

export function waveDetails(id: string) {
  const match = /\.(\d+)\.(\d+)$/.exec(id);
  return match ? { waveNumber: Number(match[1]), waveCount: Number(match[2]) } : {};
}

export const arrivalOrder = [
  { arrivalTime: "asc" as const },
  { startTime: "asc" as const },
  { id: "asc" as const },
];
