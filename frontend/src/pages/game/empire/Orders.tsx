import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import { useGame } from "@/context/GameContext";
import { formatNumber as fmt } from "@/lib/utils";
import { message, Modal, ore, type Sheet } from "./shared";

export const actions = {
  next: "Queue next upgrade",
  fill: "Fill construction queues",
  upgrade: "Upgrade building",
  rebuild: "Rebuild losses",
  exchange: "Exchange for Flux",
  assign: "Assign template",
  automation: "Automation",
  tag: "Add tag",
  untag: "Remove tag",
} as const;
export type Command = { kind: keyof typeof actions; ids: string[]; type?: string };
type Result = {
  id: string;
  name: string;
  queued: string[];
  ships: Record<string, number>;
  notes: string[];
  cost: number[];
  crew: number;
};
type Quote = {
  rate: Record<string, number>;
  orders: { planetId: string; fluxAmount: number; name: string }[];
};
export function Orders({
  cmd,
  data,
  close,
  refresh,
}: {
  cmd: Command;
  data: Sheet;
  close: () => void;
  refresh: () => void;
}) {
  const { user } = useGame();
  const { kind, ids } = cmd;
  const single = ids.length === 1 ? data.rows.find((r) => r.id === ids[0]) : null;
  const [plan, setPlan] = useState(single?.assigned || ""),
    [tag, setTag] = useState(""),
    [build, setBuild] = useState(single?.autoBuild || false),
    [ships, setShips] = useState(single?.autoShips || false);
  const [busy, setBusy] = useState(false),
    [failure, setFailure] = useState(""),
    [done, finish] = useState(false);
  const [result, setResult] = useState<Result[]>(),
    [quote, setQuote] = useState<Quote>(),
    [flux, setFlux] = useState(0);
  const ordering = ["next", "fill", "upgrade", "rebuild"].includes(kind),
    trade = kind === "exchange";
  useEffect(() => {
    if (!ordering && !trade) return;
    const abort = new AbortController();
    api
      .post(
        trade ? "/empire/quote" : "/empire/orders",
        { ...cmd, preview: true },
        { signal: abort.signal },
      )
      .then(({ data: d }) => {
        if (trade) setQuote(d);
        else {
          setResult(d.result);
          setFlux(d.flux);
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) setFailure(message(e));
      });
    return () => abort.abort();
  }, [cmd]);
  const ready = result?.filter((r) => r.queued.length) ?? [];
  const total = quote?.orders.reduce((n, r) => n + r.fluxAmount, 0) ?? 0;
  const allowed = data.tech;
  const requires =
    kind === "fill" && !allowed.includes("PLANNING")
      ? "Construction Planning"
      : kind === "automation" && (build || ships) && ids.length > 1 && !allowed.includes("REGIONAL")
        ? "Regional Management"
        : "";
  const disabled =
    busy ||
    !!requires ||
    (ordering && !ready.length) ||
    (trade && !total) ||
    (["tag", "untag"].includes(kind) && !tag);
  async function submit() {
    setBusy(true);
    setFailure("");
    try {
      if (ordering) {
        const response = await api.post("/empire/orders", {
          ...cmd,
          ids: ready.map((r) => r.id),
          expected: Object.fromEntries(ready.map((r) => [r.id, { queued: r.queued, ships: r.ships }])),
        });
        setResult([...response.data.result, ...result!.filter((r) => !r.queued.length)]);
      } else if (trade) await api.post("/empire/exchange", { orders: quote!.orders });
      else await api.post("/empire/manage", { ...cmd, plan: plan || null, tag, build, ships });
      finish(true);
      refresh();
    } catch (e) {
      setFailure(message(e));
    } finally {
      setBusy(false);
    }
  }
  const [limit, more] = useState(30);
  return (
    <Modal title={actions[kind]} close={close} busy={busy}>
      <p>
        {single?.name || fmt(ids.length) + (ids.length === 1 ? " planet" : " planets")}{" "}
        {done ? "· Orders received" : ""}
      </p>
      {ordering && result && (
        <>
          <div className="em-summary">
            <span>
              {done ? "Queued" : "Ready"} <b>{ready.length}</b>
            </span>
            <span>
              Skipped <b>{result.length - ready.length}</b>
            </span>
            {["Titanium", "Silicate", "Isotope", "Housing"].map((k, i) => (
              <span key={k}>
                {k} <b>{fmt(ready.reduce((n, r) => n + (i === 3 ? r.crew : r.cost[i]), 0))}</b>
              </span>
            ))}
            {flux > 0 && (
              <span>
                Flux <b>{fmt(flux)}</b>
              </span>
            )}
          </div>
          <p className="text-muted-foreground text-sm">
            {kind === "rebuild"
              ? "Ships at home, away and in production count toward the target."
              : "Completed and queued levels count toward each target."}{" "}
            Each planet pays locally.
          </p>
          <div className="em-results">
            {result.slice(0, limit).map((r) => (
              <div key={r.id}>
                <strong>{r.name}</strong>
                <span>
                  {r.queued.join(", ")}
                  {r.notes.length > 0 && <small>{r.notes.join(" · ")}</small>}
                </span>
              </div>
            ))}
            {result.length > limit && (
              <button className="control" onClick={() => more(limit + 50)}>
                Show more
              </button>
            )}
          </div>
        </>
      )}
      {trade && quote && (
        <>
          <p>
            {quote.orders.length} hubs · <strong>{fmt(total)} Flux</strong>. Each hub uses local
            materials and its available capacity.
          </p>
          <div className="em-summary">
            {ore.map((k) => (
              <span key={k} className="capitalize">
                {k} <b>{fmt(total * quote.rate[k])}</b>
              </span>
            ))}
          </div>
          <div className="em-results">
            {quote.orders.slice(0, limit).map((r) => (
              <div key={r.planetId}>
                <strong>{r.name}</strong>
                <span>+{fmt(r.fluxAmount)} Flux</span>
              </div>
            ))}
            {quote.orders.length > limit && (
              <button className="control" onClick={() => more(limit + 50)}>
                Show more
              </button>
            )}
          </div>
        </>
      )}
      {!done && kind === "assign" && (
        <>
          <select value={plan} aria-label="Template" onChange={(e) => setPlan(e.target.value)}>
            <option value="">Follow tag assignment</option>
            {data.plans.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <small>
            Direct assignments override tags. If several tags match, choose a template here. Changing
            assignments turns off automation.
          </small>
          <Link className="text-primary" to="/templates">
            Edit templates →
          </Link>
        </>
      )}
      {!done && ["tag", "untag"].includes(kind) && (
        <>
          <select aria-label="Tag" value={tag} onChange={(e) => setTag(e.target.value)}>
            <option value="">Choose tag</option>
            {user?.tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <Link className="text-primary" to="/tags">
            Manage tags →
          </Link>
        </>
      )}
      {!done && kind === "automation" && (
        <>
          <small>
            {single
              ? single.plan || "Assign a template before enabling jobs"
              : "Selected planets keep their own templates."}
          </small>
          <p>
            Apply these settings to every selected planet. Unchecked jobs stop. Orders already queued
            will finish.
          </p>
          <label>
            <input
              type="checkbox"
              checked={build}
              disabled={!allowed.includes("AUTO_BUILD") && !build}
              onChange={(e) => setBuild(e.target.checked)}
            />{" "}
            Automated Construction {!allowed.includes("AUTO_BUILD") && " · Locked"}
          </label>
          <label>
            <input
              type="checkbox"
              checked={ships}
              disabled={!allowed.includes("AUTO_SHIPS") && !ships}
              onChange={(e) => setShips(e.target.checked)}
            />{" "}
            Fleet Replenishment {!allowed.includes("AUTO_SHIPS") && " · Locked"}
          </label>
          <small>
            Uses each planet’s current template and local stock while offline. Construction goes first.
            Later template edits apply automatically. No Flux is spent.
          </small>
          <Link className="text-primary" to="/techtree">
            Administration research →
          </Link>
        </>
      )}
      {requires && (
        <Link className="text-primary" to="/techtree">
          Research {requires} first →
        </Link>
      )}
      {failure && <p role="alert">{failure}</p>}
      {done ? (
        <button className="control primary" onClick={close}>
          Done
        </button>
      ) : (
        <button className="control primary" disabled={disabled} onClick={submit}>
          {busy
            ? "Applying…"
            : ordering
              ? ready.length === 1
                ? "Queue on 1 planet"
                : "Queue on " + ready.length + " planets"
              : trade
                ? "Exchange for " + fmt(total) + " Flux"
                : "Apply settings"}
        </button>
      )}
    </Modal>
  );
}
