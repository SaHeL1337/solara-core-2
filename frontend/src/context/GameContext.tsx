import type { TradingActivity } from "@/pages/game/freight/activityTypes";
import type { PlanetType } from "@/lib/planets";
import { createContext, useContext, useState, useRef, useCallback, useEffect, ReactNode } from "react";
import api from "@/lib/api";

export interface Tag {
  id: string;
  name: string;
  color: string;
  properties: Record<string, any>;
}

export interface PlanetTemplate {
  description?: string;
  id: string;
  name: string;
  buildings: string[];
  ships: Record<string, number>;
  tagId: string | null;
  tag?: Tag | null;
  isPredefined?: boolean;
}

// Define strict types for our resources and state
export interface Planet {
  planetType?: PlanetType;
  id: string;
  name: string;
  titanium: number;
  silicate: number;
  isotope: number;
  x: number;
  y: number;
  production: {
    titanium: number;
    silicate: number;
    isotope: number;
  };
  productionBreakdown?: Record<
    keyof Planet["production"],
    {
      type: string;
      name: string;
      level: number;
      base: number;
      sources: { label: string; percent: number; amount: number }[];
      total: number;
    }
  >;
  population: number;
  populationCapacity: number;
  storageCapacity: number;
  buildingLevels?: Record<string, number>;
  trading?: TradingActivity;
  shipments?: number;
  marketTrips?: number;
  marketRoom?: Partial<Record<"titanium"|"silicate"|"isotope", number>>;
  tags: Tag[];
  planId?: string | null;
  autoBuild?: boolean;
  autoShips?: boolean;
  queue?: any[];
  conquest?: {
    isActive: boolean;
    progress: number;
    conquestPoints: number;
    conquestPointsRequired: number;
    initiatorId: string;
  };
}

export type CommanderCounts = { registered: number; online: number; today: number };

export interface UserState {
  population?: CommanderCounts & {
    peak: number;
    breakdown?: { humans: CommanderCounts; bots: CommanderCounts };
  };
  id: string;
  username: string;
  flux: number;
  analysis?: {points:number;target:number};
  planets: Pick<Planet, "id" | "name" | "x" | "y" | "tags">[];
  licenses: { total: number; owned: number; reserved: number; free: number; next: number };
  researchedNodes: { nodeId: string }[];
  isSetupComplete: boolean;
  graceUntil?: string | null;
  isDefeated: boolean;
  displayName: string | null;
  playerClass: string | null;
  tags: Tag[];
  templates: PlanetTemplate[];
}

export function hasPlanning(user: UserState | null) {
  return !!user?.researchedNodes.some(node => node.nodeId === "PLANNING");
}

interface GameContextType {
  user: UserState | null;
  selectedPlanet: Planet | null;
  isLoading: boolean;
  switchingPlanet: boolean;
  isCoreOffline: boolean;
  refreshUser: () => Promise<void>;
  selectPlanet: (planetId: string) => void;
}

const GameContext = createContext<GameContextType | undefined>(undefined);

const selectionKey = (userId: string) => "solara:activePlanet:" + userId;

function savedPlanet(userId: string) {
  try {
    return localStorage.getItem(selectionKey(userId));
  } catch {
    return null;
  }
}

export function GameProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserState | null>(null);
  const [selectedPlanet, setSelectedPlanet] = useState<Planet | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCoreOffline, setIsCoreOffline] = useState(false);

  const desired = useRef<string | null>(null);
  const version = useRef("");
  const request = useRef(0);
  const switching = useRef(false);
  const [switchingPlanet, setSwitchingPlanet] = useState(false);
  const activeId = useRef<string | null>(null);
  const fetchUser = useCallback(async () => {
    const current = ++request.current;
    try {
      const { data } = await api.get<
        Omit<UserState, "planets" | "templates"> & {
          templates?: PlanetTemplate[];
          active: Planet | null;
          version: string;
          planets?: (Omit<UserState["planets"][number], "tags"> & { tagIds: string[] })[];
        }
      >("/users/state", {
        params: {
          view: "active",
          visible: document.hidden ? 0 : 1,
          planetId: desired.current || undefined,
          version: version.current,
        },
      });
      if (current !== request.current) return;
      const { active, version: key, planets, ...account } = data;
      if (desired.current === null) {
        const saved = savedPlanet(data.id);
        if (saved && saved !== active?.id && planets?.some((p) => p.id === saved)) {
          desired.current = saved;
          return await fetchUser();
        }
      }
      version.current = key;
      desired.current = active?.id ?? "";
      activeId.current = desired.current;
      setUser((prev) => ({
        ...account,
        templates: account.templates ?? prev?.templates ?? [],
        planets:
          planets?.map(({ tagIds, ...p }) => ({
            ...p,
            tags: account.tags.filter((t) => tagIds.includes(t.id)),
          })) ??
          prev?.planets ??
          [],
      }));
      if (active?.trading) active.trading.receivedAt = Date.now();
      setSelectedPlanet(active);
      setIsCoreOffline(false);
    } catch (error: any) {
      if (current !== request.current) return;
      desired.current = activeId.current;
      console.error("Failed to fetch user state:", error);
      // Check if it's a network error or gateway status
      if (!error.response || [502, 503, 504].includes(error.response.status)) {
        setIsCoreOffline(true);
      }
    } finally {
      if (current === request.current) {
        switching.current = false;
        setSwitchingPlanet(false);
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    const key = selectionKey(user.id);
    try {
      if (selectedPlanet?.id) localStorage.setItem(key, selectedPlanet.id);
      else localStorage.removeItem(key);
    } catch {
      // Storage may be disabled. Switching planets still works in memory.
    }
  }, [user?.id, selectedPlanet?.id]);

  useEffect(() => {
    fetchUser();
    const refreshVisible = () => {
      if (!document.hidden && !switching.current) void fetchUser();
    };
    const interval = setInterval(refreshVisible, 30000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [fetchUser]);

  const selectPlanet = (planetId: string) => {
    if (!user) return;
    const planet = user.planets.find((p) => p.id === planetId);
    if (planet && desired.current !== planetId) {
      desired.current = planetId;
      switching.current = true;
      setSwitchingPlanet(true);
      void fetchUser();
    }
  };

  return (
    <GameContext.Provider
      value={{
        user,
        selectedPlanet,
        isLoading,
        switchingPlanet,
        isCoreOffline,
        refreshUser: fetchUser,
        selectPlanet,
      }}
    >
      {children}
    </GameContext.Provider>
  );
}

export function useGame() {
  const context = useContext(GameContext);
  if (context === undefined) {
    throw new Error("useGame must be used within a GameProvider");
  }
  return context;
}
