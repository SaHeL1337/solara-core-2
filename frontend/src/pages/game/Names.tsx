import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Pencil, Shuffle, X } from "lucide-react";
import { isAxiosError } from "axios";
import { toast } from "sonner";
import api from "@/lib/api";
import { useGame } from "@/context/GameContext";
import "./names.css";

export function suggestName() {
  const stems = [
    "Nova",
    "Cael",
    "Rhea",
    "Orion",
    "Vega",
    "Atlas",
    "Mira",
    "Lyra",
    "Juno",
    "Sol",
    "Kora",
    "Astra",
  ];
  const endings = [
    "Vale",
    "Ray",
    "Drift",
    "Rook",
    "Haven",
    "Voss",
    "Wren",
    "Aris",
    "Dawn",
    "Star",
    "North",
    "Rift",
  ];
  const pick = (items: string[]) => items[Math.floor(Math.random() * items.length)];
  return pick(stems) + pick(endings) + (10 + Math.floor(Math.random() * 90));
}

export function useName(initial: string | (() => string), planet = false) {
  const [name, set] = useState(initial);
  const automatic = useRef(typeof initial === "function");
  const retries = useRef(0);
  const [error, fail] = useState("");
  const [availability, report] = useState<{ name: string; available: boolean }>();
  const length = name.length >= 2 && name.length <= 16;
  const characters = /^[a-zA-Z0-9]+$/.test(name);
  const valid = length && characters;
  const available = availability?.name === name ? availability.available : undefined;
  useEffect(() => {
    if (planet || !valid) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get("/users/name", {
          params: { name },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!data.available && automatic.current && retries.current < 3) {
          retries.current++;
          set(suggestName());
        } else report({ name, available: data.available });
      } catch {
        /* The final save always verifies availability. */
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [name, planet, valid]);
  function change(value: string, suggestion = false) {
    if (value === name) return;
    automatic.current = suggestion;
    retries.current = 0;
    fail("");
    report(undefined);
    set(value);
  }
  function failed(e: unknown) {
    fail((isAxiosError(e) && e.response?.data?.error) || "Could not save your name. Try again.");
  }
  return {
    name,
    change,
    length,
    characters,
    available,
    canSave: valid && available !== false,
    planet,
    error,
    failed,
  };
}

export function NameField({
  field,
  shuffle = false,
}: {
  field: ReturnType<typeof useName>;
  shuffle?: boolean;
}) {
  const id = useId();
  const { name, change, planet, characters, length, available, error } = field;
  const problem = error || (available === false ? "Name taken. Try another." : "");
  return (
    <div className="name-field">
      <label htmlFor={id}>{planet ? "Planet name" : "Commander name"}</label>
      <div className="name-input">
        <input
          id={id}
          autoFocus
          onFocus={(e) => e.target.select()}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint={shuffle ? "next" : "done"}
          value={name}
          aria-invalid={!field.canSave}
          aria-describedby={id + "-rules"}
          onChange={(e) => change(e.target.value)}
        />
        {shuffle && (
          <button
            type="button"
            aria-label="Suggest another name"
            title="Suggest another name"
            onClick={() => {
              change(suggestName(), true);
              document.getElementById(id)?.focus();
            }}
          >
            <Shuffle size={19} />
          </button>
        )}
      </div>
      <div id={id + "-rules"} aria-live="polite">
        <div className="name-rule" data-ok={length}>
          {length ? <Check /> : <X />}2–16 characters <span>{name.length}/16</span>
        </div>
        <div className="name-rule" data-ok={characters}>
          {characters ? <Check /> : <X />}A–Z and 0–9 only, no spaces
        </div>
        {!planet && (
          <div className="name-rule" data-ok={problem ? false : available}>
            {problem ? (
              <>
                <X />
                {problem}
              </>
            ) : available ? (
              <>
                <Check />
                Name available
              </>
            ) : null}
          </div>
        )}
        {planet && error && (
          <div className="name-rule" data-ok="false">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}

type Edit = { name: string; planetId?: string; onSaved?: () => void };
export function Rename({ label = false, ...props }: Edit & { label?: boolean }) {
  const [open, show] = useState(false);
  const title = props.planetId ? "Rename " + props.name : "Rename commander";
  return (
    <>
      <button
        className="rename-trigger"
        type="button"
        title={title}
        aria-label={title}
        onClick={() => show(true)}
      >
        <Pencil size={15} />
        {label && "Rename"}
      </button>
      {open && createPortal(<Editor {...props} close={() => show(false)} />, document.body)}
    </>
  );
}

function Editor({ name, planetId, onSaved, close }: Edit & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useName(name, !!planetId);
  const { refreshUser } = useGame();
  const [busy, wait] = useState(false);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    d.querySelector("input")?.select();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="rename-dialog"
      aria-labelledby="rename-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) close();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || !field.canSave || name === field.name) return;
          wait(true);
          try {
            await api.post("/users/rename", { planetId, name: field.name });
            await refreshUser();
            onSaved?.();
            close();
            toast.success((planetId ? "Planet" : "Commander") + " renamed to " + field.name);
          } catch (e) {
            field.failed(e);
            wait(false);
          }
        }}
      >
        <h2 id="rename-title">Rename {planetId ? "planet" : "commander"}</h2>
        <NameField field={field} />
        <footer>
          <button disabled={busy} type="button" onClick={close}>
            Cancel
          </button>
          <button className="name-primary" disabled={busy || !field.canSave || name === field.name}>
            {busy ? "Saving…" : "Save name"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
