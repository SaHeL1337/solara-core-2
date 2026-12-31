import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import Fleet, { type Mission } from "./Fleet";
import type { SpaceObject } from "./MapContextMenu";

export function MissionDialog({
  object,
  initialShips,
  mission,
  distance,
  intel,
  onClose,
  onSent,
}: {
  object: SpaceObject;
  initialShips?: Record<string, number>;
  mission: Mission;
  distance: number;
  intel: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      className="mission-dialog"
      ref={dialog}
      aria-labelledby="mission-title"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div>
        <header>
          <div>
            <h2 id="mission-title">
              {object.type === "wormhole"
                ? "Join operation"
                : mission === "CONQUER" && object.owner === "SYSTEM"
                  ? "Colonize"
                  : mission === "SUPPORT"
                    ? object.conquest?.isActive
                      ? "Break siege"
                      : "Guard planet"
                    : mission === "HOLD"
                      ? "Reinforce attacker"
                      : mission[0] + mission.slice(1).toLowerCase() + " mission"}
            </h2>
            {intel && <span>{intel}</span>}
          </div>
          <button aria-label="Close mission" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        <Fleet order={{ target: { ...object, distance }, mission, initialShips, onSent }} />
      </div>
    </dialog>
  );
}
