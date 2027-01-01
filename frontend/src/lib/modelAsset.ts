// Some lists mix model thumbnails with maps, portraits or research icons.
// Only the building and ship models have a paired animation.
export function modelAsset(src: string, moving: boolean) {
  return moving && src.includes("/models/") ? src.replace(/\.webp$/, "-motion.webp") : src;
}
