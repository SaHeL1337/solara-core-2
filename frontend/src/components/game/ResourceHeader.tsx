import { ModelImage } from "@/components/game/ModelImage";
import { DefenseBadge } from "./DefenseAlerts";
import WikiLink from "@/wiki/WikiLink";
import { PlanetSelector } from "./PlanetSelector";
import { useState, useEffect, useRef } from "react";
import { buildingArt } from "@/lib/buildingArt";
import { useGame } from "@/context/GameContext";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import { formatNumber, formatTime } from "@/lib/utils";

import { ChevronDown, Mail, User, X } from "lucide-react";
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

  const materials = [
    { key: "titanium", name: "Titanium", color: "text-chart-2" },
    { key: "silicate", name: "Silicate", color: "text-chart-3" },
    { key: "isotope", name: "Isotope", color: "text-chart-4" },
  ] as const;
  const planetResources = materials.map(({ key, name, color }) => {
    const raw = visualResources[key];
    const held = selectedPlanet?.marketRoom?.[key] ?? 0;
    const rate = selectedPlanet?.production?.[key] ?? 0;
    const room = capacity - held - raw;
    return {
      key,
      name,
      color,
      raw,
      held,
      rate,
      detail: selectedPlanet?.productionBreakdown?.[key],
      value: formatNumber(Math.floor(raw)),
      percentage: Math.min(100, ((raw + held) / Math.max(1, capacity)) * 100),
      status:
        room <= 0 ? "Storage full" : rate > 0 ? "Full in " + formatTime((room * 3600) / rate) : "",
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
  const [expanded, setExpanded] = useState<string | null>(null);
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
  const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
  return (
    <header className="ledger">
      <PlanetSelector />
      <div className="balances" role="group" aria-label="Resources and production">
        {[...planetResources, ...userResources].map((r) => {
          const flux = r.name === "Flux" && analysis;
          const summary =
            "rate" in r
              ? signedRate(r.rate) + " per hour"
              : flux
                ? "Ore analysis " + progress + "% toward 1 Flux"
                : "";
          return (
            <button
              type="button"
              key={r.name}
              aria-label={[r.name, r.value, summary].filter(Boolean).join(", ")}
              aria-haspopup="dialog"
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") setPreview(r.name);
              }}
              onPointerLeave={() => setPreview(null)}
              onClick={() => {
                setPreview(null);
                setExpanded("rate" in r ? r.key : null);
                const panel = dialog.current;
                if (!panel) return;
                panel.showModal();
                panel.scrollTop = 0;
                // Focus the requested section even when the dialog scrolls on a short screen.
                const item = panel.querySelector<HTMLElement>(`[data-resource="${r.name}"]`);
                (item?.querySelector<HTMLElement>("button:enabled, a") ?? item)?.focus();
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
                  <b>
                    {r.name} · {r.value}
                    {"held" in r && " / " + formatNumber(capacity - r.held)}
                  </b>
                  {summary && <span className="text-chart-4">{summary}</span>}
                  {"status" in r && r.status && <span>{r.status}</span>}
                  {"detail" in r && r.detail && (
                    <>
                      <span>
                        {r.detail.name} · Level {r.detail.level} · {signedRate(r.detail.base)}
                      </span>
                      {r.detail.sources.map((source) => (
                        <span key={source.label}>
                          {source.label} {signedRate(source.percent)}% · {signedRate(source.amount)}
                        </span>
                      ))}
                    </>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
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
          {planetResources.map(
            ({ key, name, color, detail, value, held, rate, percentage, status }) => {
              const open = expanded === key && !!detail;
              return (
                <div key={key} className="stock-item" data-resource={name} tabIndex={-1}>
                  <button
                    type="button"
                    disabled={!detail}
                    aria-expanded={open}
                    aria-controls={open ? "output-" + key : undefined}
                    onClick={() => setExpanded(open ? null : key)}
                  >
                    <span className="flex justify-between flex-wrap gap-1">
                      <strong className="flex gap-2 items-center">
                        {getIconForResource(name, "size-4 " + color)}
                        {name}
                        {detail && <ChevronDown size={16} aria-hidden />}
                      </strong>
                      <span>
                        {value} / {formatNumber(capacity - held)}
                      </span>
                    </span>
                    <span className="block bg-secondary h-1 my-2">
                      <span
                        className={
                          percentage >= 98 ? "block bg-red-400 h-full" : "block bg-primary h-full"
                        }
                        style={{ width: percentage + "%" }}
                      />
                    </span>
                    <span className="flex justify-between flex-wrap text-sm text-muted-foreground">
                      <span className="text-chart-4">{signedRate(rate)} per hour</span>
                      <span>{status}</span>
                    </span>
                  </button>
                  {held > 0 && (
                    <Link
                      className="text-primary text-sm"
                      to="/trading?tab=market"
                      onClick={() => dialog.current?.close()}
                    >
                      {formatNumber(held)} reserved for market trades →
                    </Link>
                  )}
                  {open && detail && (
                    <div id={"output-" + key} className="production-detail">
                      <Link
                        to={"/buildings#" + detail.type}
                        onClick={() => dialog.current?.close()}
                        className="flex items-center gap-3 hover:text-primary"
                      >
                        <ModelImage
                          src={buildingArt(detail.type, detail.level)}
                          width="52"
                          height="46"
                          alt=""
                        />
                        <div className="grow">
                          {detail.name}
                          <div className="text-muted-foreground">
                            {detail.level ? "Level " + detail.level : "Build to start production"}
                          </div>
                        </div>
                        {detail.level > 0 ? (
                          <span className="text-chart-4">{signedRate(detail.base)}</span>
                        ) : null}
                      </Link>
                      {detail.sources.length > 0 && (
                        <dl>
                          {detail.sources.map(({ label, percent, amount }) => (
                            <div key={label}>
                              <dt>
                                {label}{" "}
                                <span className="text-muted-foreground">
                                  {signedRate(percent)}%
                                </span>
                              </dt>
                              <dd className={amount < 0 ? "text-red-400" : "text-chart-4"}>
                                {signedRate(amount)}
                              </dd>
                            </div>
                          ))}
                          <div className="border-t pt-2 font-semibold">
                            <dt>Total per hour</dt>
                            <dd>{signedRate(rate)}</dd>
                          </div>
                        </dl>
                      )}
                      {rate > 0 && percentage >= 100 && (
                        <p className="text-primary">
                          Storage full · Spend {key} or upgrade Storage to collect more.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            },
          )}
          {userResources.map((r) => (
            <div key={r.name} className="stock-item" data-resource={r.name} tabIndex={-1}>
              <div className="flex justify-between flex-wrap">
                <strong className="flex items-center gap-2">
                  {getIconForResource(r.name, "size-4 " + r.color)}
                  {r.name}
                </strong>
                {r.value}
              </div>
              {r.name === "Flux" && analysis && (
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
            </div>
          ))}
        </div>
      </dialog>
    </header>
  );
}

function signedRate(value: number) {
  return (value > 0 ? "+" : "") + formatNumber(value);
}
