import { ImpactTime, useUniverseTime } from "@/components/game/NightDefense";
import { isNight } from "@/lib/night";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { TriangleAlert } from "lucide-react";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { duration, formatNumber as fmt } from "@/lib/utils";
import { confirmHostility } from "./Commander";
import type { Point } from "./messages/Links";

type Plan = {
  nightDefense?: boolean;
  blocked?: string;
  warnings?: string[];
  commander?: string;
  observed?: string;
  seconds?: number;
  count?: number;
  needed?: number;
  available?: number;
  haul?: number;
  loot?: number;
  losses?: number | null;
};

type Props = {
  target: Point;
  messageId?: string;
  observed: string;
  onPlan?: (seconds?: number) => void;
  onSent?: () => void;
};

export function ScanRaid(props: Props) {
  const { selectedPlanet } = useGame();
  if (!selectedPlanet || !props.target.id) return null;
  return (
    <RaidOrder
      key={[selectedPlanet.id, props.target.id, props.messageId, props.observed].join(":")}
      {...props}
      origin={selectedPlanet}
    />
  );
}

function RaidOrder({
  origin,
  target,
  messageId,
  observed,
  onPlan,
  onSent,
}: Props & { origin: { id: string; name: string } }) {
  const { user, refreshUser, switchingPlanet } = useGame();
  const [plan, setPlan] = useState<Plan>();
  const [retry, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const [sent, setSent] = useState("");
  const targetId = target.id;
  const now = useUniverseTime();
  const stale =
    plan?.nightDefense != null &&
    plan.commander !== "SYSTEM" &&
    plan.nightDefense !== isNight(now + (plan.seconds ?? 0) * 1000);
  const seconds = !sent && !failed && plan?.count && !plan.blocked ? plan.seconds : undefined;
  useEffect(() => {
    onPlan?.(seconds);
    return () => onPlan?.(undefined);
  }, [onPlan, seconds]);
  const planner = "/fleet?targetX=" + target.x + "&targetY=" + target.y + "&action=ATTACK";

  useEffect(() => {
    if (sent || busy || failed) return;
    const controller = new AbortController();
    async function load() {
      try {
        const { data } = await api.get<Plan>("/fleet/scan-raid", {
          params: { originId: origin.id, targetId, messageId },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setPlan(
          data.observed && Date.parse(data.observed) !== Date.parse(observed)
            ? { blocked: "Report updated. Reopen this planet to review the new scan." }
            : data,
        );
      } catch {
        if (!controller.signal.aborted) setFailed("Raid estimate unavailable.");
      }
    }
    void load();
    // Return times may cross our arrival time while this report is open.
    const whenVisible = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(whenVisible, 30000);
    document.addEventListener("visibilitychange", whenVisible);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", whenVisible);
    };
  }, [origin.id, targetId, messageId, retry, sent, busy, failed, observed, stale]);

  async function attack() {
    if (busy || sent || switchingPlanet || !plan?.count || plan.blocked || !plan.commander) return;
    if (!confirmHostility(user?.graceUntil, "ATTACK", plan.commander)) return;
    setBusy(true);
    try {
      await api.post("/fleet/dispatch", {
        originId: origin.id,
        targetId,
        missionType: "ATTACK",
        ships: { FIGHTER: plan.count },
        expectedSiege: null,
        expectedCommander: plan.commander,
        expectedNight: plan.nightDefense,
      });
      setSent(
        `Dispatched ${fmt(plan.count)} ${plan.count === 1 ? "Fighter" : "Fighters"} from ${origin.name}.`,
      );
      void refreshUser();
      onSent?.();
    } catch (e: any) {
      setFailed(
        e.response?.data?.error ??
          "Could not confirm dispatch. Check Fleet activity before retrying.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (sent)
    return (
      <strong role="status" className="text-chart-4">
        {sent}
      </strong>
    );
  if (failed)
    return (
      <div className="scan-raid" role="alert">
        {failed}
        <button
          onClick={() => {
            setPlan(undefined);
            setFailed("");
            refresh((n) => n + 1);
          }}
        >
          Refresh estimate
        </button>
      </div>
    );
  if (!plan || stale) return <small role="status">Checking Fighters on {origin.name}…</small>;
  return (
    <section className="scan-raid" aria-label="Raid estimate">
      <div className="scan-raid-line">
        <strong>Raid from {origin.name}</strong>
        {plan.seconds != null && <span>{duration(plan.seconds)} one way</span>}
      </div>
      {!onPlan && plan.seconds != null && plan.commander !== "SYSTEM" && (
        <ImpactTime now={now} seconds={plan.seconds} />
      )}
      {plan.needed != null && (
        <div>
          <strong>
            {fmt(plan.needed)} {plan.needed === 1 ? "Fighter" : "Fighters"}
          </strong>
          {plan.losses === null ? " for cargo only" : " suggested"} · {fmt(plan.available!)} at home
          {!!plan.count && !plan.blocked && (
            <div className="scan-projection">
              {plan.losses === null ? "Up to " : "Est. loot "}
              {fmt(plan.haul!)}
              {plan.haul! < plan.loot! && " of " + fmt(plan.loot!)}
              {plan.losses == null
                ? " loot"
                : " · " +
                  fmt(plan.losses) +
                  (plan.losses === 1 ? " Fighter lost" : " Fighters lost")}
            </div>
          )}
        </div>
      )}
      {!!plan.warnings?.length && (
        <ul aria-label="Raid warnings">
          {plan.warnings.map((text) => (
            <li key={text}>
              <TriangleAlert size={16} aria-hidden />
              {text}
            </li>
          ))}
        </ul>
      )}
      {plan.blocked && <strong>{plan.blocked}</strong>}
      {(plan.needed != null || plan.warnings) && (
        <div className="scan-raid-line">
          {!!plan.count && !plan.blocked && (
            <button disabled={busy || switchingPlanet} onClick={attack}>
              {busy
                ? "Launching…"
                : `Attack · ${fmt(plan.count)} ${plan.count === 1 ? "Fighter" : "Fighters"}`}
            </button>
          )}
          <Link to={planner}>Plan manually →</Link>
        </div>
      )}
    </section>
  );
}
