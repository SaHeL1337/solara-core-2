import { storageCapacity } from "../buildings/buildings.config.service";
import { materials, type Ore } from "../mining/rules";
import { hourlyOutput } from "../resources/production";
import { projectedStock } from "../resources/storage";

export type Observations = {
  ownerId?: string;
  resources?: Ore;
  buildings?: { type: string; level: number }[];
  times?: Record<string, string>;
};

// Scan and victory snapshots contain all completed buildings. An omitted
// building in that list has level zero. An absent section teaches us nothing.
export function resourceEstimate(data: Observations, createdAt: Date, now = Date.now()) {
  const { resources, buildings, times } = data;
  if (!resources || !Array.isArray(buildings)) return;
  if (!materials.every(key => Number.isFinite(resources[key]))) return;
  const observed = (section: string) =>
    times?.[section] == null ? +createdAt : Date.parse(times[section]);
  const elapsed = now - observed("resources");
  if (!(elapsed > 0) || !(observed("buildings") <= now)) return;
  const level = (type: string) => buildings.find(b => b.type === type)?.level ?? 0;
  const rates = {
    titanium: hourlyOutput("TITANIUM_MINE", level("TITANIUM_MINE")).base,
    silicate: hourlyOutput("SILICATE_MINE", level("SILICATE_MINE")).base,
    isotope: hourlyOutput("ISOTOPE_COLLECTOR", level("ISOTOPE_COLLECTOR")).base,
  };
  if (!materials.some(key => rates[key] > 0)) return;
  const capacity = storageCapacity(level("STORAGE"));
  return projectedStock({ storageCapacity: capacity, marketRoom: null }, resources, rates, elapsed / 1000);
}
