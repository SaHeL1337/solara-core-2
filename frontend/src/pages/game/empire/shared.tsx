import { ModelImage } from "@/components/game/ModelImage";
import { shipArt } from "@/lib/shipArt";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { X, ChevronLeft, ChevronRight, Orbit } from "lucide-react";
import { toast } from "sonner";
import { useGame, type UserState } from "@/context/GameContext";
import api from "@/lib/api";
import { formatNumber as fmt } from "@/lib/utils";
import type { PlanetType } from "@/lib/planets";
import "./empire.css";

export type Counts = Record<string, number>;
export type World = {
  id: string;
  name: string;
  x: number;
  y: number;
  planetType: PlanetType;
  tagIds: string[];
  plan?: string;
  assigned?: string;
  planId: string | null;
  autoBuild: boolean;
  autoConstruction?: { done: number; total: number; status?: string; next?: string };
  autoShips: boolean;
  freightRole: string;
  freightGroup: string | null;
  freightStatus: string | null;
  population: number;
  populationCapacity: number;
  storageCapacity: number;
  storage: number;
  housing: number;
  buildings: Counts;
  home: Counts;
  away: Counts;
  pending: Counts;
  combat: Counts;
  travel: number;
  power: number;
  construction: { type: string; level: number; finish: number }[];
  yard: string | null;
  danger: number;
  incoming: number;
  siege: boolean;
  titanium: number;
  silicate: number;
  isotope: number;
  production: Counts;
  fill: number | null;
  flux: number;
  capacity: number;
  stationed: number;
  available: number;
};
export type Sheet = {
  rows: World[];
  plans: { id: string; name: string }[];
  tech: string[];
  total: number;
  page: number;
  size: number;
  totals: Counts;
  licenses: UserState["licenses"];
  buildings: Record<string, string>;
  ships: Record<string, { name: string; offense: number; speed: number }>;
};
export const message = (e: any) =>
  e.response?.data?.error || "Could not finish the request. Please refresh.";
export const ore = ["titanium", "silicate", "isotope"] as const;
export function useSheet(target?: string) {
  const [search, term] = useState(""),
    [query, setQuery] = useState(""),
    [tag, group] = useState(""),
    [filter, narrow] = useState(""),
    [sort, sortBy] = useState(target ? "travel" : "name"),
    [desc, reverse] = useState(false),
    [page, go] = useState(0);
  const [data, setData] = useState<Sheet>(),
    [error, setError] = useState(""),
    [tick, setTick] = useState(0),
    [busy, setBusy] = useState(false);
  const reload = () => setTick((v) => v + 1);
  useEffect(() => {
    const t = setTimeout(() => setQuery(search), 200);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) reload();
    }, 30000);
    return () => clearInterval(t);
  }, []);
  const params = { page, search: query, tag, filter, sort, desc: desc ? 1 : 0, target };
  useEffect(() => {
    const abort = new AbortController();
    setBusy(true);
    api
      .get<Sheet>("/empire", { params, signal: abort.signal })
      .then((r) => {
        if (!abort.signal.aborted) {
          setData(r.data);
          setError("");
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(message(e));
      })
      .finally(() => {
        if (!abort.signal.aborted) setBusy(false);
      });
    return () => abort.abort();
  }, [page, query, tag, filter, sort, desc, target, tick]);
  function change(key: string) {
    sortBy(key);
    reverse(key === sort ? !desc : !["name", "travel", "fill", "build"].includes(key));
    go(0);
  }
  return {
    data,
    params,
    error,
    reload,
    busy: busy || query !== search,
    search,
    tag,
    filter,
    sort,
    desc,
    change,
    go,
    resetSort: (key: string) => {
      sortBy(key);
      reverse(false);
      go(0);
    },
    searchFor: (v: string) => {
      term(v);
      go(0);
    },
    selectTag: (v: string) => {
      group(v);
      go(0);
    },
    filterBy: (v: string) => {
      narrow(v);
      go(0);
    },
  };
}
type View = ReturnType<typeof useSheet>;
export function Filters({
  view: v,
  clear,
  children,
}: {
  view: View;
  clear?: () => void;
  children?: ReactNode;
}) {
  const { user } = useGame();
  return (
    <div className="em-tools">
      <input
        type="search"
        aria-label="Find planets"
        placeholder="Planet, coordinates or template"
        value={v.search}
        onChange={(e) => {
          v.searchFor(e.target.value);
          clear?.();
        }}
      />
      <select
        value={v.tag}
        aria-label="Group"
        onChange={(e) => {
          v.selectTag(e.target.value);
          clear?.();
        }}
      >
        <option value="">All groups</option>
        {user?.tags.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      {children}
    </div>
  );
}
export function Pager({ view: v }: { view: View }) {
  const d = v.data;
  if (!d) return null;
  return (
    <div className="em-pager">
      <span>
        {d.total ? d.page * d.size + 1 : 0}–{d.page * d.size + d.rows.length} of {fmt(d.total)}
      </span>
      <button
        className="control"
        disabled={!d.page || v.busy}
        aria-label="Previous page"
        onClick={() => v.go(d.page - 1)}
      >
        <ChevronLeft />
      </button>
      <button
        className="control"
        disabled={v.busy || (d.page + 1) * d.size >= d.total}
        aria-label="Next page"
        onClick={() => v.go(d.page + 1)}
      >
        <ChevronRight />
      </button>
    </div>
  );
}
export function Modal({
  title,
  close,
  children,
  busy = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return createPortal(
    <dialog
      className="em-dialog command"
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !busy) close();
      }}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <button aria-label="Close" disabled={busy} onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>,
    document.body,
  );
}

