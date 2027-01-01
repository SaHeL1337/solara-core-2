import { TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { formatNumber } from "@/lib/utils";
import "./storageWarning.css";

export type Overflow = {
  planet: string;
  amounts: Partial<Record<"titanium" | "silicate" | "isotope", number>>;
};

export function StorageWarning({
  risk,
  mode = "loss",
  children,
}: {
  risk?: Overflow[];
  mode?: "loss" | "return" | "listing";
  children: ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; above: boolean }>();
  const visible = !!risk?.length;
  function show() {
    const rect = button.current?.getBoundingClientRect();
    if (!rect) return;
    const above = rect.top > window.innerHeight / 2;
    setPosition({
      left: Math.max(10, Math.min(rect.left, window.innerWidth - 296)),
      top: above ? rect.top - 4 : rect.bottom + 4,
      above,
    });
  }
  useEffect(() => {
    if (!position) return;
    const hide = () => setPosition(undefined);
    const outside = (e: PointerEvent) => {
      if (!button.current?.contains(e.target as Node)) hide();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    if (!visible) hide();
    const move = () => {
      const rect = button.current?.getBoundingClientRect();
      if (!rect || rect.bottom < 0 || rect.top > window.innerHeight) hide();
      else show();
    };
    window.addEventListener("scroll", move, true);
    window.addEventListener("resize", hide);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("scroll", move, true);
      window.removeEventListener("resize", hide);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [position, visible]);
  const detail = risk
    ?.map(
      ({ planet, amounts }) =>
        planet +
        " · " +
        Object.entries(amounts)
          .map(([k, n]) => formatNumber(n) + " " + k)
          .join(", "),
    )
    .join(" · ");
  const note =
    mode === "return"
      ? "Excess cargo may return to the sender."
      : mode === "listing"
        ? "If sold in full, this much would exceed current storage."
        : "Estimated loss on arrival. Free up space before delivery.";
  return (
    <div className={visible ? "cargo-warning-row" : "cargo-safe-row"}>
      {children}
      {visible && (
        <button
          type="button"
          className="cargo-warning"
          ref={button}
          aria-label={"Storage overflow risk. " + detail + ". " + note}
          onPointerEnter={(e) => {
            if (e.pointerType === "mouse") show();
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setPosition(undefined);
          }}
          onClick={show}
          onFocus={show}
          onBlur={() => setPosition(undefined)}
        >
          <TriangleAlert size={18} aria-hidden />
        </button>
      )}
      {visible &&
        position &&
        createPortal(
          <div
            role="tooltip"
            className="cargo-tooltip"
            style={{
              left: position.left,
              top: position.top,
              transform: position.above ? "translateY(-100%)" : undefined,
            }}
          >
            <strong>Storage overflow risk</strong>
            <div>{detail}</div>
            <small>{note}</small>
          </div>,
          document.body,
        )}
    </div>
  );
}
