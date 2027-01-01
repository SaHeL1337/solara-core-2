import type { Ore } from "../mining/rules";

// Listed stock remains in the tank until it leaves. Inbound deliveries never
// reserve space. Actual stock is never clipped on a read.
export function storageLimit(p: { storageCapacity: number; marketRoom: unknown }, key: keyof Ore) {
  const reserved = (p.marketRoom as Partial<Ore> | null)?.[key] ?? 0;
  return Math.max(0, p.storageCapacity - reserved);
}

export function projectedStock(
  planet: Parameters<typeof storageLimit>[0],
  stock: Ore,
  production: Ore,
  seconds: number,
) {
  const amount = (k: keyof Ore) =>
    Math.max(
      stock[k],
      Math.min(storageLimit(planet, k), stock[k] + (production[k] * Math.max(0, seconds)) / 3600),
    );
  return { titanium: amount("titanium"), silicate: amount("silicate"), isotope: amount("isotope") };
}
