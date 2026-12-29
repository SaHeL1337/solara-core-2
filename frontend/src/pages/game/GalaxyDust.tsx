import L from "leaflet";
import { useEffect, useState } from "react";
import { useMap } from "react-leaflet";
import type { SpaceObject } from "./MapContextMenu";

// Paint the glow of the actual star clusters in world coordinates. Tile-local
// coordinates keep the dust anchored during panning and independent of DPR.
class Dust extends L.GridLayer {
  private stars: SpaceObject[] = [];

  constructor() {
    super({ tileSize: 256, minZoom: -5, opacity: 0.94, className: "galaxy-dust" });
  }

  setStars(stars: SpaceObject[]) {
    // Panning and polling both produce new arrays, usually with identical dust.
    if (
      stars.length === this.stars.length &&
      stars.every((s, i) => {
        const prev = this.stars[i];
        return s.x === prev.x && s.y === prev.y && !!s.star?.inhabited === !!prev.star?.inhabited;
      })
    ) return;

    this.stars = stars;
    // Reuse loaded canvases so Leaflet doesn't fade the entire galaxy in again.
    for (const { el, coords } of Object.values(this._tiles ?? {})) {
      if (el instanceof HTMLCanvasElement) this.paint(el, coords);
    }
  }

  createTile(tile: L.Coords) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    this.paint(canvas, tile);
    return canvas;
  }

  private paint(canvas: HTMLCanvasElement, tile: L.Coords) {
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "lighter";
    const scale = 2 ** tile.z;
    for (const s of this.stars) {
      const x = s.x * scale - 256 * tile.x,
        y = -s.y * scale - 256 * tile.y;
      const extent = 82 * scale;
      if (x < -extent || y < -extent || x > 256 + extent || y > 256 + extent) continue;
      let seed = (s.x * 7919 + s.y * 571) >>> 0;
      const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      const warm = s.star?.inhabited;
      const color = warm ? "253,158,87" : "95,158,248";
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, 0.8 * scale);
      const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 80);
      glow.addColorStop(0, "rgba(" + color + ",.16)");
      glow.addColorStop(0.42, "rgba(" + color + ",.05)");
      glow.addColorStop(1, "rgba(" + color + ",0)");
      ctx.fillStyle = glow;
      ctx.fillRect(-80, -80, 160, 160);
      ctx.fillStyle = "rgb(" + color + ")";
      for (let i = 0; i < 320; i++) {
        const a = rand() * Math.PI * 2;
        const r = (rand() + rand() + rand() - 1.5) * 39;
        const size = 0.28 + rand() ** 5 * 1.1;
        ctx.globalAlpha = 0.13 + rand() * 0.45;
        ctx.fillRect(Math.cos(a) * r, Math.sin(a) * r, size, size);
      }
      ctx.restore();
    }
  }
}

export function GalaxyDust({ stars }: { stars: SpaceObject[] }) {
  const map = useMap();
  const [dust] = useState(() => new Dust());
  useEffect(() => {
    dust.setStars(stars);
  }, [dust, stars]);
  useEffect(() => {
    dust.addTo(map);
    return () => {
      map.removeLayer(dust);
    };
  }, [map, dust]);
  return null;
}

export function fitGalaxy(map: L.Map, stars: SpaceObject[]) {
  if (!stars.length) return;
  const bounds = L.latLngBounds(stars.map((s) => L.latLng(s.y, s.x)));
  const { x: width, y: height } = map.getSize();
  const scale = Math.min(
    (width - 54) / Math.max(1, bounds.getEast() - bounds.getWest()),
    (height - 128) / Math.max(1, bounds.getNorth() - bounds.getSouth()),
  );
  // Leaflet normally snaps to integer levels. A fractional lower limit lets
  // the full chart occupy the available width on a phone as well as a laptop.
  const zoom = Math.min(2, Math.log2(Math.max(0.04, scale)));
  map.setMinZoom(zoom);
  map.setView(bounds.getCenter(), Math.floor(zoom), { animate: false });
}
