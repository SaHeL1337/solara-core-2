import { useState, useEffect, useRef, useCallback, useMemo, Fragment } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArrowRightLeft,
  Bell,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Crown,
  Factory,
  Globe,
  History,
  Info,
  Mail,
  MailOpen,
  Orbit,
  Pickaxe,
  Radio,
  RefreshCw,
  ShieldAlert,
  Swords,
  Trash2,
  Truck,
  UserRound,
} from "lucide-react";
import WikiLink from "@/wiki/WikiLink";
import api from "@/lib/api";
import { PersonLink, Place, ReportText, type Person } from "./messages/Links";
import { parseReport, Report, targetPoint } from "./messages/Report";
import "./messages/mail.css";

const folders = {
  inbox: ["Inbox", Mail],
  activity: ["Activity log", History],
  all: ["All messages", Mail],
  unread: ["Unread", Bell],
  defense: ["Empire defense", ShieldAlert],
  combat: ["Combat", Swords],
  conquest: ["Conquest", Crown],
  scan: ["Espionage", Radio],
  wormhole: ["Wormholes", Orbit],
  mining: ["Mining", Pickaxe],
  trade: ["Market", ArrowRightLeft],
  freight: ["Transport", Truck],
  progress: ["Progress", Factory],
  system: ["System", Info],
  explore: ["Discovery", Globe],
  player: ["Players", UserRound],
} as const;
type Folder = keyof typeof folders;
type Message = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  category: string;
  tags: string[];
  isRead: boolean;
  sender?: Person;
};
type Cursor = Pick<Message, "createdAt" | "id">;
const limit = 30;
const changed = () => window.dispatchEvent(new Event("inbox-changed"));
const hasFolder = (key: string): key is Folder => Object.hasOwn(folders, key);

