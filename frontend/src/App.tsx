import { hasPlanning, useGame } from "@/context/GameContext";
import MiningOverview from "@/pages/game/MiningOverview";
import { lazy, Suspense, useEffect, useRef } from "react";
import { BrowserRouter, Routes, Route, Navigate, useMatch, Outlet, Link } from "react-router-dom";
import { useAuth, SignedOut, RedirectToSignIn } from "@clerk/clerk-react";
import { Toaster } from "sonner";

// Layouts
import PublicLayout from "@/layouts/PublicLayout";
import GameLayout from "@/layouts/GameLayout";

// Pages
import LandingPage from "@/pages/LandingPage";
import Highscores from "@/pages/game/Highscores";
import Dashboard from "@/pages/game/Dashboard";
import Buildings from "@/pages/game/Buildings";
import Shipyard from "@/pages/game/Shipyard";
import Fleet from "@/pages/game/Fleet";
import Map from "@/pages/game/Map";
import Messages from "@/pages/game/Messages";
import Deployments from "@/pages/game/Deployments";
import AdminPanel from "@/pages/game/AdminPanel";
import Planets from "@/pages/game/Planets";
import Templates from "@/pages/game/Templates";
import Tags from "@/pages/game/Tags";
import Techtree from "@/pages/game/Techtree";
import Trading from "@/pages/game/Trading";
import ConquestOverview from "@/pages/game/ConquestOverview";
import WormholeInvasions from "@/pages/game/WormholeInvasions";

const Chronicle = lazy(() => import("./pages/game/Chronicle"));
const Profile = lazy(() => import("./pages/game/Profile"));
const BotConsole=lazy(()=>import("./pages/game/bots/BotConsole"));
const BalanceLab = lazy(() => import("./pages/game/balance/BalanceLab"));
const Wiki = lazy(() => import("./wiki/Wiki"));
function PlanningRoutes() {
  const { user } = useGame();
  if (!user) return null;
  if (hasPlanning(user)) return <Outlet />;
  return (
    <section className="space-y-3">
      <h1>Empire management</h1>
      <p>Research Construction Planning to manage colonies, create tags and follow build templates.</p>
      <Link to="/techtree" state={{ reviewNodeId: "PLANNING" }} className="text-primary">
        View Construction Planning →
      </Link>
    </section>
  );
}

function PrivateGame() {
  const wiki = useMatch("/wiki/*");
  const profile = useMatch("/profile/*");
  const chronicle = useMatch("/chronicle/*");
  const { isLoaded, isSignedIn } = useAuth();
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (isSignedIn) wasSignedIn.current = true;
  }, [isSignedIn]);

  if (!isLoaded) return null;
  if (isSignedIn) return <GameLayout />;
  // A shared wiki link should still prompt for login on a fresh visit.
  if ((wiki || profile || chronicle) && !wasSignedIn.current) return <RedirectToSignIn />;
  return <Navigate to="/" replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* --- PUBLIC SECTION --- */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<LandingPage />} />
          {/* Add more public pages like /about or /features here */}
        </Route>

        {/* Keep the same active colony while browsing the wiki. */}
        <Route element={<PrivateGame />}>
          <Route
            path="/wiki/:slug?"
            element={
              <Suspense fallback={<p>Loading wiki…</p>}>
                <Wiki />
              </Suspense>
            }
          />
          <Route path="/profile/:key?" element={<Suspense fallback={<p>Loading profile…</p>}><Profile /></Suspense>} />
          <Route path="/chronicle/:id?" element={<Suspense fallback={<p>Loading Chronicle…</p>}><Chronicle /></Suspense>} />
          <Route path="/highscores" element={<Highscores />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/buildings" element={<Buildings />} />
          <Route path="/shipyard" element={<Shipyard />} />
          <Route path="/fleet" element={<Fleet />} />
          <Route path="/map" element={<Map />} />
          <Route path="/trading" element={<Trading />} />
          <Route path="/wormholes" element={<WormholeInvasions />} />
          <Route path="/messages" element={<Messages />} />
          <Route element={<PlanningRoutes />}>
            <Route path="/planets" element={<Planets />} />
            <Route path="/templates" element={<Templates />} />
            <Route path="/templates/new" element={<Templates />} />
            <Route path="/templates/edit/:id" element={<Templates />} />
            <Route path="/tags" element={<Tags />} />
          </Route>
          <Route path="/techtree" element={<Techtree />} />
          <Route path="/admin/bots" element={<Suspense fallback={<p>Loading commanders…</p>}><BotConsole /></Suspense>} />
          <Route path="/admin/deployments" element={<Deployments />} />
          <Route path="/admin" element={<AdminPanel />} />
          <Route path="/admin/balance" element={<Suspense fallback={<p>Loading Balance Lab…</p>}><BalanceLab /></Suspense>} />
          <Route path="/mining/:fieldId" element={<MiningOverview />} />
          <Route path="/conquest/:spaceObjectId" element={<ConquestOverview />} />
          {/* If they try to go to /game, redirect to /dashboard */}
          <Route path="/game" element={<Navigate to="/dashboard" replace />} />
        </Route>

        {/* Redirect logged-out users trying to access game paths */}
        <Route
          path="/dashboard/*"
          element={
            <SignedOut>
              <RedirectToSignIn />
            </SignedOut>
          }
        />
      </Routes>
      <Toaster
        className="game-notices"
        theme="dark"
        position="top-center"
        offset={12}
        mobileOffset={10}
        visibleToasts={1}
        duration={2400}
        toastOptions={{ unstyled: true, className: "game-notice" }}
      />
    </BrowserRouter>
  );
}
