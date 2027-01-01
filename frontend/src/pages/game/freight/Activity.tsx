import { StorageWarning } from "@/components/game/StorageWarning";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRight, ArrowRightLeft, ChevronRight, RotateCcw, Truck } from "lucide-react";
import { useGame } from "@/context/GameContext";
import { TitaniumIcon, SilicateIcon, IsotopeIcon, FluxIcon } from "@/components/ui/icons";
import { formatNumber as fmt, formatTime, duration } from "@/lib/utils";
import type { Good, Receipt, Trip, TradingActivity } from "./activityTypes";
import "./activity.css";

const icons = {
  titanium: TitaniumIcon,
  silicate: SilicateIcon,
  isotope: IsotopeIcon,
  flux: FluxIcon,
};
export const label = (k: Good) => k[0].toUpperCase() + k.slice(1);
export function Lot({ type, amount }: { type: Good; amount: number }) {
  const Icon = icons[type];
  return (
    <strong className={"mk-lot mk-" + type}>
      <Icon />
      {fmt(amount)} {label(type)}
    </strong>
  );
}

function clockOffset(activity: TradingActivity) {
  return activity.receivedAt ? Date.parse(activity.now) - activity.receivedAt : 0;
}

// Refresh the selected planet when a leg ends, including on the exchange tab.
// Allow the worker time to settle an overdue delivery before retrying.
export function useCargoRefresh(activity?: TradingActivity) {
  const { refreshUser } = useGame();
  useEffect(() => {
    const next = activity?.entries[0]?.due;
    if (!next) return;
    const delay = Date.parse(next) - (Date.now() + clockOffset(activity));
    const timer = setTimeout(refreshUser, delay <= 0 ? 5000 : delay + 500);
    return () => clearTimeout(timer);
  }, [activity, refreshUser]);
}

type RowOptions = { now: number; action?: ReactNode; overview?: boolean };
function Journey({
  id,
  tab,
  title,
  status,
  offerState,
  returning,
  start,
  end,
  back,
  now,
  action,
  overview,
  children,
}: RowOptions & {
  id: string;
  tab: "market" | "transport";
  title: string;
  status?: string;
  offerState?: string;
  returning: boolean;
  start?: number;
  end?: number;
  back?: string | null;
  children: ReactNode;
}) {
  const anchor = tab + "-" + id;
  const { hash } = useLocation();
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    if (hash === "#" + anchor) row.current?.scrollIntoView({ block: "center" });
  }, [anchor, hash]);
  const Icon = returning ? RotateCcw : tab === "market" ? ArrowRightLeft : Truck;
  const content = (
    <>
      <div className="journey-title">
        <Icon />
        <div>
          <strong>{title}</strong>
          {status && <small>{status}</small>}
        </div>
      </div>
      <div className="journey-load">{children}</div>
      <div className="journey-end">
        {offerState && <span className="offer-state">{offerState}</span>}
        {!!end && (
          <div>
            <span>
              {end <= now
                ? "Updating…"
                : (returning ? "Returns in " : "Arrives in ") +
                  (overview ? duration : formatTime)(Math.ceil((end - now) / 1000))}
            </span>
            {!overview && !returning && back && (
              <small>Cargo free in {formatTime(Math.ceil((Date.parse(back) - now) / 1000))}</small>
            )}
          </div>
        )}
        {action}
        {overview && <ChevronRight aria-hidden />}
      </div>
      {!!end && !!start && end > start && (
        <progress
          aria-label={returning ? "Return progress" : "Delivery progress"}
          aria-valuetext={
            Math.min(100, Math.max(0, Math.floor((100 * (now - start)) / (end - start)))) +
            "% complete"
          }
          max={end - start}
          value={Math.max(0, now - start)}
        />
      )}
    </>
  );
  const className = "journey " + (returning ? "journey-back" : "journey-" + tab);
  return overview ? (
    <Link className={className} to={"/trading?tab=" + tab + "#" + anchor}>
      {content}
    </Link>
  ) : (
    <article
      ref={row}
      id={anchor}
      className={className}
      aria-current={hash === "#" + anchor || undefined}
    >
      {content}
    </article>
  );
}