function category(m: Message): Folder {
  const tag = m.tags.find((t) => ["scan", "wormhole", "trade", "freight", "progress"].includes(t));
  if (tag && hasFolder(tag)) return tag;
  if (m.category === "ATTACK") return "combat";
  const key = m.category.toLowerCase();
  return hasFolder(key) ? key : "system";
}
function day(s: string) {
  const date = new Date(s);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "Today";
  today.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

export default function Messages() {
  const [params, update] = useSearchParams();
  const key = params.get("filter") ?? "inbox";
  const folder = hasFolder(key) ? key : "inbox";
  return (
    <Mailbox
      key={folder}
      folder={folder}
      select={(value) => update(value === "inbox" ? {} : { filter: value })}
    />
  );
}

function Mailbox({ folder, select }: { folder: Folder; select: (value: string) => void }) {
  const [messages, setList] = useState<Message[]>([]);
  const [open, expand] = useState<string | null>(null);
  // Reading from Unread should leave the current report open until dismissed.
  const list = folder === "unread" ? messages.filter((m) => !m.isRead || m.id === open) : messages;
  const [loading, setLoading] = useState(true);
  const [failed, fail] = useState(false);
  const [fresh, signal] = useState(false);
  const [cursor, page] = useState<Cursor>();
  const [busy, save] = useState(false);
  const request = useRef<AbortController>();
  const load = useCallback(
    async (after?: Cursor) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      fail(false);
      try {
        const { data } = await api.get<Message[]>("/messages", {
          params: { folder, limit: limit + 1, before: after?.createdAt, beforeId: after?.id },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const batch = data.slice(0, limit);
        setList((old) => (after ? [...old, ...batch] : batch));
        page(data.length > limit ? batch.at(-1) : undefined);
        if (!after) {
          signal(false);
          expand(null);
        }
      } catch {
        if (!controller.signal.aborted) fail(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [folder],
  );
  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [load]);
  useEffect(() => {
    if (folder === "activity") return;
    const incoming = (event: Event) => {
      if (!messages.some((m) => m.id === (event as CustomEvent).detail)) signal(true);
    };
    window.addEventListener("inbox-latest", incoming);
    return () => window.removeEventListener("inbox-latest", incoming);
  }, [messages, folder]);

  async function toggle(m: Message) {
    const opening = open !== m.id;
    expand(opening ? m.id : null);
    if (!opening || m.isRead) return;
    try {
      await api.put("/messages/" + m.id + "/read");
      setList((old) => old.map((row) => (row.id === m.id ? { ...row, isRead: true } : row)));
      changed();
    } catch {
      fail(true);
    }
  }

  async function markFolder() {
    save(true);
    try {
      await api.put("/messages/read", { folder, through: list[0].createdAt });
      changed();
      if (folder === "unread") await load();
      else setList((old) => old.map((m) => ({ ...m, isRead: true })));
    } catch {
      fail(true);
    } finally {
      save(false);
    }
  }

  async function remove(id: string) {
    save(true);
    try {
      await api.delete("/messages/" + id);
      setList((old) => old.filter((m) => m.id !== id));
      expand(null);
      changed();
      if (list.length === 1 && cursor) await load();
    } catch {
      fail(true);
    } finally {
      save(false);
    }
  }

  return (
    <div className="command mailbox">
      <header className="page-title">
        <h1>
          Messages <WikiLink topic="management" section="messages" />
        </h1>
        {folder === "activity" ? (
          <button className="control" disabled={loading || busy} onClick={() => load()}>
            <RefreshCw /> Refresh log
          </button>
        ) : (
          (cursor || list.some((m) => !m.isRead)) && (
            <button
              className="control"
              disabled={busy || loading || !list.length}
              onClick={markFolder}
            >
              <CheckCheck />
              {["inbox", "all", "unread"].includes(folder) ? "Mark all read" : "Mark folder read"}
            </button>
          )
        )}
      </header>
      <nav className="mail-tools" aria-label="Message folders">
        {(["inbox", "activity"] as const).map((id) => {
          const [label, Icon] = folders[id];
          return (
            <button key={id} type="button" aria-pressed={folder === id} onClick={() => select(id)}>
              <Icon /> {label}
            </button>
          );
        })}
        <select
          aria-label="Filter messages"
          value={folder === "inbox" || folder === "activity" ? "" : folder}
          onChange={(event) => select(event.target.value)}
        >
          <option value="" disabled>
            Browse…
          </option>
          {Object.entries(folders)
            .filter(([id]) => id !== "inbox" && id !== "activity")
            .map(([id, [label]]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
        </select>
      </nav>
      {(fresh || failed) && (
        <button className="control" onClick={() => load()} disabled={loading || busy}>
          <RefreshCw />
          {failed ? "Couldn’t update messages. Retry" : "New mail · Refresh inbox"}
        </button>
      )}
      {list.length === 0 && !failed && !cursor && (
        <div className="well empty" role="status">
          <MailOpen />
          {loading
            ? "Loading messages…"
            : folder === "unread"
              ? "You’re all caught up."
              : folder === "inbox"
                ? "Your inbox is clear. Routine reports go to the activity log."
                : folder === "activity"
                  ? "Mining, trade, transport and research receipts will appear here."
                  : "No messages here yet."}
        </div>
      )}
      {list.length > 0 && (
        <div className="well mail-list">
          {list.map((m, i) => {
            const date = day(m.createdAt);
            return (
              <Fragment key={m.id}>
                {(!i || date !== day(list[i - 1].createdAt)) && <h2>{date}</h2>}
                <Row
                  m={m}
                  open={open === m.id}
                  toggle={() => toggle(m)}
                  busy={busy}
                  remove={() => remove(m.id)}
                />
              </Fragment>
            );
          })}
        </div>
      )}
      {cursor && (
        <button className="control" onClick={() => load(cursor)} disabled={busy || loading}>
          {loading ? "Loading…" : "Older messages"} <ChevronDown />
        </button>
      )}
    </div>
  );
}

function Row({
  m,
  open,
  toggle,
  busy,
  remove,
}: {
  m: Message;
  open: boolean;
  toggle: () => void;
  busy: boolean;
  remove: () => void;
}) {
  const d = useMemo(() => parseReport(m.body), [m.body]);
  const kind = category(m);
  const [label, Icon] = folders[kind];
  const point = targetPoint(d);
  const person =
    m.sender ||
    d.partner ||
    d.commander ||
    (d.type === "COMBAT_REPORT"
      ? d.isAttacker
        ? d.defender
        : d.attacker
      : d.owner || (m.tags.includes("defense") ? d.attacker : d.defender));
  const Chevron = open ? ChevronDown : ChevronRight;
  const date = new Date(m.createdAt);
  return (
    <article className="mail-item" data-kind={kind} data-open={open} data-unread={!m.isRead}>
      <div className="mail-summary">
        <span className="mail-icon">
          <Icon />
        </span>
        <div>
          <button
            type="button"
            className="mail-title"
            onClick={toggle}
            aria-expanded={open}
            aria-label={(m.isRead ? "" : "Unread · ") + m.title}
          ></button>
          <strong className="mail-subject">
            <ReportText text={m.title} />
          </strong>
          <div className="mail-meta">
            <span>{label}</span>
            {person && <PersonLink person={person} />}
            {point && (
              <Place point={point} compact={!!point.name && m.title.includes(point.name)} />
            )}
          </div>
        </div>
        <time dateTime={m.createdAt} title={date.toLocaleString()}>
          {date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </time>
        <Chevron />
      </div>
      {open && (
        <div className="mail-detail">
          <Report d={d} messageId={m.id} tags={m.tags} createdAt={m.createdAt} />
          <footer>
            <time dateTime={m.createdAt}>{date.toLocaleString()}</time>
            <button disabled={busy} onClick={remove}>
              <Trash2 /> Delete
            </button>
          </footer>
        </div>
      )}
    </article>
  );
}
