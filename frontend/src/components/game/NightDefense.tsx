import WikiLink from "@/wiki/WikiLink";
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

export function NightClock() {
  const now = useUniverseTime();
  const active = isNight(now);
  const Icon = active ? Moon : Sun;
  const left = remaining(now);
  const label = active ? "Night defense +100%" : "Daytime";
  const detail = active ? "Ends at 08:00 UTC" : "Night defense starts at 22:00 UTC";
  return (
    <Link
      className="night-clock"
      data-active={active}
      to="/wiki/combat#night-defense"
      aria-label={label + ". " + detail + " in " + left}
      title={label + " · " + detail}
    >
      <Icon aria-hidden size={16} />
      <span>
        <b>{active ? "Night +100%" : "Day"}</b> {left}
      </span>
    </Link>
  );
}

// Scheduled arrivals stay fixed. A plan moves with the universe clock until launch.
export function PlanetNightDefense({
  scheduled = [],
  seconds = [],
}: {
  scheduled?: number[];
  seconds?: number[];
}) {
  const now = useUniverseTime();
  const active = isNight(now);
  const arrivals = scheduled.filter(at => at >= now).sort((a, b) => a - b);
  const times = [
    ...arrivals.map((at, i) => ({ at, label: arrivals.length > 1 ? "Arrival " + (i + 1) : "" })),
    ...seconds.map((s, i) => ({
      at: now + s * 1000,
      label: seconds.length > 1 ? "Wave " + (i + 1) : arrivals.length ? "Plan" : "",
    })),
  ];
  const affected = times.filter(({ at }) => isNight(at));
  if (!active && !affected.length) return null;
  const list = times.filter(({ at }) => active || isNight(at)).map(({ at, label }) => {
    const clock = new Date(at).toISOString().slice(11, 16) + " UTC";
    return (label ? label + " · " : "") + clock + (active
      ? isNight(at) ? " · Bonus at arrival" : " · Ends before arrival"
      : "");
  });
  return (
    <div className="planet-clock" data-active="true">
      <Moon size={16} aria-hidden />
      <div>
        <strong>{active ? "Night defense +100% · Ends 08:00 UTC" : "Night defense +100% at arrival"}</strong>
        {list.map((line, i) => <div key={i}>{line}</div>)}
      </div>
      <WikiLink topic="combat" section="night-defense" />
    </div>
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
