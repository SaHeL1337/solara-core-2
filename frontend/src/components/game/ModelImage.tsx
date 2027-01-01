import { useSyncExternalStore, type ComponentProps } from "react";
import { modelAsset } from "@/lib/modelAsset";

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
function subscribe(onChange: () => void) {
  reduced.addEventListener("change", onChange);
  return () => reduced.removeEventListener("change", onChange);
}

export function useMotionAllowed() {
  return useSyncExternalStore(subscribe, () => !reduced.matches);
}

// Select a single file before loading. CSS cannot pause an animated WebP.
export function ModelImage({ src, ...props }: ComponentProps<"img"> & { src: string }) {
  const moving = useMotionAllowed();
  return <img loading="lazy" decoding="async" {...props} src={modelAsset(src, moving)} />;
}
