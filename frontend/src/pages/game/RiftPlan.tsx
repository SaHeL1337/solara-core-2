import { useEffect, useState } from "react";
import api from "@/lib/api";
import { duration, formatNumber as fmt } from "@/lib/utils";
import type { RiftBattle, Squadron } from "./RiftStatus";

type Plan = {
  ships: Squadron;
  cost: number;
  flight: number;
  seconds: number | null;
  destroyed: boolean;
  late: boolean;
  losses: Squadron;
  reward: number;
  pool: number;
  battles: number;
  first: RiftBattle | null;
};
export function roster(fleet: Squadron) {
  return Object.entries(fleet)
    .map(([type, n]) => fmt(n) + " " + type[0] + type.slice(1).toLowerCase() + (n === 1 ? "" : "s"))
    .join(" · ");
}

export function useRiftPlan(
  planetId: string | undefined,
  target: string | undefined,
  automatic: boolean,
  selection: Squadron,
) {
  const request = JSON.stringify({
    planetId,
    ships: automatic
      ? undefined
      : Object.fromEntries(Object.entries(selection).filter(([, n]) => n > 0)),
  });
  const key = target + request;
  const [response, setResponse] = useState<{
    key: string;
    plan: Plan | null;
    reason?: string;
    error?: boolean;
  }>();
  const [refresh, retry] = useState(0);
  useEffect(() => {
    if (!target || !planetId) return;
    const controller = new AbortController();
    const body = JSON.parse(request);
    if (body.ships && !Object.keys(body.ships).length) return;
    const load = async () => {
      try {
        const { data } = await api.post("/map/wormholes/" + target + "/plan", body, {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setResponse({ key, plan: data.plan, reason: data.reason });
      } catch {
        if (!controller.signal.aborted) setResponse({ key, plan: null, error: true });
      }
    };
    const timer = setTimeout(load, body.ships ? 200 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, planetId, request, target, refresh]);
  return {
    plan: response?.key === key ? response.plan : undefined,
    reason: response?.key === key ? response.reason : undefined,
    failed: response?.key === key && response.error,
    recalculate: () => {
      setResponse(undefined);
      retry((n) => n + 1);
    },
  };
}

export function RiftForecast({
  plan,
  automatic,
  failed,
  suggest,
  reason,
}: {
  plan?: Plan | null;
  automatic: boolean;
  failed?: boolean;
  suggest: () => void;
  reason?: string;
}) {
  return (
    <section className="rift-plan" aria-label="Operation forecast">
      <div>
        <b>{automatic ? "Recommended fleet" : "Custom fleet"}</b>
        <button type="button" onClick={suggest}>
          {automatic ? "Recalculate" : "Suggest fleet"}
        </button>
      </div>
      <div role="status">
        {failed ? (
          <span className="warn">Forecast unavailable. Check your fleet and retry.</span>
        ) : plan === undefined ? (
          automatic ? (
            "Checking counterattacks…"
          ) : (
            "Choose warships for a forecast."
          )
        ) : !plan ? (
          <span className="warn">No solo recommendation. {reason}</span>
        ) : plan.late ? (
          <span className="warn">Too late · This rift should close or fade before arrival.</span>
        ) : (
          <>
            {automatic && <strong>{roster(plan.ships)}</strong>}
            {plan.first ? (
              <span>
                {plan.first.assault
                  ? "Clear garrison"
                  : "First engagement at " + Math.round(plan.first.mark * 100) + "%"}{" "}
                · {roster(plan.first.enemy)}
              </span>
            ) : (
              <span>No battles expected after arrival</span>
            )}
            <span className={plan.destroyed || !plan.seconds ? "warn" : ""}>
              {plan.destroyed
                ? "Fleet destroyed"
                : !plan.seconds
                  ? "More support needed to seal"
                  : "Seal in " +
                    duration(plan.seconds) +
                    " · Home in " +
                    duration(plan.seconds + plan.flight)}
            </span>
            <span className={Object.keys(plan.losses).length ? "text-orange-300" : "text-chart-4"}>
              Your losses · {roster(plan.losses) || "None"}
              {plan.battles > 0 &&
                " across " + plan.battles + (plan.battles === 1 ? " fight" : " fights")}
            </span>
            {plan.seconds !== null && (
              <span>
                Est. reward ·{" "}
                <b className="text-chart-5">
                  {fmt(plan.reward)} / {fmt(plan.pool)} Flux
                </b>
              </span>
            )}
            <small>Includes stationed and inbound fleets. Recalls can change the outcome.</small>
          </>
        )}
      </div>
    </section>
  );
}
