import { CargoSummary } from "./freight/CargoSummary";
import { useCargoRefresh } from "./freight/Activity";
import { Market } from "./freight/Market";
import { Transport } from "./freight/Transport";
import WikiLink from "@/wiki/WikiLink";
import { useState, useEffect, useRef, useCallback } from "react";
import { Link, useLocation } from "react-router-dom";
import { Minus, Plus, ChevronRight, Truck, ArrowRightLeft } from "lucide-react";
import { toast } from "sonner";
import { useGame } from "@/context/GameContext";
import { formatNumber, formatTime } from "@/lib/utils";
import api from "@/lib/api";
import { TitaniumIcon, SilicateIcon, IsotopeIcon, FluxIcon } from "@/components/ui/icons";

type Resources = { titanium: number; silicate: number; isotope: number };
type Hub = { planetId: string; name: string; maxFlux: number };
type Order = { planetId: string; fluxAmount: number };
interface Exchange extends Hub {
  tradingHubLevel: number;
  totalCapacity: number;
  availableCapacity: number;
  costPerFlux: Resources;
  planetResources: Resources;
  tradeDurationSeconds: number;
  serverTime: string;
  recoveries: { completesAt: string; fluxGained: number }[];
  recentTrades: {
    id: string;
    createdAt: string;
    fluxGained: number;
    titaniumSpent: number;
    silicateSpent: number;
    isotopeSpent: number;
  }[];
  hubs: Hub[];
}
const materials = [
  ["titanium", TitaniumIcon],
  ["silicate", SilicateIcon],
  ["isotope", IsotopeIcon],
] as const;

export default function Trading() {
  const tab = new URLSearchParams(useLocation().search).get("tab");
  const transport = tab === "transport",
    market = tab === "market";
  const { user, selectedPlanet } = useGame();
  const goal = useLocation().state?.research;
  return (
    <div className={transport || market ? "command freight" : "command freight exchange"}>
      <header className="page-title">
        <h1 className="flex items-center gap-2">
          Trading{" "}
          <WikiLink
            topic="trading"
            section={transport ? "transport" : market ? "market" : undefined}
          />
        </h1>
        <Link to="/techtree" state={{ reviewNodeId: goal?.id }}>
          <FluxIcon /> {formatNumber(user?.flux ?? 0)} Flux · Research <ChevronRight />
        </Link>
      </header>
      <nav className="fr-nav" aria-label="Trading">
        <Link to="/trading" aria-current={!market && !transport ? "page" : undefined}>
          <FluxIcon /> Flux exchange
        </Link>
        <Link to="/trading?tab=market" aria-current={market ? "page" : undefined}>
          <ArrowRightLeft /> Market
        </Link>
        <Link to="/trading?tab=transport" aria-current={transport ? "page" : undefined}>
          <Truck /> Transport
        </Link>
      </nav>
      {transport ? <Transport /> : market ? <Market /> : <ExchangePanel key={selectedPlanet?.id} />}
    </div>
  );
}

