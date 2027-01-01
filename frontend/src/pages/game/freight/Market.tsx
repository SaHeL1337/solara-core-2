import { CargoSummary, SelectedCargo } from "./CargoSummary";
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
type Quote = { receive: number; pay: number; remaining: number };
type Offer = {
  quotes: Quote[];
  roomAtArrival?: number;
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
  desired,
  payment,
  need,
  submit,
  busy,
  close,
}: {
  data: Board;
  desired?: Good;
  payment?: Good;
  need: number;
  submit: Submit;
  busy: boolean;
  close: () => void;
}) {
  const stock = goods.filter((k) => k !== "flux").sort((a, b) => d.stock[b] - d.stock[a]);
  const [give, setGive] = useState<Good>(() =>
    payment && payment !== desired ? payment : stock.find((k) => k !== desired)!,
  );
  const [want, setWant] = useState<Good>(
    () => desired ?? stock.filter((k) => k !== give).sort((a, b) => d.stock[a] - d.stock[b])[0],
  );
  const available = (key: Good) =>
    Math.min(d.maxAmount, d.stock[key], key === "flux" ? Infinity : d.free);
  const suggested = (from: Good, to: Good, n: number) =>
    n ? String(Math.max(1, Math.round((n * d.weights[from]) / d.weights[to]))) : "";
  const [amount, setAmount] = useState(() =>
    String(
      Math.min(
        available(give),
        need > 0
          ? Math.ceil((need * d.weights[want]) / d.weights[give])
          : give === "flux"
            ? 1
            : 1000,
      ) || "",
    ),
  );
  const [customPrice, setCustomPrice] = useState<string | null>(null);
  const price = customPrice ?? suggested(give, want, Number(amount));
  function updateAmount(value: string) {
    setAmount(value);
    setCustomPrice(null);
  }
  function changePair(from: Good, to: Good) {
    setGive(from);
    setWant(to);
    if (from === "flux" || give === "flux" || to === "flux")
      updateAmount(from === "flux" ? "1" : to === "flux" ? suggested(to, from, 1) : "1000");
    else setCustomPrice(null);
  }
  const [limit, setLimit] = useState(60);
  const request = useRef({ terms: "", id: "" });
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
        : n > d.maxAmount || q > d.maxAmount
          ? "Amounts cannot exceed " + fmt(d.maxAmount)
          : n > d.stock[give]
            ? "Not enough " + label(give)
            : give !== "flux" && n > d.free
              ? "Not enough free cargo"
              : low > high
                ? "Increase the lot size"
                : q < low || q > high
                  ? "Outside the allowed price range"
                  : null;
  return (
    <form
      className="fr-manifest mk-form"

      onSubmit={async (e) => {
        e.preventDefault();
        if (issue || busy) return;
        const terms = [give, n, want, q, limit].join("/");
        if (request.current.terms !== terms) request.current = { terms, id: crypto.randomUUID() };
        if (
          await submit(
            "post",
            {
              planetId: d.planetId,
              requestId: request.current.id,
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
      <div>
        <div className="fr-line">
          <strong>I give</strong>
          <button
            type="button"
            className="mk-link"
            disabled={!available(give)}
            onClick={() => updateAmount(String(available(give)))}
          >
            Max · {fmt(available(give))}
          </button>
        </div>
        <div className="mk-pair">
          <select
            aria-label="I give"
            value={give}
            onChange={(e) => {
              const k = e.target.value as Good;
              changePair(k, k === want ? give : want);
            }}
          >
            {choices()}
          </select>
          <input
            aria-label="Amount to give"
            inputMode="numeric"
            value={amount}
            onChange={(e) => updateAmount(e.target.value.replace(/\D/g, "").slice(0, 9))}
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
            onChange={(e) => changePair(give, e.target.value as Good)}
          >
            {choices(give)}
          </select>
          <input
            aria-label="Amount to receive"
            inputMode="numeric"
            value={price}
            onChange={(e) => setCustomPrice(e.target.value.replace(/\D/g, "").slice(0, 9))}
          />
        </div>
        <div className="mk-prices">
          <button
            type="button"
            className="mk-link"
            disabled={!n}
            onClick={() => setCustomPrice(null)}
          >
            Standard price
          </button>
          <button
            type="button"
            className="mk-link"
            disabled={!n || Math.round(ratio * 0.9) >= Math.round(ratio)}
            onClick={() => setCustomPrice(String(Math.max(1, Math.round(ratio * 0.9))))}
          >
            10% cheaper
          </button>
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
      <div className="mk-hint" aria-live="polite">
        {issue ? (
          <small className="fr-warn">{issue}</small>
        ) : (
          <>
            <strong>
              {Math.min(n, q) > 1
                ? "Buyers can split the offer in whole units. The rest stays listed."
                : "Sold as a single trade."}
            </strong>
            <small>
              Reserves {fmt(n)} {label(give)}
              {give !== "flux" ? " and " + fmt(n) + " cargo" : ""}.{" "}
              {give !== "flux" && "Listed goods can be raided. "}
              {want !== "flux" && "Excess cargo is lost if storage fills before delivery."}
            </small>
            {want !== "flux" && q > d.space[want] && (
              <small className="fr-warn">
                {fmt(q - d.space[want])} {label(want)} over current capacity if sold in full.
              </small>
            )}
          </>
        )}
      </div>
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
    return (
      <>
        <SelectedCargo now={now} />
        {failed ? (
          <button className="control" onClick={load}>
            Retry loading market
          </button>
        ) : (
          <p>Loading market…</p>
        )}
      </>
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
              desired={goods.find((k) => k === receive)}
              payment={goods.find((k) => k === pay)}
              need={receive === initial ? need : 0}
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
          {offers.slice(0, count).map((o) => (
            <OfferRow
              key={o.id}
              offer={o}
              planetId={id}
              busy={busy || failed}
              submit={submit}
              need={o.give === initial ? need : 0}
            />
          ))}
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
                  <span>
                    {r.lostAmount
                      ? fmt(r.lostAmount) + " " + label(r.receive) + " lost to overflow"
                      : (r.reason ?? "Delivered")}
                  </span>
                </div>
                <div className="mk-trade">
                  <Lot type={r.send} amount={r.sendAmount} />
                  <ArrowRight />
                  <Lot type={r.receive} amount={r.receiveAmount - (r.lostAmount ?? 0)} />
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

function OfferRow({
  offer: o,
  planetId,
  busy,
  submit,
  need,
}: {
  offer: Offer;
  planetId: string;
  busy: boolean;
  submit: Submit;
  need: number;
}) {
  const [editing, setEditing] = useState(false);
  const [selected, select] = useState<Quote>();
  const quotes = o.quotes;
  const max = quotes.at(-1);
  const defaultQuote = (need > 0 ? quotes.find((q) => q.receive >= need) : undefined) ?? max;
  const fresh = quotes.find(
    (q) =>
      q.receive === selected?.receive &&
      q.pay === selected.pay &&
      q.remaining === selected.remaining,
  );
  const changed = !!selected && !fresh;
  const q = fresh ?? defaultQuote;
  const partial = q && q.receive < o.giveAmount;
  const index = q ? quotes.indexOf(q) : 0;
  const choose = (fraction: number) => {
    if (!max) return;
    const target = max.receive * fraction;
    select(
      quotes.reduce(
        (best, row) =>
          Math.abs(row.receive - target) < Math.abs(best.receive - target) ? row : best,
        max,
      ),
    );
  };
  const value =
    o.give === "flux"
      ? o.wantAmount / o.giveAmount
      : o.want === "flux"
        ? o.giveAmount / o.wantAmount
        : (1000 * o.wantAmount) / o.giveAmount;
  const rate =
    value.toLocaleString("de-DE", { maximumFractionDigits: 2 }) +
    (o.give === "flux" || o.want === "flux" ? " per Flux" : " per 1.000");
  return (
    <article className={"mk-row" + (editing ? " mk-editing" : "")}>
      <div className="mk-quote">
        <div>
          <small>Receive · {o.makerName}</small>
          <Lot type={o.give} amount={q?.receive ?? o.giveAmount} />
          {partial && <small>of {fmt(o.giveAmount)} listed</small>}
          {q && o.roomAtArrival !== undefined && q.receive > o.roomAtArrival && (
            <small className="fr-warn">
              {fmt(q.receive - o.roomAtArrival)} {label(o.give)} may be lost on arrival
            </small>
          )}
        </div>
        <ArrowRightLeft aria-hidden />
        <div>
          <small>You give{o.want !== "flux" && " · " + rate}</small>
          <Lot type={o.want} amount={q?.pay ?? o.wantAmount} />
          {o.want === "flux" && <small>{rate}</small>}
        </div>
      </div>
      <div className="mk-action">
        <div>
          <strong>
            <Clock3 aria-hidden />
            In {duration(o.seconds)}
          </strong>
          <small>
            {o.returnSeconds ? (
              <>
                <Truck aria-hidden />
                Cargo free in {duration(o.returnSeconds)}
              </>
            ) : (
              "Flux held"
            )}
          </small>
        </div>
        {quotes.length > 1 && (
          <button
            className="control mk-adjust"
            aria-expanded={editing}
            onClick={() => {
              select(q);
              setEditing(!editing);
            }}
          >
            {editing ? "Hide slider" : "Change amount"}
          </button>
        )}
        {changed ? (
          <button
            className="control mk-buy"
            onClick={() => {
              select(defaultQuote);
              setEditing(quotes.length > 1);
            }}
          >
            Review change
          </button>
        ) : (
          <button
            className="control mk-buy"
            disabled={busy || !q || !!o.blocked}
            onClick={async () => {
              if (!q) return;
              if (
                await submit(
                  "accept",
                  { planetId, id: o.id, seconds: o.seconds, purchase: q },
                  "Trade accepted · delivery in " + duration(o.seconds),
                )
              ) {
                select(undefined);
                setEditing(false);
              }
            }}
          >
            {o.blocked ?? "Give " + fmt(q?.pay ?? 0) + " " + label(o.want)}
          </button>
        )}
      </div>
      {changed ? (
        <small role="status" className="mk-changed">
          The available amount changed. Review the new price before buying.
        </small>
      ) : (
        editing &&
        q &&
        max &&
        quotes.length > 1 && (
          <div className="mk-size">
            <div className="fr-line">
              <strong aria-live="polite">
                {fmt(q.receive)} {label(o.give)} for {fmt(q.pay)} {label(o.want)}
              </strong>
              <small>
                {max.receive < o.giveAmount
                  ? "Your maximum · " + fmt(max.receive)
                  : fmt(o.giveAmount) + " available"}
              </small>
            </div>
            <input
              type="range"
              min={0}
              max={quotes.length - 1}
              step={1}
              value={index}
              aria-label={"Amount of " + label(o.give) + " to receive"}
              aria-valuetext={
                fmt(q.receive) + " " + label(o.give) + " for " + fmt(q.pay) + " " + label(o.want)
              }
              onChange={(e) => select(quotes[Number(e.target.value)])}
            />
            <div className="mk-presets" role="group" aria-label="Share of your maximum">
              {[0.25, 0.5, 0.75, 1].map((f) => (
                <button type="button" key={f} className="control" onClick={() => choose(f)}>
                  {f === 1 ? "Max" : f * 100 + "%"}
                </button>
              ))}
            </div>
          </div>
        )
      )}
    </article>
  );
}
