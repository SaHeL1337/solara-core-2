import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { formatNumber as fmt } from "@/lib/utils";
import { Modal, ore } from "../empire/shared";
import "./freight.css";

export const roles: Record<string, string> = {
  off: "Off",
  both: "Send & receive",
  send: "Send only",
  receive: "Receive only",
};
export type Cargo = Record<(typeof ore)[number], number>;
export function loadLabel(cargo: Cargo) {
  return (
    ore
      .filter((k) => cargo[k])
      .map((k) => fmt(cargo[k]) + " " + k)
      .join(" · ") || "Empty"
  );
}
type Preview = {
  count: number;
  paused: boolean;
  waiting?: string;
  examples: { origin: string; destination: string; cargo: Cargo; reason?: string }[];
};
export function FreightPolicy({
  ids,
  initial,
  close,
  refresh,
}: {
  ids: string[];
  initial?: { role: string; group: string | null };
  close: () => void;
  refresh: () => void;
}) {
  const { user } = useGame();
  const unlocked = user?.researchedNodes.some((t) => t.nodeId === "AUTO_FREIGHT");
  const [role, setRole] = useState(initial?.role && initial.role !== "off" ? initial.role : "both");
  const [group, setGroup] = useState(initial?.group ?? "");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [failed, setFailed] = useState(false);
  const selection = new Set(ids);
  const planets = user?.planets.filter((p) => selection.has(p.id)) ?? [];
  const tags =
    user?.tags.filter((t) => planets.every((p) => p.tags.some((x) => x.id === t.id))) ?? [];
  useEffect(() => {
    if (!unlocked) return;
    const controller = new AbortController();
    setPreview(undefined);
    setFailed(false);
    api
      .post(
        "/trading/freight/policy",
        { ids, role, group: group || null, preview: true },
        { signal: controller.signal },
      )
      .then((r) => {
        if (!controller.signal.aborted) setPreview(r.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [ids, role, group, unlocked]);
  async function save() {
    setBusy(true);
    try {
      await api.post("/trading/freight/policy", { ids, role, group: group || null });
      toast.success(role === "off" ? "Automatic freight disabled" : "Freight settings saved");
      refresh();
      close();
    } catch {
      setBusy(false);
    }
  }
  return (
    <Modal title="Automatic balancing" close={close} busy={busy}>
      <strong>{ids.length === 1 ? planets[0]?.name : fmt(ids.length) + " selected planets"}</strong>
      {!unlocked ? (
        <>
          <p>
            Research Automated Freight after Regional Management to move surplus materials while
            offline.
          </p>
          <Link className="control primary" state={{ reviewNodeId: "AUTO_FREIGHT" }} to="/techtree">
            View research
          </Link>
        </>
      ) : (
        <>
          <div className="fr-settings">
            <label>
              Role
              <select disabled={busy} value={role} onChange={(e) => setRole(e.target.value)}>
                {Object.entries(roles).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {role !== "off" && (
              <label>
                Group
                <select disabled={busy} value={group} onChange={(e) => setGroup(e.target.value)}>
                  <option value="">Empire pool</option>
                  {tags.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                  {group && !tags.some((t) => t.id === group) && (
                    <option value={group} disabled>
                      Group unavailable
                    </option>
                  )}
                </select>
              </label>
            )}
          </div>
          {role === "off" ? (
            <p>Shipments already in flight will finish normally.</p>
          ) : (
            <>
              <p>
                Only participants in the same pool trade. A sender needs a Trading Hub. A receiver
                can start empty.
              </p>
              <small>
                Senders protect upcoming orders and prioritize deliveries that keep automated
                construction and shipyards working. Spare cargo can refill low stocks.
                A quarter of cargo space stays free for manual use.
              </small>
              <section className="well fr-preview">
                <strong>
                  Next check ·{" "}
                  {preview
                    ? preview.count + " expected trip" + (preview.count === 1 ? "" : "s")
                    : failed
                      ? "Unavailable"
                      : "Calculating…"}
                </strong>
                {preview?.examples.map((s, i) => (
                  <div key={i}>
                    {s.origin} → {s.destination}
                    <small>{loadLabel(s.cargo)}</small>
                    {s.reason && <small className="text-primary">Priority · {s.reason}</small>}
                  </div>
                ))}
                {!!preview && preview.count > preview.examples.length && (
                  <small>+{preview.count - preview.examples.length} more</small>
                )}
                {preview && !preview.count && (
                  <small>
                    {ids.length === 1
                      ? preview.waiting
                      : "No matching surplus and demand right now."}
                  </small>
                )}
                {preview?.paused && (
                  <small>Paused across your empire. Resume under Trading → Transport.</small>
                )}
              </section>
            </>
          )}
          <button
            type="button"
            className="control primary"
            onClick={save}
            disabled={!preview || busy}
          >
            Save for {fmt(ids.length)} {ids.length === 1 ? "planet" : "planets"}
          </button>
        </>
      )}
    </Modal>
  );
}
