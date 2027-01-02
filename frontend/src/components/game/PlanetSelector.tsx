import { planetImage } from "@/lib/planets";
import { hasPlanning, useGame } from "@/context/GameContext";
import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { Modal } from "@/pages/game/empire/shared";

const byName = new Intl.Collator("en", { numeric: false });

export function PlanetSelector() {
  const { user, selectedPlanet, selectPlanet } = useGame();
  const [open, show] = useState(false),
    [search, term] = useState(""),
    [tag, group] = useState(""),
    [page, go] = useState(0);
  const directory = useMemo(
    () => [...(user?.planets ?? [])].sort((a, b) =>
      byName.compare(a.name, b.name) || byName.compare(a.id, b.id)
    ),
    [user?.planets],
  );
  const matches = open
    ? directory.filter(
        (p) =>
          (!tag || p.tags.some((t) => t.id === tag)) &&
          (p.name + " " + p.x + "," + p.y)
            .toLowerCase()
            .includes(search.toLowerCase().replace(", ", ",")),
      )
    : [];
  if (directory.length > 30)
    return (
      <>
        <button
          className="planet-picker cursor-pointer"
          aria-label="Switch planet"
          onClick={() => {
            term("");
            group("");
            go(0);
            show(true);
          }}
        >
          <img src={planetImage(selectedPlanet?.planetType)} alt="" width="34" />
          <strong className="truncate pr-5">{selectedPlanet?.name}</strong>
          <ChevronDown size={16} />
        </button>
        {open && (
          <Modal title="Switch planet" close={() => show(false)}>
            <div className="em-tools">
              <input
                type="search"
                autoFocus
                aria-label="Find a colony"
                placeholder="Name or coordinates"
                value={search}
                onChange={(e) => {
                  term(e.target.value);
                  go(0);
                }}
              />
              {hasPlanning(user) && !!user?.tags.length && <select
                aria-label="Group"
                value={tag}
                onChange={(e) => {
                  group(e.target.value);
                  go(0);
                }}
              >
                <option value="">All groups</option>
                {user?.tags.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>}
            </div>
            <div className="grid gap-1">
              {matches.slice(page * 10, page * 10 + 10).map((p) => (
                <button
                  key={p.id}
                  className="flex items-center justify-between p-2 hover:bg-secondary"
                  onClick={() => {
                    selectPlanet(p.id);
                    show(false);
                  }}
                >
                  <strong className={p.id === selectedPlanet?.id ? "text-primary" : ""}>{p.name}</strong>
                  <small>
                    [{p.x}, {p.y}]
                  </small>
                </button>
              ))}
            </div>
            <div className="em-tools">
              <button className="control" disabled={!page} onClick={() => go(page - 1)}>
                Previous
              </button>
              <small>{matches.length} matches</small>
              <button
                className="control"
                disabled={matches.length <= (page + 1) * 10}
                onClick={() => go(page + 1)}
              >
                Next
              </button>
            </div>
          </Modal>
        )}
      </>
    );
  return (
    <label className="planet-picker">
      <img src={planetImage(selectedPlanet?.planetType)} alt="" width="34" />
      <select
        aria-label="Active planet"
        value={selectedPlanet?.id || ""}
        onChange={(e) => selectPlanet(e.target.value)}
      >
        {!selectedPlanet && <option value="">No planet</option>}
        {directory.map((planet) => (
          <option key={planet.id} value={planet.id}>
            {planet.name}
          </option>
        ))}
      </select>
      <ChevronDown size={16} />
    </label>
  );
}
