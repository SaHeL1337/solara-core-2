import type { PlanetType } from "@/lib/planets";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  ReactNode,
} from "react";
import api from "@/lib/api";

export interface Tag {
  id: string;
  name: string;
  color: string;
  properties: Record<string, any>;
}

export interface PlanetTemplate {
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
  productionBreakdown?: Record<keyof Planet["production"], {
    type: string;
    name: string;
    level: number;
    base: number;
    sources: { label: string; percent: number; amount: number }[];
    total: number;
  }>;
  population: number;
  populationCapacity: number;
  storageCapacity: number;
  tags: Tag[];
  queue?: any[];
  conquest?: {
    isActive: boolean;
    progress: number;
    conquestPoints: number;
    conquestPointsRequired: number;
    initiatorId: string;
  };
}

export interface UserState {
  id: string;
  username: string;
  flux: number;
  planets: Planet[];
  isSetupComplete: boolean;
  isDefeated: boolean;
  displayName: string | null;
  playerClass: string | null;
  tags: Tag[];
  templates: PlanetTemplate[];
}

interface GameContextType {
  user: UserState | null;
  selectedPlanet: Planet | null;
  isLoading: boolean;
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

  const fetchUser = async () => {
    try {
      const { data } = await api.get<UserState>("/users/state");
      setUser(data);
      setIsCoreOffline(false);

      // Keep this tab's selection during polling. Only restore planets we still own.
      const savedId = savedPlanet(data.id);
      setSelectedPlanet((prev) =>
        data.planets.find((p) => p.id === (prev?.id ?? savedId)) ?? data.planets[0] ?? null,
      );
    } catch (error: any) {
      console.error("Failed to fetch user state:", error);
      // Check if it's a network error or gateway status
      if (!error.response || [502, 503, 504].includes(error.response.status)) {
        setIsCoreOffline(true);
      }
    } finally {
      setIsLoading(false);
    }
  };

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
    const interval = setInterval(() => {
      fetchUser();
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const selectPlanet = (planetId: string) => {
    if (!user) return;
    const planet = user.planets.find((p) => p.id === planetId);
    if (planet) {
      setSelectedPlanet(planet);
    }
  };

  return (
    <GameContext.Provider
      value={{
        user,
        selectedPlanet,
        isLoading,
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