export function MarketRow({ trade: t, ...props }: RowOptions & { trade: Receipt }) {
  const listed = t.phase === "OPEN",
    returning = t.phase === "DELIVERED";
  const start = returning ? t.arrivesAt : t.acceptedAt;
  const end = returning ? t.back : t.arrivesAt;
  const sold = t.listedAmount ? (100 * (t.listedAmount - t.sendAmount)) / t.listedAmount : 0;
  const loss = t.lostAmount ? fmt(t.lostAmount) + " " + label(t.receive) + " lost" : undefined;
  return (
    <StorageWarning risk={t.overflow && [t.overflow]} mode={listed ? "listing" : "loss"}>
      <Journey
        {...props}
        id={t.id}
        tab="market"
        returning={returning}
        offerState={
          props.overview && listed
            ? sold > 0
              ? (sold < 1 ? "<1" : Math.floor(sold)) + "% sold"
              : "Open"
            : undefined
        }
        title={
          props.overview
            ? listed
              ? "Offer"
              : t.partner || t.other || "Trade"
            : listed
              ? t.listedAmount
                ? fmt(t.listedAmount - t.sendAmount) +
                  " of " +
                  fmt(t.listedAmount) +
                  " " +
                  label(t.send) +
                  " sold"
                : "Open offer"
              : [t.partner, t.other].filter(Boolean).join(" · ") || "Market trade"
        }
        status={
          props.overview
            ? loss
            : listed
              ? (t.listedAmount ? "Remaining · " : "") +
                "Up to " +
                (t.maxSeconds % 3600 === 0 ? t.maxSeconds / 3600 + "h" : duration(t.maxSeconds)) +
                " · No expiry"
              : returning
                ? loss
                  ? loss + " · Returning"
                  : "Trade delivered · Returning"
                : "Market delivery"
        }
        start={start ? Date.parse(start) : undefined}
        end={end ? Date.parse(end) : undefined}
        back={t.back}
      >
        <Lot type={t.send} amount={t.sendAmount} />
        <ArrowRight aria-hidden />
        <span className="sr-only">for</span>
        <Lot type={t.receive} amount={t.receiveAmount - (t.lostAmount ?? 0)} />
      </Journey>
    </StorageWarning>
  );
}
export function ShipmentRow({ trip: t, ...props }: RowOptions & { trip: Trip }) {
  const returning = t.phase === "RETURNING";
  const launch = Date.parse(t.launchedAt);
  // A recall shortens both legs, so the turn is halfway to the actual return.
  const start = returning ? (launch + Date.parse(t.returnsAt)) / 2 : launch;
  const materials = ["titanium", "silicate", "isotope"] as const;
  const delivered = materials.filter((k) => t.delivered?.[k]);
  const load = materials
    .map((type) => ({ type, amount: t.cargo[type] - (returning ? (t.delivered?.[type] ?? 0) : 0) }))
    .filter((item) => item.amount > 0);
  return (
    <StorageWarning risk={t.overflow && [t.overflow]} mode={returning ? "loss" : "return"}>
      <Journey
        {...props}
        id={t.id}
        tab="transport"
        returning={returning}
        title={
          returning
            ? props.overview
              ? t.origin
              : "Returning to " + t.origin
            : t.origin + " → " + t.destination
        }
        status={
          props.overview
            ? (t.reason ?? undefined)
            : (t.automatic ? "Auto · " : "") +
              (returning ? (t.reason || "Delivered") + " · " + t.destination : "Shipment")
        }
        start={start}
        end={Date.parse(t.dueAt)}
        back={t.returnsAt}
      >
        {load.length ? load.map((item) => <Lot key={item.type} {...item} />) : "Empty holds"}
        {!props.overview && returning && delivered.length > 0 && (
          <small className="journey-delivered">
            Delivered · {delivered.map((k) => fmt(t.delivered![k]) + " " + label(k)).join(" · ")}
          </small>
        )}
      </Journey>
    </StorageWarning>
  );
}

export function TradeActivity({ activity, now }: { activity: TradingActivity; now: number }) {
  useCargoRefresh(activity);
  const [expanded, setExpanded] = useState(false);
  const { entries, total } = activity;
  const serverNow = now + clockOffset(activity);
  const shown = expanded ? entries : entries.slice(0, 3);
  return (
    <section className="module trade-activity">
      <h2>
        Trade &amp; transport · {total}
        <span>
          <Link to="/trading?tab=market">Market</Link>
          <Link to="/trading?tab=transport">Transport</Link>
        </span>
      </h2>
      {shown.map((e) =>
        e.kind === "market" ? (
          <MarketRow key={"m" + e.trade.id} overview trade={e.trade} now={serverNow} />
        ) : (
          <ShipmentRow key={"s" + e.trip.id} overview trip={e.trip} now={serverNow} />
        ),
      )}
      {entries.length > 3 && (
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show fewer" : "Show " + (entries.length - shown.length) + " more"}
        </button>
      )}
      {expanded && total > entries.length && (
        <small>Showing the next {entries.length}. See Market and Transport for all activity.</small>
      )}
    </section>
  );
}
