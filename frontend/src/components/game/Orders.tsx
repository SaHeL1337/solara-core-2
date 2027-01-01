import { ModelViewer } from "@/components/game/ModelViewer";
import { ModelImage } from "@/components/game/ModelImage";
import { Link, useLocation } from "react-router-dom";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, ChevronDown, Clock3, User, ZoomIn } from "lucide-react";
import { formatNumber, formatTime } from "@/lib/utils";
import { TitaniumIcon, SilicateIcon, IsotopeIcon, FluxIcon } from "@/components/ui/icons";
import type { Planet } from "@/context/GameContext";
import "./orders.css";

export const materials = [
  ["titanium", TitaniumIcon, "text-chart-2"],
  ["silicate", SilicateIcon, "text-chart-3"],
  ["isotope", IsotopeIcon, "text-chart-4"],
  ["flux", FluxIcon, "text-chart-5"],
  ["population", User, "text-muted-foreground"],
] as const;

export function stock(planet: Planet, flux: number, elapsed = 0) {
  const values = { titanium: 0, silicate: 0, isotope: 0, population: planet.population, flux };
  for (const key of ["titanium", "silicate", "isotope"] as const) {
    const estimate = planet[key] + (planet.production[key] * elapsed) / 3600;
    values[key] = Math.max(
      planet[key],
      Math.min(planet.storageCapacity - (planet.marketRoom?.[key] ?? 0), estimate),
    );
  }
  return values;
}

const marketPath = (key: string, need: number) =>
  "/trading?tab=market&receive=" + key + "&need=" + need;

type RowProps = {
  anchor?: string;
  suggested?: boolean;
  name: string;
  image: string;
  wikiPath?: string;
  subtitle: ReactNode;
  cost: Record<string, number>;
  quantity?: number;
  balance: ReturnType<typeof stock>;
  duration: number;
  baseDuration?: number;
  controls: ReactNode;
  details?: ReactNode;
};

export function OrderRow({
  anchor,
  suggested,
  name,
  image,
  wikiPath,
  subtitle,
  cost,
  quantity = 1,
  balance,
  duration,
  baseDuration,
  controls,
  details,
}: RowProps) {
  const { hash } = useLocation();
  const selected = !!anchor && hash === "#" + anchor;
  const [open, setOpen] = useState(selected && !wikiPath);
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected) row.current?.scrollIntoView({ block: "center" });
  }, [selected]);
  const heading = (
    <>
      <ModelImage src={image} alt="" />
      <span>
        {suggested && <b className="plan-marker">Next in plan</b>}
        <strong>{name}</strong>
        <span>{subtitle}</span>
      </span>
    </>
  );
  return (
    <article
      className={suggested ? "order suggested" : "order"}
      ref={row}
      id={anchor}
      tabIndex={suggested ? -1 : undefined}
      aria-label={suggested ? "Next in plan · " + name : undefined}
    >
      {wikiPath ? (
        <Link className="order-name" to={wikiPath} title={"Open " + name + " in the wiki"}>
          {heading}
          <BookOpen size={16} aria-hidden />
        </Link>
      ) : (
        <button className="order-name" onClick={() => setOpen(!open)} aria-expanded={open}>
          {heading}
          <ChevronDown size={16} className={open ? "rotate-180" : ""} />
        </button>
      )}
      <div className="costs">
        {materials.map(([key, Icon, color]) => {
          if (!(cost[key] > 0)) return null;
          const amount = cost[key] * quantity;
          const need = Math.ceil(amount - balance[key]);
          const market = wikiPath && need > 0 && key !== "population" && key !== "flux";
          const hint = need > 0 ? "Short " + formatNumber(need) + " " + key : key;
          return (
            <span key={key} title={hint} className={need > 0 ? "text-red-400" : ""}>
              <Icon className={"size-4 " + color} />
              <span className={open ? "capitalize" : "sr-only"}>{key} </span>
              {market ? (
                <Link
                  className="underline underline-offset-4 decoration-dotted"
                  title={hint + " · Find on the market"}
                  aria-label={
                    formatNumber(amount) + " " + key + " required. " + hint + ". Find on the market"
                  }
                  to={marketPath(key, need)}
                >
                  {formatNumber(amount)}
                </Link>
              ) : (
                formatNumber(amount)
              )}
            </span>
          );
        })}
      </div>
      <span
        className="order-time"
        title={
          baseDuration && baseDuration > duration
            ? "Base " +
              formatTime(baseDuration) +
              " · Government saves " +
              formatTime(baseDuration - duration)
            : undefined
        }
      >
        <Clock3 size={15} />
        {formatTime(duration * quantity).replace(/^00:/, "")}
      </span>
      <div className="order-actions">{controls}</div>
      {open && (
        <div className="order-detail">
          <ModelViewer models={[{ name, src: image }]}>
            {(inspect) => (
              <button
                type="button"
                className="ship-inspect"
                onClick={() => inspect(0)}
                aria-label={"Inspect " + name}
                aria-haspopup="dialog"
              >
                <ModelImage src={image} alt="" />
                <ZoomIn size={16} />
              </button>
            )}
          </ModelViewer>
          <div>
            {details}
            {(["titanium", "silicate", "isotope"] as const).map((key) => {
              const need = Math.ceil(cost[key] * quantity - balance[key]);
              return need > 0 ? (
                <Link key={key} className="text-primary" to={marketPath(key, need)}>
                  Find {formatNumber(need)} {key} on the market →
                </Link>
              ) : null;
            })}
          </div>
        </div>
      )}
    </article>
  );
}
