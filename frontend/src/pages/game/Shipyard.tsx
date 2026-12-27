import { orderProgress, type ShipOrder } from "@/lib/shipProduction";
import WikiLink from "@/wiki/WikiLink";
import { useEffect, useState, useCallback, useRef } from "react";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import ShipList from "@/components/game/ShipList";
import ShipQueueList from "@/components/game/ShipQueueList";

export default function Shipyard() {
  const { selectedPlanet, refreshUser } = useGame();

  const [availableShips, setAvailableShips] = useState<Record<string, any>>({});
  const [currentShips, setCurrentShips] = useState<any[]>([]);
  const [queue, setQueue] = useState<ShipOrder[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isQueueing, setIsQueueing] = useState(false);
  const [now, setNow] = useState(Date.now());
  const prevPlanetId = useRef<string | null>(null);
  const lastFetchTriggerRef = useRef<number>(0);

  const fetchShips = useCallback(async () => {
    if (!selectedPlanet?.id) return;
    try {
      const { data } = await api.get(`/ships/ships?planetId=${selectedPlanet.id}`);
      setAvailableShips(data.data.available);
      setCurrentShips(data.data.current);
      setQueue(data.data.queue);
      setNow(Date.now());
    } catch (err) {
      console.error("Failed to fetch ships", err);
    }
  }, [selectedPlanet?.id]);

  useEffect(() => {
    const loadData = async () => {
      if (prevPlanetId.current !== selectedPlanet?.id) {
        setIsLoading(true);
        setAvailableShips({});
        setCurrentShips([]);
        setQueue([]);
      }

      await fetchShips();

      setIsLoading(false);
      if (selectedPlanet?.id) {
        prevPlanetId.current = selectedPlanet.id;
      }
    };
    if (selectedPlanet) {
      loadData();
    }
  }, [selectedPlanet?.id, fetchShips]);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (queue.length > 0 && queue[0].startedAt) {
      interval = setInterval(() => {
        setNow(Date.now());
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [queue]);

  useEffect(() => {
    const active = queue[0];
    if (active?.pausedAt || !active?.startedAt || now < orderProgress(active, now).nextFinish) return;
    if (now - lastFetchTriggerRef.current < 2500) return;
    lastFetchTriggerRef.current = now;
    fetchShips();
    refreshUser();
  }, [now, queue, fetchShips, refreshUser]);

  useEffect(() => {
    const timer = setInterval(fetchShips, 15000);
    return () => clearInterval(timer);
  }, [fetchShips]);
  const handleQueueShips = async (type: string, quantity: number) => {
    if (!selectedPlanet) return;
    try {
      setIsQueueing(true);
      await api.post("/ships/queue", {
        planetId: selectedPlanet.id,
        shipType: type,
        quantity,
      });
      await fetchShips();
      await refreshUser();
    } catch (err) {
      console.error("Failed to queue ships", err);
    } finally {
      setIsQueueing(false);
    }
  };

  if (!selectedPlanet) {
    return <div className="p-4 text-foreground">Select a planet to view the shipyard.</div>;
  }

  if (isLoading) {
    return <div className="p-4 text-foreground">Loading shipyard...</div>;
  }

  return (
    <div className="orders space-y-4">
      <h1>
        Shipyard
        <WikiLink topic="ships" />
      </h1>
      {selectedPlanet.conquest?.isActive && (
        <p>
          Shipyard paused.{" "}
          <a className="text-primary" href={"/conquest/" + selectedPlanet.id}>
            View siege →
          </a>
        </p>
      )}
      <ShipQueueList queue={queue} availableShips={availableShips} now={now} />
      <ShipList
        selectedPlanet={selectedPlanet}
        availableShips={availableShips}
        currentShips={currentShips}
        onQueueShips={handleQueueShips}
        isQueueing={isQueueing || !!selectedPlanet.conquest?.isActive}
      />
    </div>
  );
}
