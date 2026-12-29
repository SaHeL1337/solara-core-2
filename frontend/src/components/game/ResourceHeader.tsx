import { DefenseBadge } from "./DefenseAlerts";
import WikiLink from "@/wiki/WikiLink";
import { PlanetSelector } from "./PlanetSelector";
import { useState, useEffect, useRef } from "react";
import { useGame } from "@/context/GameContext";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import { formatNumber, formatTime } from "@/lib/utils";

import { Mail, User, X } from "lucide-react";
import { TitaniumIcon, SilicateIcon, IsotopeIcon, FluxIcon } from "@/components/ui/icons";

const getIconForResource = (name: string, className?: string) => {
  switch (name.toLowerCase()) {
    case "titanium":
      return <TitaniumIcon className={className} />;
    case "silicate":
      return <SilicateIcon className={className} />;
    case "isotope":
      return <IsotopeIcon className={className} />;
    case "flux":
      return <FluxIcon className={className} />;
    case "population":
      return <User className={className} />;
    default:
      return null;
  }
};

export default function ResourceHeader() {
  const { user, selectedPlanet } = useGame();
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    let active = true;
    let version = 0;
    let latest: string | null | undefined;
    const fetchUnread = async () => {
      const request = ++version;
      try {
        const { data } = await api.get("/messages/summary");
        if (!active || request !== version) return;
        setUnreadCount(data.unread);
        if (latest !== undefined && data.latest && latest !== data.latest)
          window.dispatchEvent(new CustomEvent("inbox-latest", { detail: data.latest }));
        latest = data.latest;
      } catch (err) {
        console.error("Failed to fetch unread count", err);
      }
    };
    fetchUnread();
    const interval = setInterval(fetchUnread, 15000);
    window.addEventListener("inbox-changed", fetchUnread);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener("inbox-changed", fetchUnread);
    };
  }, []);

  const [visualResources, setVisualResources] = useState({
    titanium: 0,
    silicate: 0,
    isotope: 0,
  });

  useEffect(() => {
    if (selectedPlanet) {
      setVisualResources({
        titanium: selectedPlanet.titanium,
        silicate: selectedPlanet.silicate,
        isotope: selectedPlanet.isotope,
      });
    }
  }, [selectedPlanet]);

  useEffect(() => {
    if (!selectedPlanet || !selectedPlanet.production) return;

    let lastTick = performance.now();

    const interval = setInterval(() => {
      const now = performance.now();
      const deltaSeconds = (now - lastTick) / 1000;
      lastTick = now;

      setVisualResources((prev) => {
        const capacity = selectedPlanet.storageCapacity;
        return {
          titanium: Math.min(
            Math.max(prev.titanium, capacity - (selectedPlanet.marketRoom?.["titanium"] ?? 0)),
            prev.titanium + (selectedPlanet.production.titanium / 3600) * deltaSeconds,
          ),
          silicate: Math.min(
            Math.max(prev.silicate, capacity - (selectedPlanet.marketRoom?.["silicate"] ?? 0)),
            prev.silicate + (selectedPlanet.production.silicate / 3600) * deltaSeconds,
          ),
          isotope: Math.min(
            Math.max(prev.isotope, capacity - (selectedPlanet.marketRoom?.["isotope"] ?? 0)),
            prev.isotope + (selectedPlanet.production.isotope / 3600) * deltaSeconds,
          ),
        };
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [selectedPlanet]);

  const capacity = selectedPlanet?.storageCapacity ?? 0;

  const planetResources = [
    {
      name: "Titanium",
      color: "text-chart-2",
      value: formatNumber(Math.floor(visualResources.titanium)),
      raw: visualResources.titanium,
      held: selectedPlanet?.marketRoom?.titanium ?? 0,
      percentage: Math.min(
        100,
        ((visualResources.titanium + (selectedPlanet?.marketRoom?.titanium ?? 0)) /
          Math.max(1, capacity)) *
          100,
      ),
      productionPerHour: selectedPlanet?.production?.titanium || 0,
    },
    {
      name: "Silicate",
      color: "text-chart-3",
      value: formatNumber(Math.floor(visualResources.silicate)),
      raw: visualResources.silicate,
      held: selectedPlanet?.marketRoom?.silicate ?? 0,
      percentage: Math.min(
        100,
        ((visualResources.silicate + (selectedPlanet?.marketRoom?.silicate ?? 0)) /
          Math.max(1, capacity)) *
          100,
      ),
      productionPerHour: selectedPlanet?.production?.silicate || 0,
    },
    {
      name: "Isotope",
      color: "text-chart-4",
      value: formatNumber(Math.floor(visualResources.isotope)),
      raw: visualResources.isotope,
      held: selectedPlanet?.marketRoom?.isotope ?? 0,
      percentage: Math.min(
        100,
        ((visualResources.isotope + (selectedPlanet?.marketRoom?.isotope ?? 0)) /
          Math.max(1, capacity)) *
          100,
      ),
      productionPerHour: selectedPlanet?.production?.isotope || 0,
    },
  ];

  const userResources = [
    {
      name: "Flux",
      raw: user?.flux || 0,
      percentage: 0,
      value: user?.flux != null ? formatNumber(user.flux) : "0",
      color: "text-chart-5",
    },
    {
      name: "Population",
      raw: selectedPlanet?.population || 0,
      percentage: 0,
      value: selectedPlanet
        ? `${formatNumber(selectedPlanet.population)} / ${formatNumber(selectedPlanet.populationCapacity)}`
        : "0 / 0",
      color: "text-muted-foreground",
    },
  ];

  const dialog = useRef<HTMLDialogElement>(null);
  const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
  return (
    <header className="ledger">
      <PlanetSelector />
      <button
        className="balances"
        onClick={() => dialog.current?.showModal()}
        aria-label="View resources and production"
      >
        {[...planetResources, ...userResources].map((r) => (
          <span key={r.name} title={r.name}>
            <span className="resource-label">
              {getIconForResource(r.name, "size-4 " + r.color)}
              <span>{r.name}</span>
            </span>
            <strong className={r.percentage >= 98 ? "text-red-400" : ""}>
              <span className="exact">{r.value}</span>
              <span className="short">{compact.format(Math.floor(r.raw))}</span>
            </strong>
          </span>
        ))}
      </button>
      <div className="ledger-actions">
        <DefenseBadge />
        <Link aria-label={`Messages (${unreadCount} unread)`} className="inbox" to="/messages">
          <Mail size={21} />
          {unreadCount > 0 && <span>{unreadCount > 99 ? "99+" : unreadCount}</span>}
        </Link>
      </div>
      <dialog
        ref={dialog}
        className="stock"
        aria-label="Resource details"
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className="p-5">
          <div className="flex justify-between items-center">
            <h2 className="text-xl font-bold">
              Resources
              <WikiLink topic="resources" />
            </h2>
            <button
              aria-label="Close resources"
              className="p-2"
              onClick={() => dialog.current?.close()}
            >
              <X size={20} />
            </button>
          </div>
          {planetResources.map((r) => (
            <div key={r.name} className="mt-5">
              <div className="flex justify-between flex-wrap gap-1">
                <strong className="flex gap-2 items-center">
                  {getIconForResource(r.name, "size-4 " + r.color)}
                  {r.name}
                </strong>
                <span>
                  {r.value} / {formatNumber(capacity - r.held)}
                </span>
              </div>
              {r.held > 0 && (
                <Link
                  className="text-primary text-sm"
                  to="/trading?tab=market"
                  onClick={() => dialog.current?.close()}
                >
                  {formatNumber(r.held)} reserved for market trades →
                </Link>
              )}
              <div className="bg-secondary h-1 my-2">
                <div
                  className={r.percentage >= 98 ? "bg-red-400 h-full" : "bg-primary h-full"}
                  style={{ width: r.percentage + "%" }}
                />
              </div>
              <div className="flex justify-between flex-wrap text-sm text-muted-foreground">
                <span>+{formatNumber(r.productionPerHour)}/h</span>
                {r.raw + r.held >= capacity
                  ? "Storage full"
                  : r.productionPerHour > 0 &&
                    "Full in " +
                      formatTime(((capacity - r.held - r.raw) * 3600) / r.productionPerHour)}
              </div>
            </div>
          ))}
          {userResources.map((r) => (
            <div key={r.name} className="mt-5 flex justify-between flex-wrap">
              <strong>{r.name}</strong>
              {r.value}
            </div>
          ))}
        </div>
      </dialog>
    </header>
  );
}
