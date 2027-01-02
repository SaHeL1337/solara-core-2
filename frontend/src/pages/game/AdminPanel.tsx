import { Link } from "react-router-dom";
import { useState, useEffect, useCallback, useRef } from "react";
import { ArrowRight, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { isAxiosError } from "axios";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { formatNumber } from "@/lib/utils";

type GameUser = {
  id: string;
  displayName: string | null;
  isNpc: boolean;
  startedAt: string;
  flux: number;
  planetCount: number;
};
type Action = { player: GameUser; kind: "reset" | "delete" };

const name = (player: GameUser) => player.displayName || player.id;
const errorText = (err: unknown, fallback: string) =>
  (isAxiosError(err) && err.response?.data?.error) || fallback;

export default function AdminPanel() {
  const { user, refreshUser } = useGame();
  const population = user?.population;
  const groups = population?.breakdown;
  const [users, setUsers] = useState<GameUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get<GameUser[]>("/admin/users");
      const priority = (p: GameUser) => (p.id === user?.id ? 0 : p.isNpc ? 2 : 1);
      setUsers(data.sort((a, b) => priority(a) - priority(b) || name(a).localeCompare(name(b))));
    } catch (err) {
      setError(errorText(err, "Failed to load players."));
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void fetchUsers();
  }, [fetchUsers]);

  function ask(next: Action) {
    setError("");
    setNotice("");
    setAction(next);
  }

  useEffect(() => {
    if (action) dialog.current?.showModal();
  }, [action]);

  async function confirmAction() {
    if (!action || busy) return;
    const { player, kind } = action;
    const path = "/admin/users/" + encodeURIComponent(player.id);
    setBusy(true);
    try {
      if (kind === "reset") {
        await api.post(path + "/reset", { startedAt: player.startedAt });
        if (player.id === user?.id) {
          // Discard all in-memory orders and enter the normal setup gate.
          window.location.replace("/dashboard");
          return;
        }
        setNotice(name(player) + " can now choose a new name and class.");
        await fetchUsers();
      } else {
        await api.delete(path);
        setUsers((prev) => prev.filter((p) => p.id !== player.id));
        setNotice(name(player) + " was deleted.");
      }
      await refreshUser();
    } catch (err) {
      setError(
        errorText(err, "Could not confirm the result. Refresh the list before trying again."),
      );
    }
    setBusy(false);
    dialog.current?.close();
  }

  const self = action?.player.id === user?.id;
  const resetting = action?.kind === "reset";
  const planets = users.reduce((n, p) => n + p.planetCount, 0);
  return (
    <div className="command">
      <header className="page-title">
        <div>
          <h1>Admin panel</h1>
          <small>
            {formatNumber(planets)} {planets === 1 ? "planet" : "planets"} under command
          </small>
        </div>
        <nav className="flex-wrap">
          <Link to="/admin/deployments">Deployments <ArrowRight /></Link>
          <Link to="/admin/bots">Bot commanders <ArrowRight /></Link>
          <Link to="/admin/balance">
            Balance Lab <ArrowRight />
          </Link>
          <button
            type="button"
            className="control"
            disabled={loading || busy}
            onClick={() => {
              void fetchUsers();
              void refreshUser();
            }}
          >
            <RefreshCw className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </nav>
      </header>
      {error && (
        <p role="alert" className="text-red-400">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-emerald-300">
          {notice}
        </p>
      )}
      {population && groups && (
        <div className="well overflow-x-auto">
          <table className="admin-population" aria-label="Commander activity">
            <thead>
              <tr>
                <th scope="col">Group</th>
                <th scope="col">Registered</th>
                <th scope="col">Online</th>
                <th scope="col">Active today</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries({ Humans: groups.humans, Bots: groups.bots, Total: population }).map(
                ([label, counts]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>{formatNumber(counts.registered)}</td>
                    <td>{formatNumber(counts.online)}</td>
                    <td>{formatNumber(counts.today)}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
      <section className="well divide-y divide-border" aria-label="Players" aria-busy={loading}>
        {users.length === 0 && (
          <p className="p-5">{loading ? "Loading players…" : "No players to show."}</p>
        )}
        {users.map((player) => (
          <div
            key={player.id}
            className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5"
          >
            <div className="min-w-0 flex-1 basis-52">
              <strong className="break-all">{player.displayName || "Awaiting setup"}</strong>
              {player.id === user?.id && <span className="text-primary ml-2">You</span>}
              {player.isNpc && <span className="text-muted-foreground ml-2 text-sm">NPC</span>}
              <small className="break-all">{player.id}</small>
            </div>
            <div className="flex flex-wrap gap-3 items-center justify-between w-full md:w-auto md:gap-8">
              <small className="md:text-right">
                {player.planetCount} {player.planetCount === 1 ? "planet" : "planets"} ·{" "}
                {player.flux.toLocaleString("de-DE")} Flux
              </small>
              <div className="flex gap-2 md:min-w-36 justify-end">
                {!player.isNpc && (
                  <button
                    type="button"
                    className="control"
                    disabled={busy || loading}
                    aria-label={"Reset " + name(player)}
                    onClick={() => ask({ player, kind: "reset" })}
                  >
                    <RotateCcw className="text-primary" /> Reset
                  </button>
                )}
                {!player.isNpc && <button
                  type="button"
                  className="control hover:text-red-400"
                  disabled={busy || loading}
                  title="Delete player"
                  aria-label={"Delete " + name(player)}
                  onClick={() => ask({ player, kind: "delete" })}
                >
                  <Trash2 />
                </button>}
              </div>
            </div>
          </div>
        ))}
      </section>
      <dialog
        ref={dialog}
        aria-labelledby="admin-confirm"
        aria-describedby="admin-effect"
        className="well m-auto w-[min(430px,92vw)] p-6 text-foreground backdrop:bg-black/70"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onClose={() => setAction(null)}
      >
        {action && (
          <>
            <h2 id="admin-confirm" className="break-words">
              {resetting
                ? self
                  ? "Start over with a new planet?"
                  : "Reset " + name(action.player) + "?"
                : "Delete " + name(action.player) + "?"}
            </h2>
            <small className="mt-2 break-all">
              {action.player.displayName && action.player.displayName + " · "}
              {action.player.id}
            </small>
            <p className="my-5" id="admin-effect">
              {resetting
                ? "All planets, fleets, research, messages and other game progress will be lost. The login stays active. Play starts again with name and class selection."
                : "This permanently deletes the player’s game record and planets."}{" "}
              This cannot be undone.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                className="control"
                disabled={busy}
                onClick={() => dialog.current?.close()}
              >
                Cancel
              </button>
              <button
                type="button"
                className={resetting ? "control primary" : "control text-red-400!"}
                disabled={busy}
                onClick={confirmAction}
              >
                {busy
                  ? "Working…"
                  : resetting
                    ? self
                      ? "Start over"
                      : "Reset player"
                    : "Delete player"}
              </button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
