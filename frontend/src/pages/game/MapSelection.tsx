import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useMapEvents } from "react-leaflet";
import { useGame } from "@/context/GameContext";
import { ChevronUp } from "lucide-react";
import type { SpaceObject } from "./MapContextMenu";

export function MapSelection({
  object,
  children,
  onClose,
}: {
  object: SpaceObject;
  children: ReactNode;
  onClose: () => void;
}) {
  const map = useMapEvents({ click: onClose });
  const originX = useGame().selectedPlanet?.x;
  const card = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(object.type === "anomaly");
  const start = useRef(0);

  useLayoutEffect(() => {
    const node = card.current!;
    const container = map.getContainer();
    const host = container.parentElement!;
    const mobile = matchMedia("(max-width: 700px)");
    const place = () => {
      const { x, y } = map.latLngToContainerPoint([object.y, object.x]);
      const { x: width, y: height } = map.getSize();
      const gap = Math.max(38, (object.star ? 52 : 36) * 2 ** (map.getZoom() - 5) + 18);
      const w = node.offsetWidth,
        h = node.offsetHeight;
      if (mobile.matches) {
        node.style.removeProperty("left");
        node.style.removeProperty("top");
        return;
      }
      // Keep the route back to the active colony visible if both sides fit.
      const fitsBoth = Math.min(x, width - x) >= gap + w + 10;
      const right =
        fitsBoth && originX !== undefined && originX !== object.x
          ? object.x > originX
          : x < width / 2;
      const left = right ? x + gap : x - gap - w;
      const top = Math.max(10, Math.min(height - h - 10, y - h / 2));
      node.dataset.side = right ? "right" : "left";
      node.style.left = Math.max(10, Math.min(width - w - 10, left)) + "px";
      node.style.top = top + "px";
      node.style.setProperty("--anchor", Math.max(16, Math.min(h - 16, y - top)) + "px");
    };
    // Only nudge the viewport when the card would obscure the selected marker.
    const reveal = () => {
      const { x, y } = map.latLngToContainerPoint([object.y, object.x]);
      const size = map.getSize();
      const gap = Math.max(38, (object.star ? 52 : 36) * 2 ** (map.getZoom() - 5) + 18);
      if (mobile.matches) {
        const bottom = size.y - node.offsetHeight - gap - 18;
        if (y > bottom) map.panBy([0, y - Math.max(gap, bottom)], { animate: false });
      } else {
        const overlap = node.offsetWidth + 10 + gap - Math.max(x, size.x - x);
        if (overlap > 0) map.panBy([x < size.x / 2 ? overlap : -overlap, 0], { animate: false });
      }
      place();
    };
    const afterDrag = () => {
      if (!map.getBounds().contains([object.y, object.x])) onClose();
      else reveal();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) onClose();
    };
    const revealOptions = (event: Event) => {
      const detail = event.target;
      if (
        !(detail instanceof HTMLDetailsElement) ||
        !detail.open ||
        !detail.classList.contains("map-options")
      )
        return;
      if (mobile.matches) setExpanded(true);
      requestAnimationFrame(() => detail.scrollIntoView({ block: "nearest" }));
    };
    node.addEventListener("toggle", revealOptions, true);
    host.classList.add("has-selection");
    const observer = new ResizeObserver(reveal);
    observer.observe(node);
    map.on("move", place).on("zoomend resize", reveal).on("dragend", afterDrag);
    document.addEventListener("keydown", escape);
    reveal();
    return () => {
      host.classList.remove("has-selection");
      node.removeEventListener("toggle", revealOptions, true);
      observer.disconnect();
      map.off("move", place).off("zoomend resize", reveal).off("dragend", afterDrag);
      document.removeEventListener("keydown", escape);
    };
  }, [map, object.x, object.y, object.star, originX, expanded, onClose]);

  return createPortal(
    <section ref={card} className="map-selection" aria-label="Map details" data-expanded={expanded}>
      <button
        className="sheet-grip"
        aria-expanded={expanded}
        aria-label={expanded ? "Collapse map details" : "Expand map details"}
        onClick={() => setExpanded(!expanded)}
        onTouchStart={(e) => {
          start.current = e.touches[0].clientY;
        }}
        onTouchEnd={(e) => {
          const dy = e.changedTouches[0].clientY - start.current;
          if (dy < -25) setExpanded(true);
          if (dy > 25) expanded ? setExpanded(false) : onClose();
        }}
      >
        <ChevronUp size={18} />
      </button>
      {children}
    </section>,
    map.getContainer().parentElement!,
  );
}
