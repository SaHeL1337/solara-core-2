import {NewsProvider} from "@/pages/game/ChronicleBrief";
import { DefenseProvider } from "@/components/game/DefenseAlerts";
import "./game.css";
import "./command.css";
import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { Sidebar } from "@/components/ui/sidebar";
import ResourceHeader from "@/components/game/ResourceHeader";
import { setupInterceptors } from "@/lib/api";
import { GameProvider, useGame } from "@/context/GameContext";
import PlayerSetup from "@/pages/game/PlayerSetup";
import CoreOffline from "@/pages/game/CoreOffline";

function GameContent() {
  const location = useLocation();
  const { user, selectedPlanet, switchingPlanet, isLoading, isCoreOffline } = useGame();

  if (isCoreOffline) {
    return <CoreOffline />;
  }

  if (isLoading) {
    return (
      <div className="h-screen bg-background flex items-center justify-center text-foreground">
        Loading...
      </div>
    );
  }

  // Gate: Show setup screen if player hasn't completed setup
  if (user && !user.isSetupComplete) {
    return <PlayerSetup />;
  }

  // Clear local orders when changing their origin, but preserve drafts in account-wide views.
  const planetView = ["/dashboard", "/buildings", "/shipyard", "/fleet", "/map", "/trading"].includes(
    location.pathname,
  );
  return (
    <DefenseProvider key={user?.id}>
      <NewsProvider>
      <div className="game-shell">
        <Sidebar />
        <ResourceHeader />
        <main
          className={location.pathname === "/map" ? "map-space" : "game-space"}
          key={location.pathname}
        >
          {planetView && switchingPlanet ? (
            <p role="status">Loading planet…</p>
          ) : (
            <Outlet key={planetView ? selectedPlanet?.id : undefined} />
          )}
        </main>
      </div>
      </NewsProvider>
    </DefenseProvider>
  );
}

export default function GameLayout() {
  const { getToken } = useAuth();
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const cleanup = setupInterceptors(getToken);
    setIsReady(true);
    return cleanup;
  }, [getToken]);

  if (!isReady)
    return (
      <div className="h-screen bg-background flex items-center justify-center text-foreground">
        Loading...
      </div>
    );

  return (
    <GameProvider>
      <GameContent />
    </GameProvider>
  );
}
