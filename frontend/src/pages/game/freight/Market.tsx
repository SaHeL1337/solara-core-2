import { CargoSummary } from "./CargoSummary";
import { MarketRow, Lot, label } from "./Activity";
import type { Good, HubCapacity, Receipt } from "./activityTypes";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, ArrowRightLeft, Clock3, Plus, Truck, X } from "lucide-react";
import { toast } from "sonner";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { duration, formatNumber as fmt } from "@/lib/utils";
import "./market.css";

const endpoint = "/trading/freight/market";
const goods = ["titanium", "silicate", "isotope", "flux"] as const;
type Offer = {
  id: string;
  give: Good;
  giveAmount: number;
  want: Good;
  wantAmount: number;
  makerName: string;
  seconds: number;
  returnSeconds: number | null;
  blocked: string | null;
};
type Board = HubCapacity & {
  now: string;
  planetId: string;
  fastFreight: boolean;
  siege: boolean;
  stock: Record<Good, number>;
  space: Record<Good, number>;
  weights: Record<Good, number>;
  maxAmount: number;
  offers: Offer[];
  mine: Receipt[];
};
type Submit = (action: string, body: object, notice: string) => Promise<boolean>;
const times = [5, 10, 15, 30, 45, 60, 90, 120, 180, 360, 720, 1440];
function choices(exclude?: string) {
  return goods
    .filter((g) => g !== exclude)
    .map((k) => (
      <option key={k} value={k}>
        {label(k)}
      </option>
    ));
}
function NewOffer({
  data: d,
  submit,
  busy,
  close,
}: {
  data: Board;
  submit: Submit;
  busy: boolean;
  close: () => void;
}) {
  const [give, setGive] = useState<Good>("titanium");
  const [want, setWant] = useState<Good>("silicate");
  const [amount, setAmount] = useState("1000");
  const [price, setPrice] = useState("900");
  const [limit, setLimit] = useState(60);
  const request = useRef(crypto.randomUUID());
  const n = Number(amount),
    q = Number(price);
  const ratio = (d.weights[give] * n) / d.weights[want];
  const low = Math.max(1, Math.ceil(ratio / 2)),
    high = Math.min(d.maxAmount, Math.floor(ratio * 2));
  const issue =
    !n || !q
      ? "Enter both amounts"
      : give === want
        ? "Choose different goods"
        : n > d.stock[give]
          ? "Not enough " + label(give)
          : give !== "flux" && n > d.free
            ? "Not enough free cargo"
            : want !== "flux" && q > d.space[want]
              ? "Not enough room for " + label(want)
              : low > high
                ? "Increase the lot size"
                : q < low || q > high
                  ? "Outside the allowed price range"
                  : null;
  return (
    <form
      className="fr-manifest mk-form"
      onChange={() => {
        request.current = crypto.randomUUID();
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (issue || busy) return;
        if (
          await submit(
            "post",
            {
              planetId: d.planetId,
              requestId: request.current,
              give,
              giveAmount: n,
              want,
              wantAmount: q,
              maxSeconds: limit * 60,
            },
            "Offer posted",
          )
        )
          close();
      }}
    >
      <div className="fr-line">
        <h2>New offer</h2>
        <button type="button" aria-label="Close offer form" onClick={close}>
          <X />
        </button>
      </div>
      <div>
        <div className="fr-line">
          <strong>I give</strong>
          <small>{fmt(d.stock[give])} available</small>
        </div>
        <div className="mk-pair">
          <select
            aria-label="I give"
            value={give}
            onChange={(e) => {
              const k = e.target.value as Good;
              if (k === want) setWant(give);
              setGive(k);
            }}
          >
            {choices()}
          </select>
          <input
            aria-label="Amount to give"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 9))}
          />
        </div>
      </div>
      <div>
        <div className="fr-line">
          <strong>I want</strong>
          {want !== "flux" && <small>Room for {fmt(d.space[want])}</small>}
        </div>
        <div className="mk-pair">
          <select
            aria-label="I want"
            value={want}
            onChange={(e) => setWant(e.target.value as Good)}
          >
            {choices(give)}
          </select>
          <input
            aria-label="Amount to receive"
            inputMode="numeric"
            value={price}
            onChange={(e) => setPrice(e.target.value.replace(/\D/g, "").slice(0, 9))}
          />
        </div>
        {n > 0 && low <= high && (
          <small>
            Allowed · {fmt(low)}–{fmt(high)} {label(want)}
          </small>
        )}
      </div>
      <label className="fr-line">
        Max delivery time
        <select value={limit} onChange={(e) => setLimit(+e.target.value)}>
          {times.map((t) => (
            <option key={t} value={t}>
              {t} min
            </option>
          ))}
        </select>
      </label>
      <small>
        Listing reserves {fmt(n)} {label(give)}
        {give !== "flux" ? " and " + fmt(n) + " cargo space" : ""}
        {want !== "flux" ? " plus room for " + fmt(q) + " " + label(want) : ""}.{" "}
        {give !== "flux" && "Raids can take listed materials."}
      </small>
      {issue && <small className="fr-warn">{issue}</small>}
      <button
        type="submit"
        className="control primary"
        disabled={busy || !!issue || !!d.siege || !d.level}
      >
        Post offer
      </button>
    </form>
  );
}