export function License({
  capacity,
  compact = false,
  onBuy,
}: {
  capacity: UserState["licenses"];
  compact?: boolean;
  onBuy?: () => void;
}) {
  const { user, refreshUser } = useGame();
  const [slot, review] = useState(0),
    [busy, setBusy] = useState(false);
  if (!capacity || !user) return null;
  const { total, owned, reserved, free, next } = capacity;
  async function buy() {
    setBusy(true);
    try {
      await api.post("/empire/license", { slot });
      toast.success("Colony license " + slot + " unlocked");
      review(0);
    } catch {
      // Keep the confirmation open. The API client reports the failed purchase.
    } finally {
      await refreshUser();
      onBuy?.();
      setBusy(false);
    }
  }
  return (
    <div className={"em-license " + (compact ? "em-compact" : "well")}>
      {!compact && <ModelImage src={shipArt("COLONY_SHIP")} alt="" />}
      <div className="em-balance">
        <strong>
          {compact
            ? free + " free colony license" + (free === 1 ? "" : "s")
            : fmt(owned) + " / " + fmt(total) + " planets"}
        </strong>
        {!compact && (
          <div className="em-meter">
            <i style={{ width: (owned * 100) / total + "%" }} />
            <i style={{ width: (reserved * 100) / total + "%" }} />
          </div>
        )}
        <small>
          {compact
            ? "One license per conquest"
            : free + " free · " + reserved + " reserved for conquest"}
        </small>
      </div>
      {(!compact || !free) && (
        <button className="control" onClick={() => review(total + 1)}>
          <Orbit /> Next license · {fmt(next)} Flux
        </button>
      )}
      {!!slot && (
        <Modal title={"Colony license " + slot} close={() => review(0)} busy={busy}>
          <p>
            Expand your empire to {fmt(slot)} planets. The license is permanent. A failed conquest or
            lost planet frees it for reuse.
          </p>
          <div className="em-summary">
            <span>
              Balance <b>{fmt(user.flux)} Flux</b>
            </span>
            <span>
              Cost <b>{fmt(next)} Flux</b>
            </span>
          </div>
          {slot !== total + 1 ? (
            <p>License count changed. Close and review the new price.</p>
          ) : user.flux < next ? (
            <Link to="/trading" className="control" onClick={() => review(0)}>
              Trade for {fmt(next - user.flux)} more Flux
            </Link>
          ) : (
            <button className="control primary" disabled={busy} onClick={buy}>
              Buy for {fmt(next)} Flux
            </button>
          )}
        </Modal>
      )}
    </div>
  );
}
