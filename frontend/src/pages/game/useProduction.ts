import { useEffect, useState } from "react";
import api from "@/lib/api";
import { finishedShips, orderProgress, type Departure, type ShipOrder } from "@/lib/shipProduction";

export function useProduction(planetId?: string) {
  const [queue, setQueue] = useState<ShipOrder[]>([]);
  const [departures, setDepartures] = useState<Departure[]>([]);

  useEffect(() => {
    if (!planetId) return;
    let previous: ShipOrder[] = [];
    let lastSnapshot = 0;
    let timer: ReturnType<typeof setTimeout>;
    const request = new AbortController();
    async function refresh() {
      let delay = 10000;
      try {
        const ids = previous.slice(0, 12).map((order) => order.id);
        const { data } = await api.get<{ data: ShipOrder[] }>("/ships/production", {
          params: { planetId, watch: ids.length ? ids.join(",") : undefined },
          signal: request.signal,
        });
        if (request.signal.aborted) return;
        const now = Date.now();
        // Never replay old orders on entry or after a sleeping tab reconnects.
        if (!document.hidden && now - lastSnapshot < 20000) {
          const finished = finishedShips(previous, data.data);
          if (finished.length) setDepartures(finished);
        }
        lastSnapshot = now;
        previous = data.data.filter((row) => row.status !== "COMPLETED");
        setQueue(previous);
        const running = previous[0];
        if (running?.startedAt && !document.hidden) {
          // Wait until the next ship is due, then check for the worker's tick.
          delay = Math.min(delay, Math.max(2000, orderProgress(running, now).nextFinish - now + 250));
        }
      } catch (error) {
        if (!request.signal.aborted) console.error("Could not refresh ship production", error);
      }
      if (!request.signal.aborted) timer = setTimeout(refresh, delay);
    }
    const resetHistory = () => {
      lastSnapshot = 0;
    };
    document.addEventListener("visibilitychange", resetHistory);
    refresh();
    return () => {
      clearTimeout(timer);
      request.abort();
      document.removeEventListener("visibilitychange", resetHistory);
    };
  }, [planetId]);
  return { queue, departures };
}
