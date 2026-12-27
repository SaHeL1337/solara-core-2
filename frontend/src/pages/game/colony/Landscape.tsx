import { memo, useLayoutEffect, useRef } from "react";
import type { PlanetType } from "@/lib/planets";
import type { Plot, Route } from "./terrain";
import { paintSite } from "./earthworks";

type LayerProps = { plots: Plot[]; roads: Route[]; world: PlanetType; front?: boolean };
export const Ground = memo(function Ground({ plots, roads, world, front = false }: LayerProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    paintSite(ref.current!, plots, roads, world, front);
  }, [plots, roads, world, front]);
  return <canvas aria-hidden="true" ref={ref} className="colony-land" width={2000} height={750} />;
});
