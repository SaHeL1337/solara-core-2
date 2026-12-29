export type Numbers = Record<string, number>;
export type Preset = { schema: number; base: string; name: string; values: Numbers };
export type Scenario = {
  stage: number;
  rivals: number;
  preset: Preset;
  strategy: string;
  activity: string;
  playerClass: string;
  source: string;
};
export type Revision = { name: string; id: string; revision: number; createdAt: string };
export type Library = {
  regions: { name: string; ore: number }[];
  builtins: Preset[];
  current: Preset;
  base: string;
  classes: string[];
  hours: number[];
  visits: Numbers;
  strategies: Record<string, string>;
  saved: Revision[];
  fields: {
    key: string;
    label: string;
    group: string;
    min: number;
    max: number;
    step: number | "any";
    value: number;
  }[];
};
type Row = {
  level: number;
  name: string;
  cost: Numbers;
  seconds: number;
  secondsTotal: number;
  cumulative: number;
  output: number;
  crew: number;
  issue: string;
};
export type Result = {
  history: Numbers[];
  milestones: Numbers;
  log: { at: number; message: string }[];
  events: number;
  visitsMade: number;
  returns: number;
  produced: Numbers;
  mined: Numbers;
  raided: Numbers;
  encounters: Numbers;
  wasted: Numbers;
  spent: Numbers;
  foundFlux: number;
  traded: number;
  idle: Numbers;
  yardIdle: number;
  labIdle: number;
  fleet: Numbers;
  done: string[];
  table: {
    buildings: Record<string, Row[]>;
    ships: Record<string, number[]>;
    warnings: string[];
    research: Record<string, { name: string; seconds: number; flux: number }>;
  };
};
export const number = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
export const duration = (seconds: number) => {
  if (seconds === 0) return "0s";
  const units = ["d", "h", "m", "s"];
  return [
    Math.floor(seconds / 86400),
    Math.floor(seconds / 3600) % 24,
    Math.floor(seconds / 60) % 60,
    Math.floor(seconds) % 60,
  ]
    .flatMap((n, i) => (n ? [n + units[i]] : []))
    .slice(0, 2)
    .join(" ");
};
export const label = (key: string) =>
  key
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
export const letter = (i: number) => (i === 0 ? "A" : "B");
export function download(data: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
