import { useLocation } from "react-router-dom";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Clock3, User } from "lucide-react";
import { formatNumber, formatTime } from "@/lib/utils";
import { TitaniumIcon, SilicateIcon, IsotopeIcon, FluxIcon } from "@/components/ui/icons";
import type { Planet } from "@/context/GameContext";
import "./orders.css";

const materials = [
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
    values[key] = Math.max(planet[key], Math.min(planet.storageCapacity, estimate));
  }
  return values;
}

type RowProps = {
  anchor?: string;
  name: string;
  image: string;
  detailArt?: ReactNode;
  subtitle: ReactNode;
  cost: Record<string, number>;
  quantity?: number;
  balance: ReturnType<typeof stock>;
  duration: number;
  controls: ReactNode;
  details: ReactNode;
};

export function OrderRow({
  anchor,
  name,
  image,
  detailArt,
  subtitle,
  cost,
  quantity = 1,
  balance,
  duration,
  controls,
  details,
}: RowProps) {
  const { hash } = useLocation();
  const selected = !!anchor && hash === "#" + anchor;
  const [open, setOpen] = useState(selected);
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected) row.current?.scrollIntoView({ block: "center" });
  }, [selected]);
  return (
    <article className="order" ref={row} id={anchor}>
      <button className="order-name" onClick={() => setOpen(!open)} aria-expanded={open}>
        <img loading="lazy" src={image} alt="" />
        <span>
          <strong>{name}</strong>
          <span>{subtitle}</span>
        </span>
        <ChevronDown size={16} className={open ? "rotate-180" : ""} />
      </button>
      <div className="costs">
        {materials.map(
          ([key, Icon, color]) =>
            cost[key] > 0 && (
              <span
                key={key}
                title={key}
                className={balance[key] < cost[key] * quantity ? "text-red-400" : ""}
              >
                <Icon className={"size-4 " + color} />
                <span className={open ? "capitalize" : "sr-only"}>{key} </span>
                {formatNumber(cost[key] * quantity)}
              </span>
            ),
        )}
      </div>
      <span className="order-time">
        <Clock3 size={15} />
        {formatTime(duration * quantity).replace(/^00:/, "")}
      </span>
      <div className="order-actions">{controls}</div>
      {open && (
        <div className="order-detail">
          {detailArt ?? <img src={image} alt={name} />}
          <div>{details}</div>
        </div>
      )}
    </article>
  );
}
