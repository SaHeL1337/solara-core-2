import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { isNight, remaining } from "@/lib/night";
import { useDefense } from "./DefenseAlerts";

export function useUniverseTime() {
  const { offset } = useDefense();
  const [time, setTime] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return time + offset;
}

export function NightClock({ planet = false }: { planet?: boolean }) {
  const now = useUniverseTime();
  const active = isNight(now);
  const Icon = active ? Moon : Sun;
  const left = remaining(now);
  const label = active ? "Night defense +100%" : "Daytime";
  const detail = active ? "Ends at 08:00 UTC" : "Night defense starts at 22:00 UTC";
  return (
    <Link
      className={planet ? "planet-clock" : "night-clock"}
      data-active={active}
      to="/wiki/combat#night-defense"
      aria-label={label + ". " + detail + " in " + left}
      title={label + " · " + detail}
    >
      <Icon aria-hidden size={16} />
      {planet ? (
        <span>{active ? label + " · Ends 08:00 UTC" : "Night defense +100% from 22:00 UTC"}</span>
      ) : (
        <span>
          <b>{active ? "Night +100%" : "Day"}</b> {left}
        </span>
      )}
    </Link>
  );
}

export function ImpactTime({ now, seconds }: { now: number; seconds: number }) {
  const impact = now + seconds * 1000;
  const night = isNight(impact);
  const time = new Date(impact).toISOString().slice(11, 16);
  return (
    <div className="impact-time" data-active={night}>
      {night ? <Moon size={16} aria-hidden /> : <Sun size={16} aria-hidden />}
      <span>
        Arrives {time} UTC ·{" "}
        {night
          ? "Night defense +100%"
          : isNight(now)
            ? "Night defense ends before arrival"
            : "Daytime"}
      </span>
    </div>
  );
}
