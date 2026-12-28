import { live, tech, buildings } from "../../config/balance";
import { evaluateFormula } from "../buildings/buildings.config.service";

type Producer = "TITANIUM_MINE" | "SILICATE_MINE" | "ISOTOPE_COLLECTOR";
type Effect = { label: string; percent: number };
type Owner = { playerClass: string | null; researchedNodes: { nodeId: string }[] };
type BuildingLevel = { type: string; level: number };
export const productionOwner = {
  select: { playerClass: true, researchedNodes: { select: { nodeId: true } } },
} as const;

const productionTech = Object.entries(tech).flatMap(([id, node]) =>
  "productionPercent" in node
    ? [{ id, label: node.name, percent: node.productionPercent, classes: node.classes as string[] }]
    : [],
);
export const affectsProduction = (id: string) => productionTech.some((t) => t.id === id);

export function productionEffects(owner: Owner, percent: number) {
  const effects: Effect[] = [];
  if (owner.playerClass === "Harvester") effects.push({ label: "Harvester class", percent });
  for (const { id, label, percent, classes } of productionTech) {
    if (classes.length && !classes.includes(owner.playerClass ?? "")) continue;
    if (owner.researchedNodes.some((n) => n.nodeId === id)) effects.push({ label, percent });
  }
  return effects;
}

export function hourlyOutput(type: Producer, level: number, effects: Effect[] = [], catalog = buildings) {
  const { name, production } = catalog[type];
  const base = level > 0 ? evaluateFormula(production, level) : 0;
  // Each percentage uses the same base. Round each contribution to whole units per hour.
  const sources = base
    ? effects.map(({ label, percent }) => ({
        label,
        percent,
        amount: Math.round((base * percent) / 100),
      }))
    : [];
  return {
    type,
    name,
    level,
    base,
    sources,
    total: sources.reduce((sum, source) => sum + source.amount, base),
  };
}

export function planetProduction(levels: BuildingLevel[], owner: Owner, balance = live) {
  const effects = productionEffects(owner, balance.rules.harvesterPercent);
  const output = (type: Producer) =>
    hourlyOutput(type, levels.find((b) => b.type === type)?.level ?? 0, effects, balance.buildings);
  const productionBreakdown = {
    titanium: output("TITANIUM_MINE"),
    silicate: output("SILICATE_MINE"),
    isotope: output("ISOTOPE_COLLECTOR"),
  };
  return {
    production: {
      titanium: productionBreakdown.titanium.total,
      silicate: productionBreakdown.silicate.total,
      isotope: productionBreakdown.isotope.total,
    },
    productionBreakdown,
  };
}