function ExchangePanel() {
  const { selectedPlanet, user, refreshUser } = useGame();
  const goal: { id: string; name: string; cost: number } | undefined =
    useLocation().state?.research;
  const planetId = selectedPlanet?.id;
  useCargoRefresh(selectedPlanet?.trading);
  const [state, setState] = useState<Exchange>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now);
  const offset = useRef(0);
  const request = useRef<AbortController>();
  const load = useCallback(async () => {
    if (!planetId) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const { data } = await api.get<Exchange>(
        "/trading?planetId=" + encodeURIComponent(planetId),
        {
          signal: controller.signal,
        },
      );
      if (controller.signal.aborted) return;
      offset.current = Date.parse(data.serverTime) - Date.now();
      setNow(Date.parse(data.serverTime));
      setState(data);
      setFailed(false);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    }
  }, [planetId]);
  useEffect(() => {
    void load();
    const clock = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => {
      clearInterval(clock);
      request.current?.abort();
    };
  }, [load]);
  useEffect(() => {
    if (!state || busy) return;
    const next = state.recoveries[0];
    const delay = next ? Date.parse(next.completesAt) - Date.parse(state.serverTime) + 200 : 15000;
    const timer = setTimeout(load, failed ? 15000 : Math.max(500, Math.min(15000, delay)));
    return () => clearTimeout(timer);
  }, [state, busy, failed, load]);

  async function submit(orders: Order[]) {
    if (busy) return false;
    setBusy(true);
    try {
      const { data } = await api.post("/trading/flux", { orders });
      toast.success("+" + formatNumber(data.data.totalFluxGained) + " Flux added to your empire");
      setChoice(null);
      await Promise.all([load(), refreshUser()]);
      return true;
    } catch {
      await load();
      return false;
    } finally {
      setBusy(false);
    }
  }
  if (!selectedPlanet || !user) return <p>Select a planet first.</p>;
  if (!state)
    return failed ? (
      <button className="control" onClick={load}>
        Retry loading exchange
      </button>
    ) : (
      <p>Loading exchange…</p>
    );
  const { costPerFlux: rate, planetResources: stock, maxFlux: max } = state;
  const shortfall = goal ? Math.max(0, goal.cost - user.flux) : undefined;
  const amount = choice ?? Math.min(max, shortfall ?? 1);
  const missing = materials.filter(([key]) => stock[key] < rate[key]);
  const limiting = materials
    .filter(([key]) => Math.floor(stock[key] / rate[key]) === max)
    .map(([key]) => key);
  const next = state.recoveries[0];
  const seconds = next ? Math.ceil((Date.parse(next.completesAt) - now) / 1000) : 0;
  const setAmount = (n: number) => setChoice(Math.max(0, Math.min(max, Math.floor(n))));
  return (
    <>
      {selectedPlanet.trading && (
        <CargoSummary
          hub={{
            ...selectedPlanet.trading,
            fastFreight: user.researchedNodes.some((t) => t.nodeId === "FAST_FREIGHT"),
            siege: selectedPlanet.conquest?.isActive,
          }}
          name={selectedPlanet.name}
          now={now}
        />
      )}
      {goal && (
        <div className="well exchange-goal">
          <div>
            <strong>{goal.name}</strong>
            <small>
              {shortfall
                ? formatNumber(shortfall) + " more Flux needed"
                : "You have enough Flux to research this."}
            </small>
          </div>
          <Link
            to="/techtree"
            state={{ reviewNodeId: goal.id }}
            className={shortfall ? "control" : "control primary"}
          >
            Back to research
          </Link>
        </div>
      )}
      {failed && (
        <button className="control" onClick={load}>
          Exchange unavailable · Retry
        </button>
      )}
      <section className="well deal">
        {!state.tradingHubLevel ? (
          <p>Build a Trading Hub here to exchange resources for Flux.</p>
        ) : (
          <>
            <div className="exchange-controls">
              <div className="hub-limit">
                <div>
                  <h2>Flux exchange</h2>
                  <strong>
                    {state.availableCapacity} / {state.totalCapacity} Flux slots free
                  </strong>
                </div>
                <progress
                  aria-label="Available Flux slots"
                  max={state.totalCapacity}
                  value={state.availableCapacity}
                />
                <small>
                  {next
                    ? seconds > 0
                      ? next.fluxGained + " Flux slots return in " + formatTime(seconds).slice(3)
                      : "Updating capacity…"
                    : "Exchange instantly. Slots refill after " +
                      state.tradeDurationSeconds / 60 +
                      " minutes."}
                </small>
              </div>
              <div className="quote">
                <label htmlFor="flux">Receive Flux</label>
                <small>{max ? "Up to " + formatNumber(max) + " now" : "None available"}</small>
                <div>
                  <button
                    className="control"
                    aria-label="Decrease Flux"
                    disabled={!amount}
                    onClick={() => setAmount(amount - 1)}
                  >
                    <Minus />
                  </button>
                  <input
                    id="flux"
                    type="number"
                    inputMode="numeric"
                    min="0"
                    max={max}
                    disabled={!max}
                    value={amount || ""}
                    placeholder="0"
                    onChange={(e) => setAmount(+e.target.value)}
                  />
                  <button
                    className="control"
                    aria-label="Increase Flux"
                    disabled={amount >= max}
                    onClick={() => setAmount(amount + 1)}
                  >
                    <Plus />
                  </button>
                  <input
                    type="range"
                    min="0"
                    max={max}
                    value={Math.min(max, amount)}
                    disabled={!max}
                    aria-label="Flux slider"
                    onChange={(e) => setAmount(+e.target.value)}
                  />
                  <button className="control" disabled={!max} onClick={() => setAmount(max)}>
                    Max
                  </button>
                </div>
              </div>
              {max >= 10 && (
                <div className="flux-presets" aria-label="Quick amounts">
                  {[1, 5, 10, 25]
                    .filter((value) => value < max)
                    .map((value) => (
                      <button
                        key={value}
                        className="control"
                        aria-pressed={amount === value}
                        onClick={() => setAmount(value)}
                      >
                        {value}
                      </button>
                    ))}
                </div>
              )}
            </div>
            <div className="exchange-cost">
              <table>
                <thead>
                  <tr>
                    <th>Resource</th>
                    <th>Per Flux</th>
                    <th>Spend</th>
                    <th>Left</th>
                  </tr>
                </thead>
                <tbody>
                  {materials.map(([key, Icon]) => {
                    const spent = rate[key] * amount;
                    return (
                      <tr key={key} className={key}>
                        <td>
                          <span>
                            <Icon />
                            {key}
                          </span>
                        </td>
                        <td>{formatNumber(rate[key])}</td>
                        <td>{formatNumber(spent)}</td>
                        <td className={stock[key] < spent ? "warn" : ""}>
                          {formatNumber(stock[key] - spent)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {max > 0 && max < state.availableCapacity && (
                <small>
                  Limited by {limiting.join(", ")} on {state.name}.
                </small>
              )}
              {!max && missing.length > 0 && (
                <small className="warn">
                  For 1 Flux you still need{" "}
                  {missing
                    .map(([key]) => formatNumber(rate[key] - stock[key]) + " " + key)
                    .join(", ")}
                  .
                </small>
              )}
              {amount > max && (
                <small className="warn">
                  The available amount changed. Choose up to {max} Flux.
                </small>
              )}
              <button
                className="control primary"
                disabled={!amount || amount > max || busy || failed}
                onClick={() => submit([{ planetId: state.planetId, fluxAmount: amount }])}
              >
                <FluxIcon />
                {amount
                  ? "Exchange for " + formatNumber(amount) + " Flux"
                  : !state.availableCapacity
                    ? "Capacity recovering"
                    : "Exchange for Flux"}
              </button>
            </div>
          </>
        )}
      </section>
      {state.hubs.some((h) => h.planetId !== state.planetId) && (
        <OtherHubs
          shortfall={shortfall}
          hubs={[...state.hubs].sort(
            (a, b) =>
              Number(b.planetId === state.planetId) - Number(a.planetId === state.planetId) ||
              a.name.localeCompare(b.name),
          )}
          rate={rate}
          disabled={busy || failed}
          submit={submit}
        />
      )}
      {state.recentTrades.length > 0 && (
        <details className="well trades">
          <summary>Recent exchanges · {state.name}</summary>
          {state.recentTrades.map((t) => (
            <div key={t.id}>
              <time>
                {new Date(t.createdAt).toLocaleString(undefined, {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
              <strong>
                <FluxIcon />+{formatNumber(t.fluxGained)} Flux
              </strong>
              <small>
                {formatNumber(t.titaniumSpent)} titanium · {formatNumber(t.silicateSpent)} silicate
                · {formatNumber(t.isotopeSpent)} isotope
              </small>
            </div>
          ))}
        </details>
      )}
    </>
  );
}

function OtherHubs({
  shortfall,
  hubs,
  rate,
  disabled,
  submit,
}: {
  shortfall?: number;
  hubs: Hub[];
  rate: Resources;
  disabled: boolean;
  submit: (orders: Order[]) => Promise<boolean>;
}) {
  const [page, go] = useState(0);
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const orders = hubs
    .map(({ planetId }) => ({ planetId, fluxAmount: amounts[planetId] ?? 0 }))
    .filter((o) => o.fluxAmount > 0);
  const total = orders.reduce((sum, o) => sum + o.fluxAmount, 0);
  function fill(limit: number) {
    const proposal: Record<string, number> = {};
    for (const hub of hubs) {
      const amount = Math.min(hub.maxFlux, limit);
      proposal[hub.planetId] = amount;
      limit -= amount;
    }
    setAmounts(proposal);
  }
  const changed = hubs.some((h) => amounts[h.planetId] > h.maxFlux);
  return (
    <details className="well trades">
      <summary>Exchange across planets</summary>
      <div>
        <small>Choose how much Flux each colony provides.</small>
        <button className="control" disabled={disabled} onClick={() => fill(shortfall || Infinity)}>
          {shortfall ? "Fill up to " + formatNumber(shortfall) + " Flux" : "Fill maximums"}
        </button>
      </div>
      {hubs.length > 30 && (
        <div>
          <button className="control" disabled={!page} onClick={() => go(page - 1)}>
            Previous
          </button>
          <small>
            Page {page + 1} of {Math.ceil(hubs.length / 30)}
          </small>
          <button
            className="control"
            disabled={(page + 1) * 30 >= hubs.length}
            onClick={() => go(page + 1)}
          >
            Next
          </button>
        </div>
      )}
      {hubs.slice(page * 30, page * 30 + 30).map((h) => {
        const qty = amounts[h.planetId] ?? 0;
        return (
          <div key={h.planetId}>
            <label htmlFor={"hub-" + h.planetId}>
              {h.name} · Up to {h.maxFlux} Flux
            </label>
            <input
              id={"hub-" + h.planetId}
              type="number"
              inputMode="numeric"
              min="0"
              max={h.maxFlux}
              value={qty || ""}
              placeholder="0"
              disabled={disabled}
              onChange={(e) =>
                setAmounts({
                  ...amounts,
                  [h.planetId]: Math.max(0, Math.min(h.maxFlux, Math.floor(+e.target.value))),
                })
              }
            />
            {qty > 0 && (
              <small>
                Spend{" "}
                {materials.map(([key]) => formatNumber(rate[key] * qty) + " " + key).join(" · ")}
              </small>
            )}
          </div>
        );
      })}
      {changed && <p role="alert">Available amounts changed. Review your selection.</p>}
      <button
        className="control primary"
        disabled={disabled || !total || changed}
        onClick={async () => {
          if (await submit(orders)) setAmounts({});
        }}
      >
        {total
          ? "Exchange for " +
            formatNumber(total) +
            " Flux from " +
            orders.length +
            (orders.length === 1 ? " planet" : " planets")
          : "Choose amounts above"}
      </button>
    </details>
  );
}
