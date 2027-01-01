import { ModelImage } from "@/components/game/ModelImage";
import { shipArt } from "@/lib/shipArt";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Swords, Pickaxe, Shield, Check, Crosshair } from "lucide-react";
import api from "@/lib/api";
import { useGame } from "@/context/GameContext";
import { NameField, suggestName, useName } from "./Names";
import "./setup.css";

export const CLASSES = [
  {
    id: "Harvester",
    name: "Harvester",
    icon: Pickaxe,
    art: "miner",
    benefits: ["+15% mine production", "+20% asteroid mining speed"],
  },
  {
    id: "Commander",
    name: "Commander",
    icon: Swords,
    art: "battleship",
    benefits: ["Build Battleships", "Research Commander Offense"],
  },
  {
    id: "Bastion",
    name: "Bastion",
    icon: Shield,
    art: "bulwark",
    benefits: ["Build Bulwarks and Dreadnoughts", "Research Bastion Shielding"],
  },
];

export default function PlayerSetup() {
  const { refreshUser, selectedPlanet } = useGame();
  const field = useName(suggestName);
  const [selected, choose] = useState("Harvester");
  const [busy, wait] = useState(false);
  const [second, step] = useState(false);
  useEffect(() => {
    if (field.available === false) step(false);
  }, [field.available]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !field.canSave) return;
    if (!second) {
      step(true);
      return;
    }
    wait(true);
    try {
      await api.post("/users/setup", { displayName: field.name, playerClass: selected });
      await refreshUser();
    } catch (e) {
      field.failed(e);
      step(false);
    } finally {
      wait(false);
    }
  }
  return (
    <main className="setup">
      <div className="setup-panel">
        <aside>
          <div className="setup-brand">
            <img src="/orbit.svg" width="38" alt="" />
            Solara Core
          </div>
          {selectedPlanet && (
            <div className="setup-home">
              <small>
                <Crosshair size={16} /> [{selectedPlanet.x}, {selectedPlanet.y}]
              </small>
              <strong>{selectedPlanet.name}</strong>
            </div>
          )}
        </aside>
        <form
          onSubmit={submit}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.repeat) e.preventDefault();
          }}
        >
          <div className="setup-step">
            <span>Step {second ? 2 : 1} of 2</span>
            <i />
            <i data-active={second} />
          </div>
          {second ? (
            <>
              <h1>Choose your class</h1>
              <p>One class for your whole empire. This choice is permanent.</p>
              <fieldset disabled={busy} className="setup-classes">
                <legend className="sr-only">Commander class</legend>
                {CLASSES.map((c) => (
                  <label key={c.id} data-selected={selected === c.id}>
                    <input
                      type="radio"
                      name="class"
                      className="sr-only"
                      checked={selected === c.id}
                      onChange={() => choose(c.id)}
                      value={c.id}
                    />
                    <ModelImage src={shipArt(c.art)} alt="" />
                    <span>
                      <strong>
                        {c.name}
                        {c.id === "Harvester" && <small>Recommended</small>}
                      </strong>
                      {c.benefits.map((b) => (
                        <span key={b}>{b}</span>
                      ))}
                    </span>
                    <i>{c.id === selected && <Check size={14} strokeWidth={3} />}</i>
                  </label>
                ))}
              </fieldset>
              <div className="setup-actions">
                <button type="button" disabled={busy} onClick={() => step(false)}>
                  <ArrowLeft size={17} />
                  Back
                </button>
                <button
                  key="start"
                  type="submit"
                  className="name-primary"
                  autoFocus
                  disabled={busy || !field.canSave}
                >
                  {busy ? "Starting…" : "Start playing"}
                  <ArrowRight size={18} />
                </button>
              </div>
            </>
          ) : (
            <>
              <h1>Choose your name</h1>
              <p>
                Other players will see this name on the map and in the rankings. You can change it
                later.
              </p>
              <NameField field={field} shuffle />
              <div className="setup-actions">
                <button
                  key="continue"
                  type="submit"
                  className="name-primary"
                  disabled={!field.canSave}
                >
                  Continue
                  <ArrowRight size={18} />
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </main>
  );
}
