import { buildingArt } from "../lib/buildingArt";
import { shipArt } from "../lib/shipArt";

const files = import.meta.glob<string>("./articles/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});
const buildingTopics = [
  ["titanium-mine", "Titanium output per hour and day"],
  ["silicate-mine", "Silicate output per hour and day"],
  ["isotope-collector", "Isotope output per hour and day"],
  ["storage", "Capacity for each material"],
  ["housing-block", "Population cap and new residents"],
  ["trading-hub", "Cargo space and Flux exchange slots"],
  ["shipyard", "Ship unlocks and construction times"],
  ["planetary-defense", "Garrison bonuses, siege volleys and rift defense"],
  ["shield-generator", "Passive stock protection during fleet raids"],
  ["government-building", "Colony headquarters and upgrade costs"],
] as const;
const topics = [
  [
    "Colony",
    "resources",
    "Local stock, storage limits and housing",
    buildingArt("STORAGE", 10),
    "/dashboard",
    "economy production income",
  ],
  [
    "Colony",
    "buildings",
    "Queue slots, costs and upgrades",
    buildingArt("GOVERNMENT_BUILDING", 10),
    "/buildings",
    "construction upgrades",
  ],
  [
    "Colony",
    "trading",
    "Flux exchange, cargo and automatic balancing",
    buildingArt("TRADING_HUB", 10),
    "/trading",
    "trade trading cooldown currency shipment transport freight",
  ],
  [
    "Colony",
    "research",
    "Project costs and class branches",
    "/buildings/research_lab.webp",
    "/techtree",
    "technology tech tree",
  ],
  [
    "Galaxy",
    "map",
    "Orbits, ownership and routes",
    "/assets/map/planet_2.svg",
    "/map",
    "systems coordinates",
  ],
  ["Galaxy", "mining", "Cargo limits and delivery", shipArt("MINER"), "/map", "mine harvesting"],
  [
    "Galaxy",
    "scanning",
    "Probe losses and intelligence",
    shipArt("SCANNER"),
    "/map",
    "spy spying scouting intel espionage counterespionage scanner probes",
  ],
  [
    "Galaxy",
    "wormholes",
    "Threat levels, raids and rewards",
    "/assets/map/wormhole.svg",
    "/wormholes",
    "wormhole wormholes cooperation pve beginner shield",
  ],
  [
    "Fleet",
    "ships",
    "Hull roles and class restrictions",
    buildingArt("SHIPYARD", 10),
    "/shipyard",
    "hulls",
  ],
  [
    "Fleet",
    "fleet",
    "Travel time and orders",
    shipArt("FIGHTER"),
    "/fleet",
    "dispatch eta speed",
  ],
  [
    "Fleet",
    "combat",
    "Attack types, losses and loot",
    shipArt("BATTLESHIP"),
    "/fleet",
    "battle simulator loot attacks garrison counters draw waves",
  ],
  [
    "Fleet",
    "conquest",
    "Sieges, defenses and transfer",
    shipArt("COLONY_SHIP"),
    "/planets",
    "capture colonize siege conquest",
  ],
  [
    "Empire",
    "management",
    "Colony licenses, bulk orders and automation",
    "/assets/map/planet_4.svg",
    "/planets",
    "management messages groups plans expansion licenses administration logistics",
  ],
  [
    "Empire",
    "statistics",
    "Highscores, daily totals and reset times",
    buildingArt("TITANIUM_MINE", 10),
    "/dashboard",
    "stats chronicle hall of fame campaign service history battle reports overview records dashboard highscore highscores points leaderboard ranking rank movement online registered commanders active today bots",
  ],
  ...buildingTopics.map(([slug, preview]) => {
    const key = slug.replaceAll("-", "_");
    return [
      "Buildings",
      slug,
      preview,
      buildingArt(key.toUpperCase(), 10),
      "/buildings#" + key.toUpperCase(),
      "levels costs requirements upgrades",
    ] as const;
  }),
] as const;
export type Topic = (typeof topics)[number][1];
export const anchor = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
export const articles = topics.map(([group, slug, preview, image, path, keywords]) => {
  const [intro, ...body] = files["./articles/" + slug + ".md"]
    .replaceAll("\r", "")
    .trim()
    .split(/\n## /);
  const [title, summary] = intro.slice(2).trim().split(/\n\n/);
  const sections = body.map((chunk) => {
    const [heading, ...paragraphs] = chunk.trim().split(/\n\n/);
    return { heading, id: anchor(heading), paragraphs };
  });
  const buildingType = group === "Buildings" ? slug.replaceAll("-", "_").toUpperCase() : undefined;
  return {
    slug,
    group,
    buildingType,
    title,
    preview,
    summary,
    image,
    path,
    keywords,
    sections,
  };
});
export type Article = (typeof articles)[number];
const plain = (text: string) => text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replaceAll("**", "");
export function search(input: string) {
  const terms = [...new Set(input.toLowerCase().trim().split(/\s+/))];
  const score = (text: string) => terms.filter((term) => text.toLowerCase().includes(term)).length;
  return articles
    .flatMap((article) => {
      const { title, keywords, summary, sections } = article;
      const parts = sections
        .map(({ heading, id, paragraphs }) => {
          const lines = paragraphs.map(plain).sort((a, b) => score(b) - score(a));
          return {
            id,
            heading,
            line: lines[0],
            value: score([heading, ...lines].join(" ")) * 2 + score(heading) + score(lines[0]),
            text: [heading, ...lines].join(" "),
          };
        })
        .sort((a, b) => b.value - a.value);
      if (
        score(
          [title, summary, article.preview, keywords, ...parts.map((p) => p.text)].join(" "),
        ) !== terms.length
      )
        return [];
      const best = parts[0];
      const section = best.value && score(title) < terms.length ? best : undefined;
      return [
        {
          article,
          section,
          rank:
            (title.toLowerCase() === input.trim().toLowerCase() ? 30 : 0) +
            score(title) * 6 +
            score(keywords + " " + article.preview) * 3 +
            score(summary) * 2 +
            best.value,
        },
      ];
    })
    .sort((a, b) => b.rank - a.rank);
}