export function Market() {
  const { selectedPlanet } = useGame();
  const [params] = useSearchParams();
  const initial = goods.find((k) => k === params.get("receive"));
  if (!selectedPlanet) return null;
  return (
    <BoardView
      key={selectedPlanet.id}
      id={selectedPlanet.id}
      name={selectedPlanet.name}
      initial={initial}
      need={Number(params.get("need"))}
      rates={selectedPlanet.production}
    />
  );
}

function BoardView({
  id,
  name,
  initial,
  need,
  rates,
}: {
  id: string;
  name: string;
  initial?: Good;
  need: number;
  rates: Record<Exclude<Good, "flux">, number>;
}) {
  const { refreshUser } = useGame();
  const [d, setData] = useState<Board>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [posting, setPosting] = useState(false);
  const [receive, setReceive] = useState<string>(initial ?? "");
  const [pay, setPay] = useState("");
  const [wait, setWait] = useState(0);
  const [sort, setSort] = useState("time");
  const [count, setCount] = useState(12);
  const [now, setNow] = useState(Date.now);
  const offset = useRef(0);
  const active = useRef<AbortController>();
  const load = useCallback(async () => {
    active.current?.abort();
    const c = new AbortController();
    active.current = c;
    try {
      const { data } = await api.get<Board>(endpoint, {
        params: { planetId: id },
        signal: c.signal,
      });
      if (c.signal.aborted) return;
      offset.current = Date.parse(data.now) - Date.now();
      setNow(Date.parse(data.now));
      setData(data);
      setFailed(false);
    } catch {
      if (!c.signal.aborted) setFailed(true);
    }
  }, [id]);
  useEffect(() => {
    void load();
    const clock = setInterval(() => setNow(Date.now() + offset.current), 1000);
    const poll = setInterval(() => {
      if (!document.hidden) void load();
    }, 10000);
    return () => {
      clearInterval(clock);
      clearInterval(poll);
      active.current?.abort();
    };
  }, [load]);
  const submit: Submit = async (action, body, notice) => {
    if (busy) return false;
    setBusy(true);
    try {
      await api.post(endpoint + "/" + action, body);
      toast.success(notice);
      await Promise.all([load(), refreshUser()]);
      return true;
    } catch {
      await load();
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!d)
    return failed ? (
      <button className="control" onClick={load}>
        Retry loading market
      </button>
    ) : (
      <p>Checking nearby hubs…</p>
    );
  const offers = d.offers.filter(
    (o) =>
      (!receive || o.give === receive) &&
      (!pay || o.want === pay) &&
      (!wait || o.seconds <= wait * 60),
  );
  const price = (o: Offer) =>
    (o.wantAmount * d.weights[o.want]) / (o.giveAmount * d.weights[o.give]);
  offers.sort((a, b) =>
    sort === "price" ? price(a) - price(b) || a.seconds - b.seconds : a.seconds - b.seconds,
  );
  const live = (r: Receipt) =>
    r.phase === "OPEN" || r.phase === "TRANSIT" || !!(r.back && Date.parse(r.back) > now);
  const pending = d.mine.filter(live);
  const history = d.mine.filter((r) => !live(r)).slice(0, 8);
  return (
    <>
      <CargoSummary hub={d} name={name} now={now} />
      {failed && (
        <button className="control" onClick={load}>
          Market unavailable · Retry
        </button>
      )}
      <div className="mk-layout">
        <section className="well fr-active">
          <div className="fr-line">
            <h2>
              <ArrowRightLeft /> Your trades · {pending.length}
            </h2>
            {!!d.level && !d.siege && (
              <button
                className="control primary"
                onClick={() => setPosting(!posting)}
                disabled={busy}
                aria-expanded={posting}
              >
                {posting ? <X /> : <Plus />}
                {posting ? "Close" : "New offer"}
              </button>
            )}
          </div>
          {posting && !!d.level && !d.siege && (
            <NewOffer
              data={d}
              busy={busy || failed}
              submit={submit}
              close={() => setPosting(false)}
            />
          )}
          {pending.length
            ? pending.map((r) => (
                <MarketRow
                  key={r.id}
                  trade={r}
                  now={now}
                  action={
                    r.phase === "OPEN" && (
                      <button
                        className="control"
                        disabled={busy}
                        onClick={() => submit("cancel", { id: r.id }, "Offer withdrawn")}
                      >
                        Withdraw
                      </button>
                    )
                  }
                />
              ))
            : !posting && <small>No open offers or deliveries on this planet.</small>}
        </section>
        {initial && receive === initial && initial !== "flux" && need > 0 && (
          <div className="fr-line">
            <strong>
              Short {fmt(need)} {label(initial)}
            </strong>
            <small>
              {rates[initial] > 0
                ? "Local production · " + duration((need * 3600) / rates[initial])
                : "No local production"}
            </small>
          </div>
        )}
        <section className="well mk-book">
          <div className="fr-line">
            <h2>Market offers · {offers.length}</h2>
            <select aria-label="Order by" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="time">Soonest arrival</option>
              <option value="price">Best value</option>
            </select>
          </div>
          <div className="mk-filters">
            <label>
              Receive
              <select value={receive} onChange={(e) => setReceive(e.target.value)}>
                <option value="">Any</option>
                {choices()}
              </select>
            </label>
            <label>
              Give
              <select value={pay} onChange={(e) => setPay(e.target.value)}>
                <option value="">Any</option>
                {choices()}
              </select>
            </label>
            <label>
              Delivery
              <select value={wait} onChange={(e) => setWait(Number(e.target.value))}>
                <option value={0}>Any time</option>
                {times.map((t) => (
                  <option key={t} value={t}>
                    {t} min
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!offers.length && (
            <p className="fr-receipt">
              {d.offers.length
                ? "No matching offers. Try another material or delivery time."
                : "No offers in range. Post one for nearby commanders."}
            </p>
          )}
          {offers.slice(0, count).map((o) => {
            const unit = ((1000 * o.wantAmount) / o.giveAmount).toLocaleString("de-DE", {
              maximumFractionDigits: 2,
            });
            return (
              <article className="mk-row" key={o.id}>
                <div className="mk-quote">
                  <div>
                    <Lot type={o.give} amount={o.giveAmount} />
                    <small>{o.makerName}</small>
                  </div>
                  <ArrowRightLeft />
                  <div>
                    <Lot type={o.want} amount={o.wantAmount} />
                    <small>
                      {o.give === "flux"
                        ? fmt(o.wantAmount / o.giveAmount) + " per Flux"
                        : unit + " per 1.000"}
                    </small>
                  </div>
                </div>
                <div className="mk-action">
                  <div>
                    <strong title="Delivery time">
                      <Clock3 />
                      {duration(o.seconds)}
                    </strong>
                    <small title="Time until cargo capacity is free">
                      {o.returnSeconds ? (
                        <>
                          <Truck />
                          {duration(o.returnSeconds)}
                        </>
                      ) : (
                        "Flux held"
                      )}
                    </small>
                  </div>
                  <button
                    className="control"
                    disabled={busy || failed || !!o.blocked}
                    onClick={() =>
                      submit(
                        "accept",
                        { planetId: id, id: o.id, seconds: o.seconds },
                        "Trade accepted · delivery in " + duration(o.seconds),
                      )
                    }
                  >
                    {o.blocked ?? "Give " + fmt(o.wantAmount) + " " + label(o.want)}
                  </button>
                </div>
              </article>
            );
          })}
          {offers.length > count && (
            <button className="control" onClick={() => setCount(count + 12)}>
              Show more offers
            </button>
          )}
        </section>
        {!!history.length && (
          <details className="well fr-history">
            <summary>Recent trades</summary>
            {history.map((r) => (
              <article className="fr-receipt" key={r.id}>
                <div className="fr-line">
                  <strong>
                    {[r.partner, r.other].filter(Boolean).join(" · ") || "Your offer"}
                  </strong>
                  <span>{r.reason ?? "Delivered"}</span>
                </div>
                <div className="mk-trade">
                  <Lot type={r.send} amount={r.sendAmount} />
                  <ArrowRight />
                  <Lot type={r.receive} amount={r.receiveAmount} />
                </div>
                {r.phase === "FAILED" && (
                  <Link className="text-primary" to="/trading?tab=transport">
                    Check returning cargo
                  </Link>
                )}
              </article>
            ))}
          </details>
        )}
      </div>
    </>
  );
}
