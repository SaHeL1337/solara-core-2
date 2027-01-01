import { NightClock } from "./NightDefense";
import { DefenseBadge } from "./DefenseAlerts";
import WikiLink from "@/wiki/WikiLink";
import { PlanetSelector } from "./PlanetSelector";
import { useState, useEffect, useRef } from "react";
import { type Planet, useGame } from "@/context/GameContext";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import { duration, formatNumber } from "@/lib/utils";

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

const materials = [
  { key: "titanium", name: "Titanium", color: "text-chart-2" },
  { key: "silicate", name: "Silicate", color: "text-chart-3" },
  { key: "isotope", name: "Isotope", color: "text-chart-4" },
] as const;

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

  const planetResources = materials.map(({ key, name, color }) => {
    const raw = visualResources[key];
    const held = selectedPlanet?.marketRoom?.[key] ?? 0;
    const rate = selectedPlanet?.production?.[key] ?? 0;
    const limit = Math.max(0, capacity - held);
    const room = limit - raw;
    const fullIn = room > 0 && rate > 0 ? duration((room * 3600) / rate) : null;
    return {
      key,
      name,
      color,
      raw,
      held,
      detail: selectedPlanet?.productionBreakdown?.[key],
      value: formatNumber(Math.floor(raw)),
      maximum: formatNumber(limit),
      fullIn,
      percentage: room <= 0 ? 100 : (raw / limit) * 100,
      hourly: signedRate(rate),
      daily: signedRate(rate * 24),
      status: room <= 0 ? "Storage full" : fullIn ? "Full in " + fullIn : "No production",
    };
  });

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
  ] as const;

  const { analysis } = user ?? {};
  const progress = analysis
    ? Math.floor((100 * analysis.points) / Math.max(1, analysis.target))
    : 0;
  const resources = [...planetResources, ...userResources];
  const [selected, setSelected] = useState<(typeof resources)[number]["name"] | null>(null);
  const current = resources.find((r) => r.name === selected);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!preview) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreview(null);
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [preview]);

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const panel = dialog.current;
    if (!selected || !panel) return;
    if (!panel.open) {
      panel.showModal();
      panel.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    }
    panel.scrollTop = 0;
  }, [selected]);

  const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
  return (
    <header className="ledger">
      <PlanetSelector />
      <div className="balances" role="group" aria-label="Resources and production">
        {resources.map((r) => {
          const flux = r.name === "Flux" && analysis;
          const summary =
            "hourly" in r
              ? `of ${r.maximum}, ${r.hourly} per hour, ${r.daily} per day, ${r.status}`
              : flux
                ? "Ore analysis " + progress + "% toward 1 Flux"
                : "";
          return (
            <button
              type="button"
              key={r.name}
              aria-label={`${r.name}, ${r.value} ${summary}`.trim()}
              aria-haspopup="dialog"
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") setPreview(r.name);
              }}
              onPointerLeave={() => setPreview(null)}
              onFocus={(e) => {
                if (!selected && e.currentTarget.matches(":focus-visible")) setPreview(r.name);
              }}
              onBlur={() => setPreview(null)}
              onClick={() => {
                setPreview(null);
                setSelected(r.name);
              }}
            >
              <span className="resource-label">
                {getIconForResource(r.name, "size-4 " + r.color)}
                <span>{r.name}</span>
              </span>
              <strong className={r.percentage >= 98 ? "text-red-400" : ""}>
                <span className="exact">{r.value}</span>
                <span className="short">{compact.format(Math.floor(r.raw))}</span>
              </strong>
              {flux && (
                <span className="analysis-track" aria-hidden>
                  <span style={{ width: progress + "%" }} />
                </span>
              )}
              {preview === r.name && (
                <span className="balance-preview" aria-hidden>
                  <span className="flex flex-wrap justify-between gap-x-3">
                    <b>{r.name}</b>
                    <b>
                      {r.value}
                      {"maximum" in r && (
                        <span className="text-muted-foreground"> / {r.maximum}</span>
                      )}
                    </b>
                  </span>
                  {"hourly" in r ? (
                    <>
                      <span className="flex justify-between">
                        Per hour <b className="text-chart-4">{r.hourly}</b>
                      </span>
                      <span className="flex justify-between">
                        Per day <b className="text-chart-4">{r.daily}</b>
                      </span>
                      {r.fullIn ? (
                        <span className="flex justify-between">
                          Full in <b>{r.fullIn}</b>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">{r.status}</span>
                      )}
                    </>
                  ) : (
                    summary && <span className="text-muted-foreground">{summary}</span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="ledger-actions">
        <NightClock />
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
        onClose={() => setSelected(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        {current && (
          <div className="stock-content">
            <div className="flex items-center justify-between">
              {"hourly" in current ? (
                <div className="stock-switch" role="group" aria-label="Material">
                  {materials.map(({ key, name, color }) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={name === selected}
                      onClick={() => setSelected(name)}
                    >
                      {getIconForResource(name, "size-4 " + color)}
                      {name}
                    </button>
                  ))}
                </div>
              ) : (
                <h2 className="flex gap-2 items-center text-lg font-bold">
                  {getIconForResource(current.name, "size-5 " + current.color)}
                  {current.name}
                  <WikiLink topic="resources" section={current.name.toLowerCase()} />
                </h2>
              )}
              <button
                aria-label="Close resources"
                className="p-2 text-muted-foreground hover:text-foreground"
                onClick={() => dialog.current?.close()}
              >
                <X size={20} />
              </button>
            </div>
            {"hourly" in current ? (
              <>
                <div>
                  <div className="flex items-baseline justify-between gap-x-2 flex-wrap">
                    <strong className="text-xl">
                      {current.value}{" "}
                      <span className="text-base text-muted-foreground font-normal">
                        / {current.maximum}
                      </span>
                    </strong>
                    <span
                      className={
                        current.percentage >= 98 ? "text-red-400" : "text-muted-foreground"
                      }
                    >
                      {current.status}
                    </span>
                  </div>
                  <div className="bg-secondary h-1 my-2 rounded-full overflow-hidden">
                    <div
                      className={
                        current.percentage >= 98 ? "bg-red-400 h-full" : "bg-chart-4 h-full"
                      }
                      style={{ width: current.percentage + "%" }}
                    />
                  </div>
                  <div className="flex justify-between gap-x-2 flex-wrap">
                    <span>
                      <b className="text-chart-4">{current.hourly}</b> per hour
                    </span>
                    <span>
                      <b className="text-chart-4">{current.daily}</b> per day
                    </span>
                  </div>
                </div>
                {current.detail && (
                  <ProductionBreakdown
                    detail={current.detail}
                    close={() => dialog.current?.close()}
                  />
                )}
                {current.held > 0 && (
                  <Link
                    className="text-primary"
                    to="/trading?tab=market"
                    onClick={() => dialog.current?.close()}
                  >
                    {formatNumber(current.held)} reserved for sale →
                  </Link>
                )}
              </>
            ) : (
              <>
                <strong className="text-xl">{current.value}</strong>
                {current.name === "Flux" && analysis && (
                  <Link
                    to="/wiki/mining#discoveries"
                    className="ore-analysis"
                    onClick={() => dialog.current?.close()}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <strong>Ore analysis</strong>
                      <span className="text-chart-5">+1 Flux</span>
                    </span>
                    <progress
                      aria-label="Ore analysis"
                      aria-valuetext={progress + "% analyzed"}
                      value={analysis.points}
                      max={analysis.target}
                    />
                    <span className="text-muted-foreground">
                      {formatNumber(analysis.points / 2)} / {formatNumber(analysis.target / 2)} ore
                      equivalents · All planets
                    </span>
                  </Link>
                )}
                {current.name === "Population" && (
                  <Link
                    className="text-primary"
                    to="/buildings#HOUSING_BLOCK"
                    onClick={() => dialog.current?.close()}
                  >
                    Housing Block →
                  </Link>
                )}
              </>
            )}
          </div>
        )}
      </dialog>
    </header>
  );
}

function ProductionBreakdown({
  detail,
  close,
}: {
  detail: NonNullable<Planet["productionBreakdown"]>[keyof Planet["production"]];
  close: () => void;
}) {
  const producer = (
    <Link to={"/buildings#" + detail.type} onClick={close} className="hover:text-primary">
      {detail.level ? (
        <>
          {detail.name} <span className="text-muted-foreground">Level {detail.level}</span>
        </>
      ) : (
        <span className="text-primary">Build {detail.name} →</span>
      )}
    </Link>
  );
  if (!detail.sources.length) {
    return (
      <div className="flex items-center justify-between">
        {producer}
        <WikiLink topic="resources" section="production-and-storage" />
      </div>
    );
  }
  return (
    <section className="production-detail">
      <h3 className="font-semibold">
        Hourly production <WikiLink topic="resources" section="production-and-storage" />
      </h3>
      <dl>
        <div>
          <dt>{producer}</dt>
          <dd>{signedRate(detail.base)}</dd>
        </div>
        {detail.sources.map(({ label, percent, amount }) => (
          <div key={label}>
            <dt>
              {label} <span className="text-muted-foreground">{signedRate(percent)}%</span>
            </dt>
            <dd className={amount < 0 ? "text-red-400" : ""}>{signedRate(amount)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function signedRate(value: number) {
  return (value > 0 ? "+" : "") + formatNumber(value);
}
